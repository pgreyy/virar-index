// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseTest} from "./Base.t.sol";
import {VirarShare} from "../src/VirarShare.sol";
import {VirarSwitcher} from "../src/VirarSwitcher.sol";

contract VirarSwitcherTest is BaseTest {
    VirarSwitcher switcher;
    address carol = makeAddr("carol");

    function setUp() public override {
        super.setUp();
        switcher = new VirarSwitcher(owner, vault);
    }

    function _approve(address who, uint256 id, uint256 shares) internal {
        VirarShare s = vault.share(id);
        vm.prank(who);
        s.approve(address(switcher), shares);
    }

    function test_instant_redeemsAndDepositsInOneTx() public {
        _deposit(alice, 0, 1000e6);
        uint256 sh = vault.share(0).balanceOf(alice);
        uint256 expectOut = vault.previewRedeem(0, sh); // exit fee 0.10%, US hours so no off-hours fee
        _approve(alice, 0, sh);

        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VirarSwitcher.Slippage.selector, expectOut, expectOut + 1));
        switcher.switchInstant(0, 1, sh, expectOut + 1);

        vm.prank(alice);
        (uint256 out, uint256 newShares) = switcher.switchInstant(0, 1, sh, expectOut);
        assertEq(out, expectOut);
        assertApproxEqAbs(out, 999e6, 1); // 1000 USDC less 0.10%
        assertEq(vault.share(0).balanceOf(alice), 0);
        assertEq(vault.share(1).balanceOf(alice), newShares);
        assertEq(newShares, out * 1e12); // first deposit into index 1: one share per dollar
        assertEq(usdc.balanceOf(address(switcher)), 0);
        assertEq(vault.share(0).balanceOf(address(switcher)), 0);

        // outside the instant window both legs are refused before anything moves
        _deposit(bob, 0, 100e6);
        _approve(bob, 0, 100e18);
        vm.warp(SAT_1500);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(VirarSwitcher.NotInstant.selector, 0));
        switcher.switchInstant(0, 1, 100e18, 0);
    }

    function test_queued_freeRedeemThenDepositForUser() public {
        _deposit(alice, 0, 1000e6);
        _approve(alice, 0, 400e18);
        vm.prank(alice);
        uint256 sid = switcher.switchQueued(0, 1, 400e18);
        assertEq(vault.share(0).balanceOf(alice), 600e18);
        assertEq(vault.share(0).balanceOf(address(vault)), 400e18); // escrowed in the vault queue

        vm.warp(WED_1500 + 60);
        _touchFeeds();
        uint256 amount = switcher.process(sid); // settles the redemption itself, then queues the deposit
        uint256 fee = uint256(400e6) * 50 * 60 / (10_000 * 365 days); // 60 s of the 0.50%/yr fee, no exit fee
        assertApproxEqAbs(amount, 400e6 - fee, 1);
        VirarSwitcher.Switch memory s = switcher.getSwitch(sid);
        assertEq(uint8(s.status), uint8(VirarSwitcher.Status.Deposited));
        assertEq(s.usdc, amount);
        assertEq(vault.pendingDepositUsdc(), amount);
        assertEq(usdc.balanceOf(address(switcher)), 0);

        vm.expectRevert(abi.encodeWithSelector(VirarSwitcher.NotPending.selector, sid));
        switcher.process(sid);

        vm.warp(WED_1500 + 120);
        _touchFeeds();
        vault.settle(1, 10);
        assertEq(vault.share(1).balanceOf(alice), amount * 1e12);
    }

    function test_queued_thirdPartySettlesTwoSwitchesAtOnce() public {
        _deposit(alice, 0, 1000e6);
        _deposit(bob, 0, 3000e6);
        _approve(alice, 0, 250e18);
        _approve(bob, 0, 2000e18);
        vm.prank(alice);
        uint256 a = switcher.switchQueued(0, 1, 250e18);
        vm.prank(bob);
        uint256 b = switcher.switchQueued(0, 1, 2000e18);
        assertTrue(switcher.receiverOf(a) != switcher.receiverOf(b));

        // carol, unrelated, settles both redemptions in one call
        vm.warp(WED_1500 + 60);
        _touchFeeds();
        uint256 pps = vault.navPerShare(0);
        vm.prank(carol);
        assertEq(vault.settle(0, 10), 2);
        assertTrue(switcher.ready(a) && switcher.ready(b));

        // processed in reverse order: each switch still gets exactly its own payout
        uint256 gotB = switcher.process(b);
        uint256 gotA = switcher.process(a);
        // pps was read before settle accrued 60 s of the management fee, so allow 0.01%
        assertApproxEqRel(gotA, 250e18 * pps / 1e18 / 1e12, 1e14);
        assertApproxEqRel(gotB, 2000e18 * pps / 1e18 / 1e12, 1e14);
        assertApproxEqAbs(gotB, gotA * 8, 8); // same price for both: 2000 vs 250 shares
        assertEq(vault.claimable(switcher.receiverOf(a)), 0);
        assertEq(vault.claimable(switcher.receiverOf(b)), 0);
        assertEq(usdc.balanceOf(address(switcher)), 0);

        vm.warp(WED_1500 + 120);
        _touchFeeds();
        vault.settle(1, 10);
        VirarShare s1 = vault.share(1);
        assertApproxEqRel(s1.balanceOf(alice) * gotB, s1.balanceOf(bob) * gotA, 1e12); // shares in proportion to USDC
        assertApproxEqAbs(s1.balanceOf(alice), gotA * 1e12, 1e12);
    }
}
