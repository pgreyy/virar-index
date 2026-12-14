// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VirarVault} from "../../src/VirarVault.sol";
import {VirarStrategyRegistry} from "../../src/VirarStrategyRegistry.sol";
import {VirarSwitcher} from "../../src/VirarSwitcher.sol";
import {IAggregatorV3} from "../../src/interfaces/IAggregatorV3.sol";
import {VirarSession} from "../../src/lib/VirarSession.sol";

/// Both switch paths against the deployed Base vault. Run with:
///   FOUNDRY_PROFILE=fork forge test --match-path test/fork/VirarSwitcherFork.t.sol --fork-url $BASE_RPC_URL
contract VirarSwitcherForkTest is Test {
    VirarVault constant VAULT = VirarVault(0x7573D193B34189F002fa85D41e0Fdf6e191e7764);
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    uint256 constant DEFENSIVE = 3;
    uint256 constant FLAGSHIP = 0;

    VirarSwitcher switcher;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address carol = makeAddr("carol");

    function setUp() public {
        if (block.chainid != 8453) vm.skip(true);
        uint256 t = block.timestamp;
        while (!VirarSession.isUsMarketOpen(t)) t += 30 minutes;
        vm.warp(t + 5 minutes);
        _refreshFeeds();
        switcher = new VirarSwitcher(address(this), VAULT);
    }

    /// Keeps every real Chainlink answer and moves its round time to one minute ago, for both indexes' feeds.
    function _refreshFeeds() internal {
        VirarStrategyRegistry reg = VAULT.registry();
        uint256[2] memory ids = [DEFENSIVE, FLAGSHIP];
        for (uint256 k; k < 2; k++) {
            VirarStrategyRegistry.Slot[] memory s = reg.slots(ids[k]);
            for (uint256 i; i < s.length; i++) _mock(reg.asset(s[i].stock).feed);
        }
        _mock(reg.asset(reg.weth()).feed);
        _mock(reg.asset(reg.cbBtc()).feed);
    }

    function _mock(address feed) internal {
        (uint80 id, int256 answer,,,) = IAggregatorV3(feed).latestRoundData();
        vm.mockCall(feed, abi.encodeWithSelector(IAggregatorV3.latestRoundData.selector),
            abi.encode(id, answer, block.timestamp - 60, block.timestamp - 60, id));
    }

    function _depositDefensive(address who, uint256 amount) internal returns (uint256 shares) {
        deal(USDC, who, amount);
        vm.startPrank(who);
        IERC20(USDC).approve(address(VAULT), amount);
        shares = VAULT.deposit(DEFENSIVE, amount, who);
        IERC20(address(VAULT.share(DEFENSIVE))).approve(address(switcher), shares);
        vm.stopPrank();
    }

    function test_fork_switchBothPaths() public {
        // instant: Defensive -> Flagship in one transaction
        uint256 sh = _depositDefensive(alice, 50e6);
        uint256 expectOut = VAULT.previewRedeem(DEFENSIVE, sh);
        vm.prank(alice);
        (uint256 out, uint256 newShares) = switcher.switchInstant(DEFENSIVE, FLAGSHIP, sh, expectOut);
        assertEq(out, expectOut);
        assertEq(IERC20(address(VAULT.share(FLAGSHIP))).balanceOf(alice), newShares);
        assertEq(IERC20(address(VAULT.share(DEFENSIVE))).balanceOf(alice), 0);
        emit log_named_uint("instant: 50 USDC in, USDC moved (raw)", out);

        // queued: two users, carol settles both redemptions at once, each switch gets its own payout
        uint256 shB = _depositDefensive(bob, 80e6);
        uint256 shC = _depositDefensive(carol, 20e6);
        vm.prank(bob);
        uint256 b = switcher.switchQueued(DEFENSIVE, FLAGSHIP, shB);
        vm.prank(carol);
        uint256 c = switcher.switchQueued(DEFENSIVE, FLAGSHIP, shC);

        uint256 t0 = block.timestamp;
        vm.warp(t0 + 120);
        _refreshFeeds();
        uint256 pps = VAULT.navPerShare(DEFENSIVE);
        uint256 head = VAULT.queueHead(DEFENSIVE);
        VAULT.settle(DEFENSIVE, switcher.getSwitch(c).queueIndex - head + 1);
        uint256 gotC = switcher.process(c);
        uint256 gotB = switcher.process(b);
        assertApproxEqRel(gotB, shB * pps / 1e18 / 1e12, 1e14);
        assertApproxEqRel(gotC, shC * pps / 1e18 / 1e12, 1e14);
        assertEq(IERC20(USDC).balanceOf(address(switcher)), 0);

        uint256 before = IERC20(address(VAULT.share(FLAGSHIP))).balanceOf(bob);
        vm.warp(t0 + 240);
        _refreshFeeds();
        VAULT.settle(FLAGSHIP, VAULT.queueLength(FLAGSHIP) - VAULT.queueHead(FLAGSHIP));
        assertGt(IERC20(address(VAULT.share(FLAGSHIP))).balanceOf(bob), before);
        assertGt(IERC20(address(VAULT.share(FLAGSHIP))).balanceOf(carol), 0);
        emit log_named_uint("queued: bob USDC moved (raw)", gotB);
        emit log_named_uint("queued: carol USDC moved (raw)", gotC);
    }
}
