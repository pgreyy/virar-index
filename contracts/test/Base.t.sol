// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {MockERC20, MockFeed, MockRouter} from "./mocks/Mocks.sol";
import {VirarStrategyRegistry} from "../src/VirarStrategyRegistry.sol";
import {VirarSignalOracle} from "../src/VirarSignalOracle.sol";
import {VirarFeeModule} from "../src/VirarFeeModule.sol";
import {VirarVault} from "../src/VirarVault.sol";
import {VirarRebalancer} from "../src/VirarRebalancer.sol";

abstract contract BaseTest is Test {
    // Wed 2 Dec 2026 15:00 UTC = 10:00 New York: in session and in US hours
    uint256 internal constant WED_1500 = 1796223600;
    uint256 internal constant SAT_1500 = 1796482800;
    uint256 internal constant WED_0300 = 1796180400; // Tue 22:00 New York: in session, outside US hours
    uint256 internal constant MON_1500 = WED_1500 + 5 days;

    MockERC20 usdc;
    MockERC20 weth;
    MockERC20 cbbtc;
    MockERC20 nvda;
    MockERC20 meta;
    MockFeed fNvda;
    MockFeed fMeta;
    MockFeed fEth;
    MockFeed fBtc;
    MockRouter router;

    VirarStrategyRegistry registry;
    VirarSignalOracle oracle;
    VirarFeeModule fees;
    VirarVault vault;
    VirarRebalancer rebalancer;

    address owner = makeAddr("owner");
    address keeper = makeAddr("keeper");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    function setUp() public virtual {
        vm.warp(WED_1500);
        usdc = new MockERC20("USDC", 6);
        weth = new MockERC20("WETH", 18);
        cbbtc = new MockERC20("cbBTC", 8);
        nvda = new MockERC20("NVDAc", 8);
        meta = new MockERC20("METAc", 8);
        fNvda = new MockFeed(150e8);
        fMeta = new MockFeed(600e8);
        fEth = new MockFeed(1600e8);
        fBtc = new MockFeed(60_000e8);
        router = new MockRouter();

        registry = new VirarStrategyRegistry(owner, address(usdc), address(weth), address(cbbtc));
        vm.startPrank(owner);
        registry.setAsset(address(weth), address(fEth), 1200, false);
        registry.setAsset(address(cbbtc), address(fBtc), 1200, false);
        registry.setAsset(address(nvda), address(fNvda), 86400, true);
        registry.setAsset(address(meta), address(fMeta), 86400, true);
        oracle = new VirarSignalOracle(owner, registry, keeper);
        fees = new VirarFeeModule(owner, treasury);
        vault = new VirarVault(owner, registry, oracle, fees);
        rebalancer = new VirarRebalancer(owner, registry, oracle, vault);
        vault.setRebalancer(address(rebalancer));
        rebalancer.setRouter(address(router), address(router));
        _createStrategy(false); // id 0
        _createStrategy(false); // id 1
        _createStrategy(true); // id 2: dynamic partners
        vault.openStrategy(0, "Virar Test 0", "VT0");
        vault.openStrategy(1, "Virar Test 1", "VT1");
        vm.stopPrank();
    }

    /// slots: NVDAc vs ETH, METAc vs USDC; slot cap 60%, ETH cap 40%, BTC cap 30%, fee 0.50%
    function _createStrategy(bool dynamic) internal returns (uint256) {
        VirarStrategyRegistry.Slot[] memory s = new VirarStrategyRegistry.Slot[](2);
        s[0] = VirarStrategyRegistry.Slot(address(nvda), VirarStrategyRegistry.Numeraire.ETH);
        s[1] = VirarStrategyRegistry.Slot(address(meta), VirarStrategyRegistry.Numeraire.USD);
        return registry.create(VirarStrategyRegistry.Spec("Test", 6000, 4000, 3000, 2000, 50, true, dynamic), s);
    }

    function _touchFeeds() internal {
        fNvda.touch();
        fMeta.touch();
        fEth.touch();
        fBtc.touch();
    }

    function _weights(uint256 a, uint256 b, uint256 c, uint256 d, uint256 e) internal pure returns (uint256[] memory w) {
        w = new uint256[](5);
        (w[0], w[1], w[2], w[3], w[4]) = (a, b, c, d, e);
    }

    /// @dev Takes the slot-leg layout of _weights (NVDA, its ETH leg, META, its USDC leg, buffer) and posts it in
    /// the asset format [NVDA, META, WETH, cbBTC, USDC] with partners [WETH, USDC].
    function _post(uint256 id, uint256[] memory w) internal {
        (uint256[] memory a, uint8[] memory p, uint256[] memory pw) = _assetFormat(w);
        vm.prank(keeper);
        oracle.postTargets(id, a, p, pw, keccak256(abi.encode(a)));
    }

    function _assetFormat(uint256[] memory w) internal pure returns (uint256[] memory a, uint8[] memory p, uint256[] memory pw) {
        a = new uint256[](5);
        (a[0], a[1], a[2], a[3], a[4]) = (w[0], w[2], w[1], 0, w[3] + w[4]);
        p = new uint8[](2);
        (p[0], p[1]) = (1, 0);
        pw = new uint256[](2);
        (pw[0], pw[1]) = (w[1], w[3]);
    }

    /// @dev Builds swaps that close the batch's net exactly, with the mock router filling at `rateBps` of fair value.
    function _swapsFor(uint256[] memory ids, uint256 rateBps) internal view returns (VirarRebalancer.Swap[] memory sw) {
        (address[] memory toks, int256[] memory net) = rebalancer.preview(ids);
        uint256 n;
        for (uint256 j; j < toks.length; j++) if (net[j] != 0) n++;
        sw = new VirarRebalancer.Swap[](n);
        uint256 k;
        for (uint256 j; j < toks.length; j++) {
            if (net[j] == 0) continue;
            uint256 price = vault.priceOf(toks[j]);
            uint8 dec = registry.asset(toks[j]).decimals;
            if (net[j] > 0) {
                uint256 need = uint256(net[j]);
                // USDC in, sized so the fill at rateBps delivers `need`
                uint256 amountIn = (need * price / 10 ** dec / 1e12) * 10_000 / rateBps + 1;
                uint256 fair = amountIn * 1e12 * 10 ** dec / price;
                uint256 out = fair * rateBps / 10_000;
                if (out > need) out = need;
                sw[k++] = VirarRebalancer.Swap(address(router), address(usdc), toks[j], amountIn, out,
                    abi.encodeCall(router.swap, (address(usdc), toks[j], amountIn, out)));
            } else {
                uint256 amountIn = uint256(-net[j]);
                uint256 fair = amountIn * price / 10 ** dec / 1e12;
                uint256 out = fair * rateBps / 10_000;
                sw[k++] = VirarRebalancer.Swap(address(router), toks[j], address(usdc), amountIn, out,
                    abi.encodeCall(router.swap, (toks[j], address(usdc), amountIn, out)));
            }
        }
    }

    function _rebalance(uint256[] memory ids, uint256 rateBps) internal {
        VirarRebalancer.Swap[] memory sw = _swapsFor(ids, rateBps);
        vm.prank(keeper);
        rebalancer.execute(ids, sw);
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory x) {
        x = new uint256[](1);
        x[0] = a;
    }

    function _deposit(address who, uint256 id, uint256 amount) internal returns (uint256 shares) {
        usdc.mint(who, amount);
        vm.startPrank(who);
        usdc.approve(address(vault), amount);
        shares = vault.deposit(id, amount, who);
        vm.stopPrank();
    }
}
