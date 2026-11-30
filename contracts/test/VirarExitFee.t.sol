// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseTest} from "./Base.t.sol";
import {VirarVault} from "../src/VirarVault.sol";

contract VirarExitFeeTest is BaseTest {
    function setUp() public override {
        super.setUp();
        _deposit(alice, 0, 1000e6);
        _deposit(bob, 0, 1000e6);
    }

    function test_instantRedeem_pays10bpsLessAndFeeStaysInVault() public {
        uint256 navPsBefore = vault.navPerShare(0);
        assertEq(vault.previewRedeem(0, 1000e18), 999e6);
        vm.prank(alice);
        uint256 out = vault.redeem(0, 1000e18, alice);
        assertEq(out, 999e6); // 1,000 USDC of value minus 1 USDC fee
        assertEq(usdc.balanceOf(address(vault)), 1001e6); // the fee did not leave the vault
        assertEq(vault.usdcBook(0), 1001e6);
        assertGt(vault.navPerShare(0), navPsBefore); // bob's 1,000 shares are now worth 1,001 USDC
        assertEq(vault.nav(0), 1001e18);
    }

    function test_queuedRedeem_paysNoExitFee() public {
        vm.prank(alice);
        vault.requestRedeem(0, 1000e18, alice);
        vm.warp(block.timestamp + 60);
        _touchFeeds();
        vault.settle(0, 10);
        uint256 mgmt = uint256(1000e6) * 50 * 60 / (10_000 * 365 days); // 60 s of the 0.50% a year fee
        assertApproxEqAbs(vault.claimable(alice), 1000e6 - mgmt, 1);
    }

    function test_exitFee_adjustableAndCapped() public {
        vm.prank(owner);
        vm.expectRevert(VirarVault.FeeTooHigh.selector);
        vault.setExitFeeBps(101);

        vm.prank(alice);
        vm.expectRevert();
        vault.setExitFeeBps(0); // only the owner

        vm.prank(owner);
        vault.setExitFeeBps(0);
        vm.prank(alice);
        assertEq(vault.redeem(0, 1000e18, alice), 1000e6);
    }
}
