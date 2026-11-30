// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VirarStrategyRegistry} from "../../src/VirarStrategyRegistry.sol";
import {VirarSignalOracle} from "../../src/VirarSignalOracle.sol";
import {VirarFeeModule} from "../../src/VirarFeeModule.sol";
import {VirarVault} from "../../src/VirarVault.sol";
import {VirarRebalancer} from "../../src/VirarRebalancer.sol";
import {VirarYieldAdapter} from "../../src/VirarYieldAdapter.sol";
import {IAavePool} from "../../src/interfaces/IAavePool.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";
import {VirarSession} from "../../src/lib/VirarSession.sol";

/// Base mainnet fork tests. Run with:
///   FOUNDRY_PROFILE=fork forge test --match-path 'test/fork/*' --fork-url $BASE_RPC_URL
/// Skipped automatically when not on a Base fork.
contract VirarForkTest is Test {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant WETH = 0x4200000000000000000000000000000000000006;
    address constant CBBTC = 0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf;
    address constant NVDA = 0xb20000000000000000000078ee7ce2fE4908108C;
    address constant NVDA_FEED = 0x04689a41629776563E6822F76f2e57D148d28513;
    address constant ETH_FEED = 0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70;
    address constant BTC_FEED = 0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F;
    address constant NVDA_POOL = 0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC; // Aerodrome NVDAc/USDC, source of test NVDAc
    address constant AAVE_POOL = 0xA238Dd80C259a72e81d7e4664a9801593F98d1c5;
    address constant A_USDC = 0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB;

    VirarStrategyRegistry registry;
    VirarSignalOracle oracle;
    VirarVault vault;
    VirarRebalancer rebalancer;
    VirarYieldAdapter adapter;
    address alice = makeAddr("alice");

    function setUp() public {
        if (block.chainid != 8453) vm.skip(true);
        _warpToUsHours();
        registry = new VirarStrategyRegistry(address(this), USDC, WETH, CBBTC);
        registry.setAsset(NVDA, NVDA_FEED, 86400, true);
        registry.setAsset(WETH, ETH_FEED, 1200, false);
        registry.setAsset(CBBTC, BTC_FEED, 1200, false);
        VirarStrategyRegistry.Slot[] memory s = new VirarStrategyRegistry.Slot[](1);
        s[0] = VirarStrategyRegistry.Slot(NVDA, VirarStrategyRegistry.Numeraire.USD);
        registry.create(VirarStrategyRegistry.Spec("Fork", 10_000, 4000, 3000, 2000, 50, true, false), s);
        oracle = new VirarSignalOracle(address(this), registry, address(this));
        vault = new VirarVault(address(this), registry, oracle, new VirarFeeModule(address(this), address(this)));
        rebalancer = new VirarRebalancer(address(this), registry, oracle, vault);
        vault.openStrategy(0, "Virar Fork", "VF");
        adapter = new VirarYieldAdapter(address(this), vault, IAavePool(AAVE_POOL), address(this));
        adapter.setAToken(USDC, A_USDC);
        vault.setYieldAdapter(address(adapter));
    }

    /// Moves the fork clock to the next US session and refreshes the NVDA round's timestamp (real price kept), so the
    /// rebalancer's US-hours rule and the oracle's session rule both hold whenever the test runs.
    function _warpToUsHours() internal {
        uint256 t = block.timestamp;
        while (!VirarSession.isUsMarketOpen(t)) t += 30 minutes;
        vm.warp(t + 5 minutes);
        _refreshFeed();
    }

    function _refreshFeed() internal {
        address[3] memory feeds = [NVDA_FEED, ETH_FEED, BTC_FEED];
        for (uint256 i; i < 3; i++) {
            (uint80 id, int256 answer,,,) = IAggregatorV3(feeds[i]).latestRoundData();
            vm.mockCall(feeds[i], abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
                abi.encode(id, answer, block.timestamp - 60, block.timestamp - 60, id));
        }
    }

    function _kyber(address tokenIn, address tokenOut, uint256 amountIn, address who)
        internal
        returns (address router, uint256 amountOut, bytes memory data)
    {
        string[] memory cmd = new string[](6);
        (cmd[0], cmd[1]) = ("node", "script/kyber-calldata.mjs");
        cmd[2] = vm.toString(tokenIn);
        cmd[3] = vm.toString(tokenOut);
        cmd[4] = vm.toString(amountIn);
        cmd[5] = vm.toString(who);
        return abi.decode(vm.ffi(cmd), (address, uint256, bytes));
    }

    function _depositUsdc(uint256 amount) internal {
        deal(USDC, alice, amount);
        vm.startPrank(alice);
        IERC20(USDC).approve(address(vault), amount);
        vault.deposit(0, amount, alice);
        vm.stopPrank();
    }

    // (1) real KyberSwap route NVDAc -> USDC through the rebalancer, min-out checked against Chainlink
    function test_fork_rebalancerSellsNvdaThroughKyberSwap() public {
        uint256 x = 5e8; // 5 NVDAc
        vault.setRebalancer(address(this));
        address[] memory t = new address[](1);
        t[0] = NVDA;
        uint256[] memory a = new uint256[](1);
        a[0] = x;
        vault.setBooks(0, t, a, 0);
        vm.prank(NVDA_POOL);
        IERC20(NVDA).transfer(address(vault), x);
        vault.setRebalancer(address(rebalancer));

        uint256[] memory w = new uint256[](4); // [NVDAc, WETH, cbBTC, USDC]
        w[3] = 1e18; // target: all USDC
        oracle.postTargets(0, w, new uint8[](1), new uint256[](1), bytes32("fork"));
        uint256[] memory ids = new uint256[](1);
        (, int256[] memory net) = rebalancer.preview(ids);
        assertEq(net[0], -int256(x));

        (address router, uint256 quoted, bytes memory data) = _kyber(NVDA, USDC, x, address(rebalancer));
        rebalancer.setRouter(router, router);
        VirarRebalancer.Swap[] memory sw = new VirarRebalancer.Swap[](1);
        sw[0] = VirarRebalancer.Swap(router, NVDA, USDC, x, quoted, data);

        (uint256 px,) = (vault.priceOf(NVDA), 0);
        uint256 fair = x * px / 1e8 / 1e12; // USDC at Chainlink
        uint256 navBefore = vault.nav(0);
        rebalancer.execute(ids, sw);

        assertEq(vault.holdings(0, NVDA), 0);
        uint256 got = uint256(vault.usdcBook(0)) + 2e6; // add back the keeper tip
        assertGe(got, fair * 9900 / 10_000); // min-out: at most 1% below Chainlink
        emit log_named_uint("chainlink value (USDC raw)", fair);
        emit log_named_uint("received (USDC raw)", got);
        emit log_named_int("cost vs chainlink (bps)", (int256(fair) - int256(got)) * 10_000 / int256(fair));
        assertLt(navBefore - vault.nav(0), navBefore / 100);
    }

    // (2) park and unpark USDC on the real Aave V3 pool, keeping 10% idle
    function test_fork_yieldAdapterParksAndUnparksOnAave() public {
        _depositUsdc(1000e6);
        adapter.park(USDC, 900e6);
        assertApproxEqAbs(adapter.parked(USDC), 900e6, 2);
        assertEq(IERC20(USDC).balanceOf(address(vault)), 100e6);
        assertApproxEqAbs(vault.backing(USDC), 1000e6, 2);

        vm.expectPartialRevert(VirarYieldAdapter.KeepLiquid.selector);
        adapter.park(USDC, 1e6); // would leave less than 10% idle

        adapter.unpark(USDC, 400e6);
        assertEq(IERC20(USDC).balanceOf(address(vault)), 500e6);
        assertApproxEqAbs(adapter.parked(USDC), 500e6, 2);
    }

    // (3) Aave interest becomes strategy NAV through harvest
    function test_fork_harvestCreditsAaveInterest() public {
        _depositUsdc(1000e6);
        adapter.park(USDC, 900e6);
        vm.warp(block.timestamp + 30 days);
        uint256 bookBefore = uint256(vault.usdcBook(0));
        uint256 backing = vault.backing(USDC);
        assertGt(backing, 1000e6);
        vault.harvest(USDC);
        uint256 gain = uint256(vault.usdcBook(0)) - bookBefore;
        emit log_named_uint("30-day interest on 900 USDC (raw)", gain);
        assertGt(gain, 0);
        assertApproxEqAbs(uint256(vault.usdcBook(0)), backing, 1); // books now match backing
    }
}
