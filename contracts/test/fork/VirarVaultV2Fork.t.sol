// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VirarStrategyRegistry} from "../../src/VirarStrategyRegistry.sol";
import {VirarSignalOracle} from "../../src/VirarSignalOracle.sol";
import {VirarFeeModule} from "../../src/VirarFeeModule.sol";
import {VirarVault} from "../../src/VirarVault.sol";
import {VirarVaultV2} from "../../src/VirarVaultV2.sol";
import {VirarShareFactory} from "../../src/VirarShareV2.sol";
import {VirarRebalancer} from "../../src/VirarRebalancer.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";
import {VirarSession} from "../../src/lib/VirarSession.sol";

/// VirarVaultV2 on a Base fork, with real Coinbase NVDAc, Chainlink feeds and KyberSwap routes:
/// deposit, native switch, rebalance, redeem. Run with:
///   FOUNDRY_PROFILE=fork forge test --match-path test/fork/VirarVaultV2Fork.t.sol --fork-url $BASE_RPC_URL
/// (on hosts without IPv6 routing, set NODE_OPTIONS="--dns-result-order=ipv4first --network-family-autoselection-attempt-timeout=3000"
/// so the KyberSwap calls through vm.ffi connect)
contract VirarVaultV2ForkTest is Test {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant WETH = 0x4200000000000000000000000000000000000006;
    address constant CBBTC = 0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf;
    address constant NVDA = 0xb20000000000000000000078ee7ce2fE4908108C;
    address constant NVDA_FEED = 0x04689a41629776563E6822F76f2e57D148d28513;
    address constant ETH_FEED = 0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70;
    address constant BTC_FEED = 0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F;

    VirarSignalOracle oracle;
    VirarVaultV2 v2;
    VirarRebalancer rebalancer;
    address alice = makeAddr("alice");

    function setUp() public {
        if (block.chainid != 8453) vm.skip(true);
        uint256 t = block.timestamp;
        while (!VirarSession.isUsMarketOpen(t)) t += 30 minutes;
        vm.warp(t + 5 minutes);
        _refreshFeeds();

        VirarStrategyRegistry registry = new VirarStrategyRegistry(address(this), USDC, WETH, CBBTC);
        registry.setAsset(NVDA, NVDA_FEED, 86400, true);
        registry.setAsset(WETH, ETH_FEED, 1200, false);
        registry.setAsset(CBBTC, BTC_FEED, 1200, false);
        VirarStrategyRegistry.Slot[] memory s = new VirarStrategyRegistry.Slot[](1);
        s[0] = VirarStrategyRegistry.Slot(NVDA, VirarStrategyRegistry.Numeraire.USD);
        registry.create(VirarStrategyRegistry.Spec("Fork A", 10_000, 4000, 3000, 2000, 50, true, false), s);
        registry.create(VirarStrategyRegistry.Spec("Fork B", 10_000, 4000, 3000, 2000, 50, true, false), s);
        oracle = new VirarSignalOracle(address(this), registry, address(this));
        VirarShareFactory f = new VirarShareFactory();
        v2 = new VirarVaultV2(address(this), registry, oracle, new VirarFeeModule(address(this), address(this)), f);
        f.setVault(address(v2));
        rebalancer = new VirarRebalancer(address(this), registry, oracle, VirarVault(address(v2)));
        v2.setRebalancer(address(rebalancer));
        v2.openStrategy(0, "Virar Fork A", "VFA");
        v2.openStrategy(1, "Virar Fork B", "VFB");
    }

    function _refreshFeeds() internal {
        address[3] memory feeds = [NVDA_FEED, ETH_FEED, BTC_FEED];
        vm.clearMockedCalls();
        for (uint256 i; i < 3; i++) {
            (uint80 id, int256 answer,,,) = IAggregatorV3(feeds[i]).latestRoundData();
            vm.mockCall(feeds[i], abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
                abi.encode(id, answer, block.timestamp - 60, block.timestamp - 60, id));
        }
    }

    function _kyber(address tokenIn, address tokenOut, uint256 amountIn) internal returns (address router, uint256 out, bytes memory data) {
        string[] memory cmd = new string[](6);
        (cmd[0], cmd[1]) = ("node", "script/kyber-calldata.mjs");
        cmd[2] = vm.toString(tokenIn);
        cmd[3] = vm.toString(tokenOut);
        cmd[4] = vm.toString(amountIn);
        cmd[5] = vm.toString(address(rebalancer));
        return abi.decode(vm.ffi(cmd), (address, uint256, bytes));
    }

    /// Posts single-slot targets [NVDA, WETH, cbBTC, USDC] for one index and executes its net through KyberSwap.
    function _rebalanceTo(uint256 id, uint256 nvdaWeight) internal {
        uint256[] memory w = new uint256[](4);
        (w[0], w[3]) = (nvdaWeight, 1e18 - nvdaWeight);
        oracle.postTargets(id, w, new uint8[](1), new uint256[](1), bytes32("fork"));
        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        (, int256[] memory net) = rebalancer.preview(ids);
        VirarRebalancer.Swap[] memory sw = new VirarRebalancer.Swap[](1);
        address router;
        uint256 quoted;
        bytes memory data;
        if (net[0] > 0) {
            // buy: exact-in, so probe once and size the USDC to land on the need
            uint256 need = uint256(net[0]);
            uint256 usdcIn = need * v2.priceOf(NVDA) / 1e8 / 1e12;
            (, uint256 probe,) = _kyber(USDC, NVDA, usdcIn);
            usdcIn = usdcIn * need / probe + 1;
            (router, quoted, data) = _kyber(USDC, NVDA, usdcIn);
            sw[0] = VirarRebalancer.Swap(router, USDC, NVDA, usdcIn, quoted, data);
        } else {
            uint256 x = uint256(-net[0]);
            (router, quoted, data) = _kyber(NVDA, USDC, x);
            sw[0] = VirarRebalancer.Swap(router, NVDA, USDC, x, quoted, data);
        }
        rebalancer.setRouter(router, router);
        rebalancer.execute(ids, sw);
    }

    function test_fork_v2_depositSwitchRebalanceRedeem() public {
        // deposit 1000 USDC into index 0 and invest half in NVDAc
        deal(USDC, alice, 1000e6);
        vm.startPrank(alice);
        IERC20(USDC).approve(address(v2), 1000e6);
        uint256 sh = v2.deposit(0, 1000e6, alice);
        vm.stopPrank();
        _rebalanceTo(0, 0.5e18);
        uint256 nvdaHeld = v2.holdings(0, NVDA);
        assertGt(nvdaHeld, 0);
        emit log_named_uint("index 0 NAV after buying NVDAc (USD 18)", v2.nav(0));

        // native switch of the whole position: NVDAc and USDC move book to book, no swap
        uint256 navBefore = v2.nav(0);
        vm.prank(alice);
        uint256 out = v2.switchIndex(0, 1, sh, 0);
        assertEq(v2.holdings(0, NVDA), nvdaHeld - nvdaHeld * 9995 / 10_000);
        assertEq(v2.holdings(1, NVDA), nvdaHeld * 9995 / 10_000);
        assertApproxEqRel(v2.nav(1), navBefore * 9995 / 10_000, 1e12);
        assertEq(IERC20(address(v2.share(1))).balanceOf(alice), out);

        // index 1 targets all USDC: the next rebalance sells the NVDAc that came with the switch
        _rebalanceTo(1, 0);
        assertEq(v2.holdings(1, NVDA), 0);

        // instant redemption from index 1
        vm.prank(alice);
        uint256 got = v2.redeem(1, out, alice);
        assertEq(IERC20(USDC).balanceOf(alice), got);
        assertGe(got, 980e6); // two swaps, two keeper tips (2 USDC each), the 0.05% switch fee and the 0.10% exit fee
        emit log_named_uint("USDC back after deposit, switch, two rebalances, redeem (raw)", got);
    }
}
