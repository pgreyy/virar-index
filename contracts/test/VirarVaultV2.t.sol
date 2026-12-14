// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseTest} from "./Base.t.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {VirarVault} from "../src/VirarVault.sol";
import {VirarVaultV2} from "../src/VirarVaultV2.sol";
import {VirarShareFactory} from "../src/VirarShareV2.sol";
import {VirarRebalancer} from "../src/VirarRebalancer.sol";

/// The v1 test base, with `vault` and `rebalancer` pointed at a VirarVaultV2 (same external interface for everything
/// the rebalancer and the helpers use). `v2` is the typed handle for the new functions.
contract VirarVaultV2Test is BaseTest {
    VirarVaultV2 v2;
    address carol = makeAddr("carol");
    address op = makeAddr("operator");

    function setUp() public override {
        super.setUp();
        vm.startPrank(owner);
        VirarShareFactory f = new VirarShareFactory();
        v2 = new VirarVaultV2(owner, registry, oracle, fees, f);
        f.setVault(address(v2));
        rebalancer = new VirarRebalancer(owner, registry, oracle, VirarVault(address(v2)));
        v2.setRebalancer(address(rebalancer));
        rebalancer.setRouter(address(router), address(router));
        v2.openStrategy(0, "Virar Test 0", "VT0");
        v2.openStrategy(1, "Virar Test 1", "VT1");
        vm.stopPrank();
        vault = VirarVault(address(v2));
    }

    function _bal(uint256 id, address who) internal view returns (uint256) {
        return IERC20(address(v2.share(id))).balanceOf(who);
    }

    /// Index 0 holds NVDA, WETH, METAc and USDC after a rebalance, so a switch moves a mixed slice.
    function _investIndex0() internal {
        _post(0, _weights(0.3e18, 0.2e18, 0.3e18, 0, 0.2e18));
        _rebalance(_ids(0), 10_000);
        assertGt(v2.holdings(0, address(nvda)), 0);
        assertGt(v2.holdings(0, address(weth)), 0);
    }

    // ------------------------------------------------------------------ switchIndex

    struct Snap {
        uint256 nps0;
        uint256 nps1;
        uint256 total;
        uint256 sh;
        uint256 bobValue;
    }

    function testFuzz_switch_keepsOtherHoldersValueUnchanged(uint256 a, uint256 b, uint256 c, uint256 fracBps) public {
        _deposit(alice, 0, bound(a, 10e6, 12_000e6)); // keeps every rebalance trade under the $10k chunk limit
        _deposit(bob, 0, bound(b, 10e6, 12_000e6));
        _deposit(carol, 1, bound(c, 1e6, 20_000e6));
        _investIndex0();
        _checkSwitch(bound(fracBps, 1, 10_000));
    }

    function _checkSwitch(uint256 fracBps) internal {
        Snap memory x;
        x.nps0 = v2.navPerShare(0);
        x.nps1 = v2.navPerShare(1);
        x.total = v2.totalNav();
        x.sh = _bal(0, bob) * fracBps / 10_000;
        vm.assume(x.sh > 0);
        x.bobValue = x.sh * x.nps0 / 1e18;

        vm.prank(bob);
        uint256 out = v2.switchIndex(0, 1, x.sh, 0);

        // every other holder: NAV per share of both indexes does not go down
        assertGe(v2.navPerShare(0), x.nps0, "from-index holders lost value");
        assertGe(v2.navPerShare(1), x.nps1, "to-index holders lost value");
        // nothing leaves the vault; the books still add up (to rounding)
        assertApproxEqAbs(v2.totalNav(), x.total, 1e6);
        // the switcher gets their slice less the 0.05% fee, and nothing more
        uint256 got = out * v2.navPerShare(1) / 1e18;
        assertLe(got, x.bobValue * 9995 / 10_000 + 1e6);
        // per-asset amounts round down in favour of the remaining holders: at most a hundredth of a cent
        assertApproxEqAbs(got, x.bobValue * 9995 / 10_000, 1e16);
    }

    function test_switch_refusesStaleOrOffSessionFeeds() public {
        _deposit(alice, 0, 1000e6);
        // weekend: feeds out of session
        vm.warp(SAT_1500);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VirarVault.NotInSession.selector, 0));
        v2.switchIndex(0, 1, 100e18, 0);
        // weekday, in session but outside US hours (instant window is US session)
        vm.warp(WED_0300);
        _touchFeeds();
        vm.prank(alice);
        vm.expectRevert(VirarVault.OutsideInstantWindow.selector);
        v2.switchIndex(0, 1, 100e18, 0);
        // US hours, but the ETH and BTC feeds are older than their 20-minute heartbeat
        vm.warp(WED_1500 + 2 hours);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VirarVault.NotInSession.selector, 0));
        v2.switchIndex(0, 1, 100e18, 0);
        // fresh again: allowed
        _touchFeeds();
        vm.prank(alice);
        assertGt(v2.switchIndex(0, 1, 100e18, 0), 0);
    }

    function test_switch_respectsToIndexCapAndMinOut() public {
        _deposit(alice, 0, 1000e6);
        _deposit(bob, 1, 400e6);
        vm.prank(owner);
        v2.setCaps(1, 500e18, 1_000_000e18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VirarVaultV2.Slippage.selector, 0.9995e18, 1e18));
        v2.switchIndex(0, 1, 1e18, 1e18);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VirarVault.CapExceeded.selector, 600e18 - 0.1e18, 500e18));
        v2.switchIndex(0, 1, 200e18, 0);
        vm.prank(alice);
        uint256 out = v2.switchIndex(0, 1, 99e18, 0); // 98.9505 USD fits under the cap
        assertEq(out, 98.9505e18);
        assertEq(v2.nav(1), 498.9505e18);
        vm.prank(alice);
        vm.expectRevert(VirarVaultV2.SameIndex.selector);
        v2.switchIndex(0, 0, 1e18, 0);
    }

    // ------------------------------------------------------------------ operators

    function test_operator_requestsClaimAndSwitchForOwner() public {
        _deposit(alice, 0, 1000e6);
        usdc.mint(alice, 500e6);
        vm.prank(alice);
        usdc.approve(address(v2), 500e6);

        vm.prank(op);
        vm.expectRevert(VirarVaultV2.NotAuthorized.selector);
        v2.requestRedeem(0, 100e18, op, alice);

        vm.prank(alice);
        assertTrue(v2.setOperator(op, true));
        assertTrue(v2.isOperator(alice, op));

        vm.startPrank(op);
        v2.requestDeposit(1, 500e6, alice, alice); // alice's USDC, queued for alice
        v2.requestRedeem(0, 100e18, alice, alice); // alice's shares escrowed
        uint256 out = v2.switchIndex(0, 1, 100e18, 0, alice, alice);
        vm.stopPrank();
        assertEq(usdc.balanceOf(alice), 0);
        assertEq(_bal(0, alice), 800e18);
        assertEq(_bal(1, alice), out);

        vm.warp(WED_1500 + 60);
        _touchFeeds();
        v2.settle(0, 10);
        v2.settle(1, 10);
        uint256 c = v2.claimable(alice);
        assertGt(c, 0);
        vm.prank(op);
        v2.claim(alice, alice);
        assertEq(usdc.balanceOf(alice), c);

        vm.prank(alice);
        v2.setOperator(op, false);
        vm.prank(op);
        vm.expectRevert(VirarVaultV2.NotAuthorized.selector);
        v2.switchIndex(0, 1, 1e18, 0, alice, op);
    }

    // ------------------------------------------------------------------ cancel

    function test_cancel_depositAndRedeemBeforeSettlement() public {
        _deposit(alice, 0, 1000e6);
        usdc.mint(bob, 300e6);
        vm.startPrank(bob);
        usdc.approve(address(v2), 300e6);
        uint256 di = v2.requestDeposit(0, 300e6, bob);
        vm.stopPrank();
        vm.prank(alice);
        uint256 ri = v2.requestRedeem(0, 400e18, alice);
        assertEq(v2.pendingDepositUsdc(), 300e6);

        vm.prank(alice);
        vm.expectRevert(VirarVaultV2.NotAuthorized.selector);
        v2.cancelRequest(0, di); // not alice's

        vm.prank(bob);
        assertEq(v2.cancelRequest(0, di), 300e6);
        assertEq(usdc.balanceOf(bob), 300e6);
        assertEq(v2.pendingDepositUsdc(), 0);

        vm.prank(alice);
        v2.setOperator(op, true);
        vm.prank(op);
        assertEq(v2.cancelRequest(0, ri), 400e18);
        assertEq(_bal(0, alice), 1000e18);
        assertEq(_bal(0, address(v2)), 0);

        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(VirarVaultV2.NotPending.selector, 0, di));
        v2.cancelRequest(0, di);

        // settle steps over cancelled entries; a settled request can no longer be cancelled
        vm.prank(alice);
        uint256 r2 = v2.requestRedeem(0, 100e18, alice);
        vm.warp(WED_1500 + 60);
        _touchFeeds();
        assertEq(v2.settle(0, 10), 3);
        assertEq(v2.queueHead(0), 3);
        assertGt(v2.claimable(alice), 0);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(VirarVaultV2.NotPending.selector, 0, r2));
        v2.cancelRequest(0, r2);
    }
}
