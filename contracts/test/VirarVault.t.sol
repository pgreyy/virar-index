// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseTest} from "./Base.t.sol";
import {VirarVault} from "../src/VirarVault.sol";
import {VirarShare} from "../src/VirarShare.sol";

contract VirarVaultTest is BaseTest {
    // ---------------------------------------------------------------- share accounting

    function test_firstDeposit_oneSharePerDollar() public {
        uint256 shares = _deposit(alice, 0, 1000e6);
        assertEq(shares, 1000e18);
        assertEq(vault.nav(0), 1000e18);
        assertEq(vault.navPerShare(0), 1e18);
        assertEq(vault.usdcBook(0), 1000e6);
    }

    function test_depositAndRedeem_followNav() public {
        _deposit(alice, 0, 10_000e6);
        _post(0, _weights(0.5e18, 0, 0, 0, 0.5e18));
        _rebalance(_ids(0), 10_000); // buys ~33.33 NVDAc at $150, keeper tip 2 USDC
        uint256 navAfterRebalance = vault.nav(0);
        assertApproxEqAbs(navAfterRebalance, 9998e18, 1e15);

        fNvda.set(300e8, block.timestamp); // NVDA doubles
        uint256 nav2 = vault.nav(0);
        assertApproxEqRel(nav2, 14_998e18, 1e12);

        VirarShare s = vault.share(0);
        uint256 supplyBefore = s.totalSupply();
        uint256 bobShares = _deposit(bob, 0, 1000e6);
        assertEq(bobShares, 1000e18 * supplyBefore / nav2);

        uint256 navPs = vault.navPerShare(0);
        vm.prank(alice);
        uint256 out = vault.redeem(0, 1000e18, alice);
        uint256 gross = 1000e18 * navPs / 1e18 / 1e12;
        assertApproxEqAbs(out, gross - gross * 10 / 10_000, 2); // 10 bps instant exit fee
        assertEq(usdc.balanceOf(alice), out);
        assertGe(vault.navPerShare(0), navPs); // the fee stays with the remaining holders
    }

    function test_fee_streamsHalfPercentPerYear() public {
        _deposit(alice, 0, 10_000e6);
        vm.warp(block.timestamp + 364 days); // same weekday and time, still in session
        _touchFeeds();
        vault.accrue(0);
        VirarShare s = vault.share(0);
        uint256 expected = 0.005e18 * uint256(364) / 365; // treasury share of supply
        assertApproxEqRel(s.balanceOf(treasury) * 1e18 / s.totalSupply(), expected, 1e9);
    }

    function test_revert_tvlCap() public {
        usdc.mint(alice, 100_001e6);
        vm.startPrank(alice);
        usdc.approve(address(vault), 100_001e6);
        vm.expectRevert(abi.encodeWithSelector(VirarVault.CapExceeded.selector, 100_001e18, 100_000e18));
        vault.deposit(0, 100_001e6, alice);
        vm.stopPrank();
    }

    function test_revert_globalCap() public {
        vm.prank(owner);
        vault.setCaps(0, 1_000_000e18, 50_000e18);
        _deposit(alice, 1, 40_000e6);
        usdc.mint(bob, 20_000e6);
        vm.startPrank(bob);
        usdc.approve(address(vault), 20_000e6);
        vm.expectRevert(abi.encodeWithSelector(VirarVault.CapExceeded.selector, 60_000e18, 50_000e18));
        vault.deposit(0, 20_000e6, bob);
        vm.stopPrank();
    }

    function test_revert_instantDepositOffHours() public {
        vm.warp(SAT_1500);
        _touchFeeds();
        usdc.mint(alice, 1000e6);
        vm.startPrank(alice);
        usdc.approve(address(vault), 1000e6);
        vm.expectRevert(abi.encodeWithSelector(VirarVault.NotInSession.selector, 0));
        vault.deposit(0, 1000e6, alice);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- queue

    function test_queue_depositSettlesAtNextInSessionNav() public {
        vm.warp(SAT_1500);
        usdc.mint(alice, 1000e6);
        vm.startPrank(alice);
        usdc.approve(address(vault), 1000e6);
        vault.requestDeposit(0, 1000e6, alice);
        vm.stopPrank();
        assertEq(vault.pendingDepositUsdc(), 1000e6);
        assertEq(vault.share(0).balanceOf(alice), 0);

        vm.expectRevert(abi.encodeWithSelector(VirarVault.NotInSession.selector, 0));
        vault.settle(0, 10);

        vm.warp(MON_1500);
        _touchFeeds();
        assertEq(vault.settle(0, 10), 1);
        assertEq(vault.share(0).balanceOf(alice), 1000e18);
        assertEq(vault.pendingDepositUsdc(), 0);
        assertEq(vault.usdcBook(0), 1000e6);
    }

    function test_queue_waitsForARoundAfterTheRequest() public {
        vm.warp(block.timestamp + 10 minutes); // feeds were written at setUp, before the request
        usdc.mint(alice, 1000e6);
        vm.startPrank(alice);
        usdc.approve(address(vault), 1000e6);
        vault.requestDeposit(0, 1000e6, alice);
        vm.stopPrank();
        assertEq(vault.settle(0, 10), 0);
        vm.warp(block.timestamp + 1);
        _touchFeeds();
        assertEq(vault.settle(0, 10), 1);
        assertEq(vault.queueHead(0), 1);
    }

    function test_queue_redeemEscrowSettleClaim() public {
        _deposit(alice, 0, 1000e6);
        vm.prank(alice);
        vault.requestRedeem(0, 400e18, alice);
        VirarShare s = vault.share(0);
        assertEq(s.balanceOf(address(vault)), 400e18);
        assertEq(s.balanceOf(alice), 600e18);

        vm.warp(block.timestamp + 60);
        _touchFeeds();
        assertEq(vault.settle(0, 10), 1);
        assertEq(s.totalSupply(), 600e18 + s.balanceOf(treasury));
        // 60 seconds of the 0.50% a year fee: 400 USDC * 0.005 * 60 / 365 days, about 4 raw units
        uint256 fee = uint256(400e6) * 50 * 60 / (10_000 * 365 days);
        assertApproxEqAbs(vault.claimable(alice), 400e6 - fee, 1);

        uint256 c = vault.claimable(alice);
        vm.prank(alice);
        vault.claim();
        assertEq(usdc.balanceOf(alice), c);
        assertEq(vault.totalClaimable(), 0);
    }

    function test_redeemWaitsWhenUsdcIsInvested() public {
        _deposit(alice, 0, 10_000e6);
        _post(0, _weights(0.6e18, 0, 0.3e18, 0, 0.1e18));
        _rebalance(_ids(0), 10_000);
        assertLt(vault.usdcBook(0), 1000e6);

        vm.prank(alice);
        vm.expectRevert();
        vault.redeem(0, 5000e18, alice);

        vm.prank(alice);
        vault.requestRedeem(0, 5000e18, alice);
        vm.warp(block.timestamp + 60);
        _touchFeeds();
        assertEq(vault.settle(0, 10), 0); // stays queued until the rebalancer raises USDC
        assertEq(vault.queueHead(0), 0);
    }
}
