// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {VirarStrategyRegistry} from "./VirarStrategyRegistry.sol";
import {VirarSignalOracle} from "./VirarSignalOracle.sol";
import {VirarFeeModule} from "./VirarFeeModule.sol";
import {VirarShare} from "./VirarShare.sol";
import {VirarPricing} from "./lib/VirarPricing.sol";
import {VirarSession} from "./lib/VirarSession.sol";

interface IVirarYieldAdapter {
    function parked(address token) external view returns (uint256);
}

/// @notice One shared vault for every strategy. Each strategy has its own share token and its own book of holdings;
/// all books together are backed by the vault's tokens (idle plus parked in the yield adapter).
/// Deposits and redemptions are in USDC. They are instant while every feed of the strategy is in session, otherwise
/// they go through a queue (ERC-7540 style request, then settle at the first in-session NAV after the request).
/// NAV uses Chainlink prices only; USDC counts as $1.
contract VirarVault is Ownable2Step, Pausable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Kind { Deposit, Redeem }

    struct Request {
        Kind kind;
        address receiver;
        uint128 amount; // USDC for deposits, shares for redemptions
        uint64 time;
    }

    VirarStrategyRegistry public immutable registry;
    VirarSignalOracle public immutable oracle;
    VirarFeeModule public immutable feeModule;
    IERC20 public immutable usdc;

    address public rebalancer;
    address public yieldAdapter;

    uint256 public defaultTvlCap = 100_000e18; // USD, 18 decimals
    uint256 public globalCap = 1_000_000e18;
    uint16 public constant MAX_EXIT_FEE_BPS = 100;
    uint16 public exitFeeBps = 10; // instant redemptions only; the fee stays in the strategy's book
    uint16 public constant MAX_OFF_HOURS_FEE_BPS = 100;
    uint16 public offHoursFeeBps = 50; // instant actions outside US hours in Feeds24x5 mode; stays in the book
    VirarSession.Window public instantWindow; // default UsSession

    uint256[] public strategyIds;
    mapping(uint256 => VirarShare) public share;
    mapping(uint256 => address[]) internal _assets; // non-USDC tokens a strategy can hold
    mapping(uint256 => mapping(address => uint256)) public holdings; // non-USDC books
    mapping(uint256 => int256) public usdcBook;
    mapping(address => uint256) public totalBook; // sum of non-USDC books per token
    int256 public totalUsdcBook;
    mapping(uint256 => uint256) public tvlCap;
    mapping(uint256 => uint256) public lastAccrual;

    mapping(uint256 => Request[]) internal _queue;
    mapping(uint256 => uint256) public queueHead;
    uint256 public pendingDepositUsdc; // USDC held for unsettled deposit requests
    mapping(address => uint256) public claimable; // settled redemptions and refunds
    uint256 public totalClaimable;

    event StrategyOpened(uint256 indexed id, address share);
    event Deposit(uint256 indexed id, address indexed sender, address indexed receiver, uint256 assets, uint256 shares);
    event Redeem(uint256 indexed id, address indexed owner, address indexed receiver, uint256 assets, uint256 shares);
    event DepositRequested(uint256 indexed id, uint256 index, address indexed receiver, uint256 assets);
    event RedeemRequested(uint256 indexed id, uint256 index, address indexed receiver, uint256 shares);
    event RequestRefunded(uint256 indexed id, uint256 index, address indexed receiver, uint256 assets);
    event Claimed(address indexed receiver, uint256 assets);
    event FeeAccrued(uint256 indexed id, uint256 shares);
    event BooksSet(uint256 indexed id);
    event Harvested(address indexed token, uint256 amount);
    event CapsSet(uint256 indexed id, uint256 tvlCap, uint256 globalCap);
    event ExitFeeSet(uint16 bps);
    event OffHoursFeeSet(uint16 bps);
    event InstantWindowSet(VirarSession.Window window);

    error NotOpen(uint256 id);
    error AlreadyOpen(uint256 id);
    error NotInSession(uint256 id);
    error CapExceeded(uint256 navAfter, uint256 cap);
    error InsufficientLiquidity(uint256 need, uint256 available);
    error ZeroAmount();
    error NotRebalancer();
    error NotAdapter();
    error Unbacked(address token);
    error NavIsZero(uint256 id);
    error FeeTooHigh();
    error OutsideInstantWindow();

    modifier onlyOpen(uint256 id) {
        if (address(share[id]) == address(0)) revert NotOpen(id);
        _;
    }

    modifier onlyRebalancer() {
        if (msg.sender != rebalancer) revert NotRebalancer();
        _;
    }

    constructor(address owner_, VirarStrategyRegistry registry_, VirarSignalOracle oracle_, VirarFeeModule feeModule_)
        Ownable(owner_)
    {
        registry = registry_;
        oracle = oracle_;
        feeModule = feeModule_;
        usdc = IERC20(registry_.usdc());
    }

    // ------------------------------------------------------------------ admin

    function openStrategy(uint256 id, string calldata name, string calldata symbol) external onlyOwner returns (address) {
        if (address(share[id]) != address(0)) revert AlreadyOpen(id);
        VirarStrategyRegistry.Slot[] memory slots = registry.slots(id);
        share[id] = new VirarShare(name, symbol, id);
        for (uint256 i; i < slots.length; i++) {
            _addAsset(id, slots[i].stock);
            if (slots[i].numeraire != VirarStrategyRegistry.Numeraire.USD) {
                _addAsset(id, registry.numeraireToken(slots[i].numeraire));
            }
        }
        // every strategy can hold WETH and cbBTC (dynamic partners, and the asset-level target format)
        _addAsset(id, registry.weth());
        _addAsset(id, registry.cbBtc());
        tvlCap[id] = defaultTvlCap;
        lastAccrual[id] = block.timestamp;
        strategyIds.push(id);
        emit StrategyOpened(id, address(share[id]));
        return address(share[id]);
    }

    function _addAsset(uint256 id, address token) internal {
        address[] storage list = _assets[id];
        for (uint256 i; i < list.length; i++) if (list[i] == token) return;
        list.push(token);
    }

    function setRebalancer(address r) external onlyOwner {
        rebalancer = r;
    }

    function setYieldAdapter(address a) external onlyOwner {
        yieldAdapter = a;
    }

    function setCaps(uint256 id, uint256 tvlCap_, uint256 globalCap_) external onlyOwner {
        tvlCap[id] = tvlCap_;
        globalCap = globalCap_;
        emit CapsSet(id, tvlCap_, globalCap_);
    }

    function setExitFeeBps(uint16 bps) external onlyOwner {
        if (bps > MAX_EXIT_FEE_BPS) revert FeeTooHigh();
        exitFeeBps = bps;
        emit ExitFeeSet(bps);
    }

    function setOffHoursFeeBps(uint16 bps) external onlyOwner {
        if (bps > MAX_OFF_HOURS_FEE_BPS) revert FeeTooHigh();
        offHoursFeeBps = bps;
        emit OffHoursFeeSet(bps);
    }

    function setInstantWindow(VirarSession.Window w) external onlyOwner {
        instantWindow = w;
        emit InstantWindowSet(w);
    }

    function setDefaultTvlCap(uint256 cap) external onlyOwner {
        defaultTvlCap = cap;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // ------------------------------------------------------------------ views

    function assetsOf(uint256 id) external view returns (address[] memory) {
        return _assets[id];
    }

    function strategyCount() external view returns (uint256) {
        return strategyIds.length;
    }

    /// @notice USDC an instant redemption of `shares` would pay now, after the exit fee.
    /// @notice USDC an instant redemption of `shares` would pay now, after the exit fee and any off-hours fee.
    function previewRedeem(uint256 id, uint256 shares) external view returns (uint256 assets) {
        assets = _toAssets(id, shares);
        assets -= assets * (exitFeeBps + _offHoursBps()) / 10_000;
    }

    /// @notice Whether an instant deposit or redemption is possible now, and the off-hours fee it would pay.
    function instantStatus(uint256 id) external view returns (bool open, uint256 offHoursBps) {
        if (!oracle.feedsLive(id)) return (false, 0);
        bool us = VirarSession.isUsMarketOpen(block.timestamp);
        if (instantWindow == VirarSession.Window.UsSession) return (us, 0);
        return (true, us ? 0 : offHoursFeeBps);
    }

    /// @notice USD price (18 decimals) of a listed token from its Chainlink feed; USDC is $1.
    function priceOf(address token) public view returns (uint256 price) {
        if (token == address(usdc)) return 1e18;
        (price,) = VirarPricing.read(registry.asset(token).feed);
    }

    /// @notice Strategy NAV in USD, 18 decimals.
    function nav(uint256 id) public view returns (uint256) {
        address[] storage list = _assets[id];
        int256 v = usdcBook[id] * 1e12;
        for (uint256 i; i < list.length; i++) {
            uint256 h = holdings[id][list[i]];
            if (h == 0) continue;
            v += int256(VirarPricing.value(h, priceOf(list[i]), registry.asset(list[i]).decimals));
        }
        return v > 0 ? uint256(v) : 0;
    }

    function navPerShare(uint256 id) external view returns (uint256) {
        uint256 supply = share[id].totalSupply();
        return supply == 0 ? 1e18 : nav(id) * 1e18 / supply;
    }

    function totalNav() public view returns (uint256 t) {
        for (uint256 i; i < strategyIds.length; i++) t += nav(strategyIds[i]);
    }

    /// @notice Token amount held by the vault including the part parked in the yield adapter.
    function backing(address token) public view returns (uint256) {
        uint256 b = IERC20(token).balanceOf(address(this));
        if (yieldAdapter != address(0)) b += IVirarYieldAdapter(yieldAdapter).parked(token);
        return b;
    }

    /// @notice Idle USDC that belongs to strategy books (excludes pending deposits and claimable USDC).
    function availableUsdc() public view returns (uint256) {
        uint256 bal = usdc.balanceOf(address(this));
        uint256 reserved = pendingDepositUsdc + totalClaimable;
        return bal > reserved ? bal - reserved : 0;
    }

    function queueLength(uint256 id) external view returns (uint256) {
        return _queue[id].length;
    }

    function request(uint256 id, uint256 index) external view returns (Request memory) {
        return _queue[id][index];
    }

    // ------------------------------------------------------------------ instant path

    function deposit(uint256 id, uint256 assets, address receiver)
        external
        whenNotPaused
        nonReentrant
        onlyOpen(id)
        returns (uint256 shares)
    {
        if (assets == 0) revert ZeroAmount();
        uint256 extraBps = _instantCheck(id);
        _accrue(id);
        uint256 navBefore = nav(id);
        _checkCaps(id, navBefore, assets * 1e12);
        // an off-hours fee buys fewer shares; the whole deposit is booked, so the fee stays with the holders
        shares = _toShares(id, assets * 1e12 * (10_000 - extraBps) / 10_000, navBefore);
        usdc.safeTransferFrom(msg.sender, address(this), assets);
        usdcBook[id] += int256(assets);
        totalUsdcBook += int256(assets);
        share[id].mint(receiver, shares);
        emit Deposit(id, msg.sender, receiver, assets, shares);
    }

    function redeem(uint256 id, uint256 shares, address receiver) external nonReentrant onlyOpen(id) returns (uint256 assets) {
        if (shares == 0) revert ZeroAmount();
        uint256 extraBps = _instantCheck(id);
        _accrue(id);
        // instant exits pay exitFeeBps (plus the off-hours fee when it applies); fees stay with the remaining holders
        assets = _toAssets(id, shares);
        assets -= assets * (exitFeeBps + extraBps) / 10_000;
        _requireUsdc(id, assets);
        share[id].burn(msg.sender, shares);
        usdcBook[id] -= int256(assets);
        totalUsdcBook -= int256(assets);
        usdc.safeTransfer(receiver, assets);
        emit Redeem(id, msg.sender, receiver, assets, shares);
    }

    // ------------------------------------------------------------------ queued path

    function requestDeposit(uint256 id, uint256 assets, address receiver)
        external
        whenNotPaused
        nonReentrant
        onlyOpen(id)
        returns (uint256 index)
    {
        if (assets == 0) revert ZeroAmount();
        usdc.safeTransferFrom(msg.sender, address(this), assets);
        pendingDepositUsdc += assets;
        index = _queue[id].length;
        _queue[id].push(Request(Kind.Deposit, receiver, uint128(assets), uint64(block.timestamp)));
        emit DepositRequested(id, index, receiver, assets);
    }

    function requestRedeem(uint256 id, uint256 shares, address receiver) external nonReentrant onlyOpen(id) returns (uint256 index) {
        if (shares == 0) revert ZeroAmount();
        share[id].escrow(msg.sender, shares);
        index = _queue[id].length;
        _queue[id].push(Request(Kind.Redeem, receiver, uint128(shares), uint64(block.timestamp)));
        emit RedeemRequested(id, index, receiver, shares);
    }

    /// @notice Settles queued requests in order at the current NAV. Anyone can call. Stops at the first request whose
    /// feeds have no round newer than the request, or a redemption that idle USDC cannot cover yet.
    function settle(uint256 id, uint256 maxCount) external whenNotPaused nonReentrant onlyOpen(id) returns (uint256 done) {
        if (!oracle.feedsLive(id)) revert NotInSession(id);
        _accrue(id);
        Request[] storage q = _queue[id];
        uint256 head = queueHead[id];
        while (head < q.length && done < maxCount) {
            Request memory r = q[head];
            if (!oracle.feedsUpdatedAfter(id, r.time)) break;
            if (r.kind == Kind.Deposit) {
                pendingDepositUsdc -= r.amount;
                uint256 navBefore = nav(id);
                if (!_capsOk(id, navBefore, uint256(r.amount) * 1e12)) {
                    claimable[r.receiver] += r.amount;
                    totalClaimable += r.amount;
                    emit RequestRefunded(id, head, r.receiver, r.amount);
                } else {
                    uint256 shares = _toShares(id, uint256(r.amount) * 1e12, navBefore);
                    usdcBook[id] += int256(uint256(r.amount));
                    totalUsdcBook += int256(uint256(r.amount));
                    share[id].mint(r.receiver, shares);
                    emit Deposit(id, address(this), r.receiver, r.amount, shares);
                }
            } else {
                uint256 assets = _toAssets(id, r.amount);
                if (usdcBook[id] < int256(assets) || availableUsdc() < assets) break;
                share[id].burn(address(this), r.amount);
                usdcBook[id] -= int256(assets);
                totalUsdcBook -= int256(assets);
                claimable[r.receiver] += assets;
                totalClaimable += assets;
                emit Redeem(id, address(this), r.receiver, assets, r.amount);
            }
            head++;
            done++;
        }
        queueHead[id] = head;
    }

    function claim() external nonReentrant returns (uint256 amount) {
        amount = claimable[msg.sender];
        if (amount == 0) revert ZeroAmount();
        claimable[msg.sender] = 0;
        totalClaimable -= amount;
        usdc.safeTransfer(msg.sender, amount);
        emit Claimed(msg.sender, amount);
    }

    // ------------------------------------------------------------------ fees

    function accrue(uint256 id) external onlyOpen(id) {
        _accrue(id);
    }

    function _accrue(uint256 id) internal {
        uint256 elapsed = block.timestamp - lastAccrual[id];
        lastAccrual[id] = block.timestamp;
        uint256 s = feeModule.feeShares(share[id].totalSupply(), elapsed, registry.spec(id).feeBps);
        if (s > 0) {
            share[id].mint(feeModule.treasury(), s);
            emit FeeAccrued(id, s);
        }
    }

    // ------------------------------------------------------------------ rebalancer and adapter hooks

    function pushTokens(address token, address to, uint256 amount) external onlyRebalancer whenNotPaused {
        IERC20(token).safeTransfer(to, amount);
    }

    /// @notice Replaces one strategy's book. The rebalancer must call `assertBacked` after the last book.
    function setBooks(uint256 id, address[] calldata tokens, uint256[] calldata amounts, int256 usdcAmount)
        external
        onlyRebalancer
        whenNotPaused
    {
        for (uint256 i; i < tokens.length; i++) {
            totalBook[tokens[i]] = totalBook[tokens[i]] - holdings[id][tokens[i]] + amounts[i];
            holdings[id][tokens[i]] = amounts[i];
        }
        totalUsdcBook = totalUsdcBook - usdcBook[id] + usdcAmount;
        usdcBook[id] = usdcAmount;
        emit BooksSet(id);
    }

    /// @notice Reverts unless the vault's tokens cover every book.
    function assertBacked(address[] calldata tokens) external view {
        for (uint256 i; i < tokens.length; i++) {
            if (backing(tokens[i]) < totalBook[tokens[i]]) revert Unbacked(tokens[i]);
        }
        uint256 reserved = pendingDepositUsdc + totalClaimable;
        if (totalUsdcBook > 0 && backing(address(usdc)) < uint256(totalUsdcBook) + reserved) revert Unbacked(address(usdc));
    }

    function pushToAdapter(address token, uint256 amount) external {
        if (msg.sender != yieldAdapter) revert NotAdapter();
        IERC20(token).safeTransfer(yieldAdapter, amount);
    }

    /// @notice Shares lending interest (backing above the books) among the strategies that hold the token.
    function harvest(address token) external nonReentrant {
        if (token == address(usdc)) {
            int256 extra = int256(backing(token)) - int256(pendingDepositUsdc + totalClaimable) - totalUsdcBook;
            if (extra <= 0 || totalUsdcBook <= 0) return;
            int256 base = totalUsdcBook;
            for (uint256 i; i < strategyIds.length; i++) {
                uint256 id = strategyIds[i];
                if (usdcBook[id] <= 0) continue;
                int256 add = extra * usdcBook[id] / base;
                usdcBook[id] += add;
                totalUsdcBook += add;
            }
            emit Harvested(token, uint256(extra));
            return;
        }
        uint256 b = backing(token);
        uint256 tb = totalBook[token];
        if (b <= tb || tb == 0) return;
        uint256 extraT = b - tb;
        for (uint256 i; i < strategyIds.length; i++) {
            uint256 id = strategyIds[i];
            uint256 h = holdings[id][token];
            if (h == 0) continue;
            uint256 add = extraT * h / tb;
            holdings[id][token] = h + add;
            totalBook[token] += add;
        }
        emit Harvested(token, extraT);
    }

    // ------------------------------------------------------------------ internal

    /// @dev Instant actions need live feeds (otherwise queue only). UsSession mode: US hours only.
    /// Feeds24x5 mode: any time the feeds are live, with the off-hours fee outside US hours.
    function _instantCheck(uint256 id) internal view returns (uint256 extraBps) {
        if (!oracle.feedsLive(id)) revert NotInSession(id);
        bool us = VirarSession.isUsMarketOpen(block.timestamp);
        if (instantWindow == VirarSession.Window.UsSession) {
            if (!us) revert OutsideInstantWindow();
            return 0;
        }
        return us ? 0 : offHoursFeeBps;
    }

    function _offHoursBps() internal view returns (uint256) {
        if (instantWindow == VirarSession.Window.UsSession || VirarSession.isUsMarketOpen(block.timestamp)) return 0;
        return offHoursFeeBps;
    }

    function _toShares(uint256 id, uint256 usd, uint256 navBefore) internal view returns (uint256) {
        uint256 supply = share[id].totalSupply();
        if (supply == 0) return usd;
        if (navBefore == 0) revert NavIsZero(id);
        return usd * supply / navBefore;
    }

    function _toAssets(uint256 id, uint256 shares) internal view returns (uint256) {
        uint256 supply = share[id].totalSupply();
        return nav(id) * shares / supply / 1e12;
    }

    function _requireUsdc(uint256 id, uint256 assets) internal view {
        uint256 avail = availableUsdc();
        uint256 book = usdcBook[id] > 0 ? uint256(usdcBook[id]) : 0;
        if (book < avail) avail = book;
        if (assets > avail) revert InsufficientLiquidity(assets, avail);
    }

    function _capsOk(uint256 id, uint256 navBefore, uint256 addUsd) internal view returns (bool) {
        return navBefore + addUsd <= tvlCap[id] && totalNav() + addUsd <= globalCap;
    }

    function _checkCaps(uint256 id, uint256 navBefore, uint256 addUsd) internal view {
        if (navBefore + addUsd > tvlCap[id]) revert CapExceeded(navBefore + addUsd, tvlCap[id]);
        uint256 t = totalNav() + addUsd;
        if (t > globalCap) revert CapExceeded(t, globalCap);
    }
}
