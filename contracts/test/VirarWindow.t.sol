// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseTest} from "./Base.t.sol";
import {VirarVault} from "../src/VirarVault.sol";
import {VirarRebalancer} from "../src/VirarRebalancer.sol";
import {VirarSession} from "../src/lib/VirarSession.sol";

/// Mode switch (US session vs 24/5) and the off-hours instant fee.
contract VirarWindowTest is BaseTest {
    function setUp() public override {
        super.setUp();
        _deposit(bob, 0, 1000e6); // Wednesday 10:00 New York: US hours
    }

    function _night() internal {
        vm.warp(WED_0300 + 7 days); // Tuesday 22:00 New York: feeds in session, US market closed
        _touchFeeds();
        vault.accrue(0); // charge the management fee first so the share price read by a test is the one used
    }

    function _approve(address who, uint256 amount) internal {
        usdc.mint(who, amount);
        vm.prank(who);
        usdc.approve(address(vault), amount);
    }

    function test_defaultMode_isUsSessionAndBlocksInstantAtNight() public {
        assertEq(uint8(vault.instantWindow()), uint8(VirarSession.Window.UsSession));
        assertEq(uint8(rebalancer.tradingWindow()), uint8(VirarSession.Window.UsSession));
        _night();
        _approve(alice, 1000e6);
        vm.prank(alice);
        vm.expectRevert(VirarVault.OutsideInstantWindow.selector);
        vault.deposit(0, 1000e6, alice);
        vm.prank(bob);
        vm.expectRevert(VirarVault.OutsideInstantWindow.selector);
        vault.redeem(0, 100e18, bob);
        (bool open,) = vault.instantStatus(0);
        assertFalse(open);
    }

    function test_feeds24x5_offHoursDepositPays50bpsThatStaysInVault() public {
        vm.prank(owner);
        vault.setInstantWindow(VirarSession.Window.Feeds24x5);
        _night();
        (bool open, uint256 bps) = vault.instantStatus(0);
        assertTrue(open);
        assertEq(bps, 50);

        uint256 navPs = vault.navPerShare(0);
        _approve(alice, 1000e6);
        vm.prank(alice);
        uint256 shares = vault.deposit(0, 1000e6, alice);
        assertApproxEqRel(shares * navPs / 1e18, 995e18, 1e12); // shares worth 995 USDC
        assertEq(vault.usdcBook(0), 2000e6); // the full 1,000 USDC is booked
        assertGt(vault.navPerShare(0), navPs); // the 5 USDC fee went to the existing holders
    }

    function test_feeds24x5_offHoursRedeemPaysExitPlusOffHoursFee() public {
        vm.prank(owner);
        vault.setInstantWindow(VirarSession.Window.Feeds24x5);
        _night();
        uint256 gross = vault.navPerShare(0) * 100e18 / 1e18 / 1e12;
        assertEq(vault.previewRedeem(0, 100e18), gross - gross * 60 / 10_000);
        vm.prank(bob);
        uint256 out = vault.redeem(0, 100e18, bob);
        assertApproxEqAbs(out, gross - gross * 60 / 10_000, 1); // 10 bps exit + 50 bps off-hours
    }

    function test_feeds24x5_noOffHoursFeeDuringUsHours() public {
        vm.prank(owner);
        vault.setInstantWindow(VirarSession.Window.Feeds24x5);
        (, uint256 bps) = vault.instantStatus(0);
        assertEq(bps, 0);
        assertEq(_deposit(alice, 0, 1000e6), 1000e18);
    }

    function test_staleFeeds_instantDisabledInBothModes_queueWorks() public {
        vm.prank(owner);
        vault.setInstantWindow(VirarSession.Window.Feeds24x5);
        vm.warp(SAT_1500);
        _approve(alice, 1000e6);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VirarVault.NotInSession.selector, 0));
        vault.deposit(0, 1000e6, alice);
        vm.prank(alice);
        vault.requestDeposit(0, 1000e6, alice);
        assertEq(vault.pendingDepositUsdc(), 1000e6);
    }

    function test_offHoursFee_cappedAndOwnerOnly() public {
        vm.prank(owner);
        vm.expectRevert(VirarVault.FeeTooHigh.selector);
        vault.setOffHoursFeeBps(101);
        vm.prank(alice);
        vm.expectRevert();
        vault.setOffHoursFeeBps(10);
        vm.prank(alice);
        vm.expectRevert();
        vault.setInstantWindow(VirarSession.Window.Feeds24x5);
        vm.prank(owner);
        vault.setOffHoursFeeBps(100);
        assertEq(vault.offHoursFeeBps(), 100);
    }

    function test_rebalancer_feeds24x5_tradesOutsideUsHours() public {
        _post(0, _weights(0.3e18, 0.1e18, 0.3e18, 0.1e18, 0.2e18));
        _night();
        _post(0, _weights(0.3e18, 0.1e18, 0.3e18, 0.1e18, 0.2e18)); // fresh targets at night
        VirarRebalancer.Swap[] memory sw = _swapsFor(_ids(0), 10_000);
        vm.prank(keeper);
        vm.expectRevert(VirarRebalancer.OutsideUsHours.selector);
        rebalancer.execute(_ids(0), sw);

        vm.prank(alice);
        vm.expectRevert();
        rebalancer.setTradingWindow(VirarSession.Window.Feeds24x5); // only the owner
        vm.prank(owner);
        rebalancer.setTradingWindow(VirarSession.Window.Feeds24x5);
        vm.prank(keeper);
        rebalancer.execute(_ids(0), sw);
        assertGt(vault.holdings(0, address(nvda)), 0);
    }
}
