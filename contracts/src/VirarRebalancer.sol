// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {VirarStrategyRegistry} from "./VirarStrategyRegistry.sol";
import {VirarSignalOracle} from "./VirarSignalOracle.sol";
import {VirarVault} from "./VirarVault.sol";
import {VirarPricing} from "./lib/VirarPricing.sol";
import {VirarSession} from "./lib/VirarSession.sol";

/// @notice Moves strategy books to their posted targets.
/// 1. Each strategy's target is computed from its posted weights and its NAV at Chainlink prices.
/// 2. Opposite changes of all strategies in the batch cancel inside the vault (netting); only the net per asset
///    is traded.
/// 3. The net is traded through whitelisted aggregator routers with keeper-supplied calldata. Every swap must have
///    USDC on one side, stay under the chunk limit, quote within the basis band of NAV, and return at least the
///    Chainlink-implied amount minus max slippage.
/// 4. The batch must close every net position (within dust). Execution cost is shared by gross traded value.
/// Anyone can call `execute`; a fixed USDC tip goes to the caller only when the whole batch succeeds.
contract VirarRebalancer is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Swap {
        address router;
        address tokenIn;
        address tokenOut;
        uint256 amountIn;
        uint256 quotedOut; // aggregator quote, checked against the basis band
        bytes data;
    }

    struct Params {
        uint16 maxSlippageBps; // min-out = Chainlink-implied out * (1 - this)
        uint16 basisBandBps; // max |quotedOut / fairOut - 1|
        uint128 maxChunkUsd; // per swap, USD 18 decimals
        uint128 dustUsd; // allowed residual per asset after the batch
        uint64 maxTargetAge; // seconds
        uint64 keeperTipUsdc; // raw USDC units
    }

    struct Ctx {
        address[] toks; // non-USDC universe of the batch
        uint256[] prices;
        uint8[] decs;
        uint256[][] target; // [strategy][token]
        uint256[][] held;
        int256[] usdcTarget;
        uint256[] navs;
        uint256[] gross;
        int256[] need; // remaining net change per token (positive = buy)
        int256 usdcFlow;
    }

    VirarStrategyRegistry public immutable registry;
    VirarSignalOracle public immutable oracle;
    VirarVault public immutable vault;
    address public immutable usdc;

    Params public params;
    VirarSession.Window public tradingWindow; // default UsSession
    mapping(address => address) public spenderOf; // router => address that pulls tokens (0 = not whitelisted)

    event RouterSet(address router, address spender);
    event ParamsSet(Params p);
    event TradingWindowSet(VirarSession.Window window);
    event SwapExecuted(address indexed router, address tokenIn, address tokenOut, uint256 spent, uint256 received, uint256 fairOut);
    event Executed(address indexed caller, uint256 strategies, uint256 swaps, int256 executionPnlUsdc, uint256 tip);

    error OutsideUsHours();
    error FeedsNotLive(uint256 id);
    error StaleTargets(uint256 id);
    error RouterNotAllowed(address router);
    error NotUsdcPair();
    error AssetNotInBatch(address token);
    error WrongDirection(address token);
    error ExceedsNeed(address token, uint256 amount, uint256 need);
    error ChunkTooLarge(uint256 usd, uint256 max);
    error BasisOutOfBand(uint256 quotedOut, uint256 fairOut);
    error MinOut(uint256 got, uint256 min);
    error RouterCallFailed();
    error Overspent(uint256 spent, uint256 amountIn);
    error NetNotClosed(address token, int256 residual);
    error NegativeBook(uint256 id);

    constructor(address owner_, VirarStrategyRegistry registry_, VirarSignalOracle oracle_, VirarVault vault_) Ownable(owner_) {
        registry = registry_;
        oracle = oracle_;
        vault = vault_;
        usdc = registry_.usdc();
        params = Params({
            maxSlippageBps: 100,
            basisBandBps: 150,
            maxChunkUsd: 10_000e18,
            dustUsd: 5e18,
            maxTargetAge: 2 days,
            keeperTipUsdc: 2e6
        });
    }

    function setRouter(address router, address spender) external onlyOwner {
        spenderOf[router] = spender;
        emit RouterSet(router, spender);
    }

    function setParams(Params calldata p) external onlyOwner {
        params = p;
        emit ParamsSet(p);
    }

    /// @notice UsSession: trade only in US regular hours. Feeds24x5: trade whenever the strategies' feeds are live
    /// (checked per strategy); the basis gate and min-out apply in both modes.
    function setTradingWindow(VirarSession.Window w) external onlyOwner {
        tradingWindow = w;
        emit TradingWindowSet(w);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    function execute(uint256[] calldata ids, Swap[] calldata swaps) external nonReentrant whenNotPaused returns (uint256 tip) {
        if (tradingWindow == VirarSession.Window.UsSession && !VirarSession.isUsMarketOpen(block.timestamp)) {
            revert OutsideUsHours();
        }
        Ctx memory c = _plan(ids);
        for (uint256 s; s < swaps.length; s++) _swap(c, swaps[s]);
        for (uint256 j; j < c.toks.length; j++) {
            int256 r = c.need[j];
            uint256 absR = uint256(r >= 0 ? r : -r);
            if (VirarPricing.value(absR, c.prices[j], c.decs[j]) > params.dustUsd) revert NetNotClosed(c.toks[j], r);
        }
        tip = params.keeperTipUsdc;
        int256 pnl = _book(ids, c, tip);
        if (tip > 0) vault.pushTokens(usdc, msg.sender, tip);
        vault.assertBacked(c.toks);
        emit Executed(msg.sender, ids.length, swaps.length, pnl, tip);
    }

    /// @notice Net change per asset for a batch, without trading (for keepers building calldata).
    function preview(uint256[] calldata ids) external view returns (address[] memory tokens, int256[] memory net) {
        Ctx memory c = _plan(ids);
        return (c.toks, c.need);
    }

    // ------------------------------------------------------------------ internal

    function _plan(uint256[] calldata ids) internal view returns (Ctx memory c) {
        c.toks = _universe(ids);
        uint256 nt = c.toks.length;
        c.prices = new uint256[](nt);
        c.decs = new uint8[](nt);
        for (uint256 j; j < nt; j++) {
            c.prices[j] = vault.priceOf(c.toks[j]);
            c.decs[j] = registry.asset(c.toks[j]).decimals;
        }
        c.target = new uint256[][](ids.length);
        c.held = new uint256[][](ids.length);
        c.usdcTarget = new int256[](ids.length);
        c.navs = new uint256[](ids.length);
        c.gross = new uint256[](ids.length);
        c.need = new int256[](nt);
        for (uint256 k; k < ids.length; k++) {
            uint256 id = ids[k];
            if (!oracle.feedsLive(id)) revert FeedsNotLive(id);
            (uint256[] memory w,,, uint64 updatedAt,) = oracle.targets(id);
            if (w.length == 0 || block.timestamp - updatedAt > params.maxTargetAge) revert StaleTargets(id);
            c.navs[k] = vault.nav(id);
            c.target[k] = new uint256[](nt);
            c.held[k] = new uint256[](nt);
            VirarStrategyRegistry.Slot[] memory slots = registry.slots(id);
            uint256 navK = c.navs[k];
            uint256 n = slots.length;
            // asset weights: [stock_0 .. stock_{n-1}, WETH, cbBTC, USDC]
            for (uint256 i; i < n; i++) {
                uint256 js = _idx(c.toks, slots[i].stock);
                c.target[k][js] += VirarPricing.units(w[i] * navK / 1e18, c.prices[js], c.decs[js]);
            }
            uint256 jw = _idx(c.toks, registry.weth());
            c.target[k][jw] += VirarPricing.units(w[n] * navK / 1e18, c.prices[jw], c.decs[jw]);
            uint256 jb = _idx(c.toks, registry.cbBtc());
            c.target[k][jb] += VirarPricing.units(w[n + 1] * navK / 1e18, c.prices[jb], c.decs[jb]);
            c.usdcTarget[k] = int256(w[n + 2] * navK / 1e18 / 1e12);
            for (uint256 j; j < nt; j++) {
                uint256 h = vault.holdings(id, c.toks[j]);
                c.held[k][j] = h;
                int256 d = int256(c.target[k][j]) - int256(h);
                c.need[j] += d;
                c.gross[k] += VirarPricing.value(uint256(d >= 0 ? d : -d), c.prices[j], c.decs[j]);
            }
        }
    }

    function _swap(Ctx memory c, Swap calldata s) internal {
        address spender = spenderOf[s.router];
        if (spender == address(0)) revert RouterNotAllowed(s.router);
        bool sell = s.tokenOut == usdc;
        if (!sell && s.tokenIn != usdc) revert NotUsdcPair();
        address asset = sell ? s.tokenIn : s.tokenOut;
        uint256 j = _idxOrMax(c.toks, asset);
        if (j == type(uint256).max) revert AssetNotInBatch(asset);

        uint256 priceIn = sell ? c.prices[j] : 1e18;
        uint8 decIn = sell ? c.decs[j] : 6;
        uint256 usdIn = VirarPricing.value(s.amountIn, priceIn, decIn);
        if (usdIn > params.maxChunkUsd) revert ChunkTooLarge(usdIn, params.maxChunkUsd);
        uint256 fairOut = sell ? usdIn / 1e12 : VirarPricing.units(usdIn, c.prices[j], c.decs[j]);

        if (sell) {
            if (c.need[j] >= 0) revert WrongDirection(asset);
            if (s.amountIn > uint256(-c.need[j])) revert ExceedsNeed(asset, s.amountIn, uint256(-c.need[j]));
        } else {
            if (c.need[j] <= 0) revert WrongDirection(asset);
        }

        uint256 diff = s.quotedOut > fairOut ? s.quotedOut - fairOut : fairOut - s.quotedOut;
        if (diff * 10_000 > fairOut * params.basisBandBps) revert BasisOutOfBand(s.quotedOut, fairOut);

        IERC20 tin = IERC20(s.tokenIn);
        IERC20 tout = IERC20(s.tokenOut);
        vault.pushTokens(s.tokenIn, address(this), s.amountIn);
        uint256 inBefore = tin.balanceOf(address(this));
        uint256 outBefore = tout.balanceOf(address(this));
        tin.forceApprove(spender, s.amountIn);
        (bool ok,) = s.router.call(s.data);
        if (!ok) revert RouterCallFailed();
        tin.forceApprove(spender, 0);
        uint256 spent = inBefore - tin.balanceOf(address(this));
        uint256 got = tout.balanceOf(address(this)) - outBefore;
        if (spent > s.amountIn) revert Overspent(spent, s.amountIn);
        uint256 minOut = fairOut * (10_000 - params.maxSlippageBps) / 10_000 * spent / s.amountIn;
        if (got < minOut) revert MinOut(got, minOut);

        uint256 left = tin.balanceOf(address(this));
        if (left > 0) tin.safeTransfer(address(vault), left);
        tout.safeTransfer(address(vault), tout.balanceOf(address(this)));

        if (sell) {
            c.need[j] += int256(spent);
            c.usdcFlow += int256(got);
        } else {
            c.need[j] -= int256(got);
            c.usdcFlow -= int256(spent);
        }
        emit SwapExecuted(s.router, s.tokenIn, s.tokenOut, spent, got, fairOut);
    }

    function _book(uint256[] calldata ids, Ctx memory c, uint256 tip) internal returns (int256 pnl) {
        uint256 nt = c.toks.length;
        uint256 n = ids.length;
        // non-USDC: hand out what the vault now holds for this batch in proportion to the targets
        uint256[][] memory newH = new uint256[][](n);
        for (uint256 k; k < n; k++) newH[k] = new uint256[](nt);
        for (uint256 j; j < nt; j++) {
            uint256 heldSum;
            uint256 targetSum;
            for (uint256 k; k < n; k++) {
                heldSum += c.held[k][j];
                targetSum += c.target[k][j];
            }
            // executed change = original net minus what is still open
            int256 actual = int256(heldSum) + (_origNet(c, j) - c.need[j]);
            if (actual < 0) actual = 0;
            for (uint256 k; k < n; k++) {
                newH[k][j] = targetSum == 0 ? 0 : c.target[k][j] * uint256(actual) / targetSum;
            }
        }
        // USDC: targets plus this batch's execution result (trading P&L and the tip), split by gross traded value
        int256 usdcBefore;
        int256 usdcTargetSum;
        uint256 grossSum;
        uint256 navSum;
        for (uint256 k; k < n; k++) {
            usdcBefore += vault.usdcBook(ids[k]);
            usdcTargetSum += c.usdcTarget[k];
            grossSum += c.gross[k];
            navSum += c.navs[k];
        }
        pnl = usdcBefore + c.usdcFlow - int256(tip) - usdcTargetSum;
        int256 assigned;
        for (uint256 k; k < n; k++) {
            int256 part;
            if (k == n - 1) part = pnl - assigned;
            else if (grossSum > 0) part = pnl * int256(c.gross[k]) / int256(grossSum);
            else if (navSum > 0) part = pnl * int256(c.navs[k]) / int256(navSum);
            assigned += part;
            int256 u = c.usdcTarget[k] + part;
            if (u < 0) revert NegativeBook(ids[k]);
            vault.setBooks(ids[k], c.toks, newH[k], u);
        }
    }

    /// @dev Net change planned before trading (sum of target minus held).
    function _origNet(Ctx memory c, uint256 j) internal pure returns (int256 net) {
        for (uint256 k; k < c.target.length; k++) net += int256(c.target[k][j]) - int256(c.held[k][j]);
    }

    function _universe(uint256[] calldata ids) internal view returns (address[] memory out) {
        address[] memory tmp = new address[](64);
        uint256 n;
        for (uint256 k; k < ids.length; k++) {
            address[] memory a = vault.assetsOf(ids[k]);
            for (uint256 i; i < a.length; i++) {
                bool seen;
                for (uint256 j; j < n; j++) if (tmp[j] == a[i]) seen = true;
                if (!seen) tmp[n++] = a[i];
            }
        }
        out = new address[](n);
        for (uint256 j; j < n; j++) out[j] = tmp[j];
    }

    function _idx(address[] memory toks, address t) internal pure returns (uint256) {
        uint256 j = _idxOrMax(toks, t);
        if (j == type(uint256).max) revert AssetNotInBatch(t);
        return j;
    }

    function _idxOrMax(address[] memory toks, address t) internal pure returns (uint256) {
        for (uint256 j; j < toks.length; j++) if (toks[j] == t) return j;
        return type(uint256).max;
    }
}
