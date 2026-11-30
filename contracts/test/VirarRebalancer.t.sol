// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseTest} from "./Base.t.sol";
import {VirarRebalancer} from "../src/VirarRebalancer.sol";
import {MockRouter} from "./mocks/Mocks.sol";

contract VirarRebalancerTest is BaseTest {
    function setUp() public override {
        super.setUp();
        _deposit(alice, 0, 10_000e6);
        // NVDA 30%, ETH leg 10%, META 30%, USDC leg 10%, buffer 20%
        _post(0, _weights(0.3e18, 0.1e18, 0.3e18, 0.1e18, 0.2e18));
    }

    function test_execute_booksTargetsAndPaysTip() public {
        _rebalance(_ids(0), 9950); // fills 0.5% below Chainlink, inside the 1% max slippage
        assertApproxEqAbs(vault.holdings(0, address(nvda)), 20e8, 1); // $3,000 / $150
        assertApproxEqAbs(vault.holdings(0, address(meta)), 5e8, 1); // $3,000 / $600
        assertApproxEqAbs(vault.holdings(0, address(weth)), 0.625e18, 1e6); // $1,000 / $1,600
        assertEq(usdc.balanceOf(keeper), 2e6);
        // NAV falls by the 0.5% fill cost on $7,000 bought plus the 2 USDC tip
        assertApproxEqRel(vault.nav(0), 10_000e18 - 35.18e18 - 2e18, 1e14);
        vault.assertBacked(new address[](0));
    }

    function test_revert_minOut() public {
        // the keeper claims a fair quote (passes the basis gate) but the router fills 2% short
        VirarRebalancer.Swap[] memory sw = _swapsFor(_ids(0), 10_000);
        VirarRebalancer.Swap memory s = sw[0];
        uint256 short = s.quotedOut * 98 / 100;
        sw[0].data = abi.encodeCall(MockRouter.swap, (s.tokenIn, s.tokenOut, s.amountIn, short));
        vm.prank(keeper);
        vm.expectPartialRevert(VirarRebalancer.MinOut.selector);
        rebalancer.execute(_ids(0), sw);
    }

    function test_revert_basisOutOfBand() public {
        VirarRebalancer.Swap[] memory sw = _swapsFor(_ids(0), 10_000);
        sw[0].quotedOut = sw[0].quotedOut * 98 / 100; // quote 2% away from NAV, band is 1.5%
        vm.prank(keeper);
        vm.expectPartialRevert(VirarRebalancer.BasisOutOfBand.selector);
        rebalancer.execute(_ids(0), sw);
    }

    function test_revert_routerNotWhitelisted() public {
        VirarRebalancer.Swap[] memory sw = _swapsFor(_ids(0), 10_000);
        MockRouter other = new MockRouter();
        sw[0].router = address(other);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarRebalancer.RouterNotAllowed.selector, address(other)));
        rebalancer.execute(_ids(0), sw);
    }

    function test_revert_outsideUsHours() public {
        vm.warp(WED_0300 + 7 days); // Tuesday 22:00 New York: feeds in session, US market closed
        _touchFeeds();
        VirarRebalancer.Swap[] memory sw = new VirarRebalancer.Swap[](0);
        vm.expectRevert(VirarRebalancer.OutsideUsHours.selector);
        rebalancer.execute(_ids(0), sw);
    }

    function test_revert_chunkTooLarge() public {
        vm.prank(owner);
        rebalancer.setParams(VirarRebalancer.Params(100, 150, 2000e18, 5e18, 2 days, 2e6));
        VirarRebalancer.Swap[] memory sw = _swapsFor(_ids(0), 10_000); // $3,000 legs
        vm.prank(keeper);
        vm.expectPartialRevert(VirarRebalancer.ChunkTooLarge.selector);
        rebalancer.execute(_ids(0), sw);
    }

    function test_revert_netNotClosed() public {
        VirarRebalancer.Swap[] memory sw = _swapsFor(_ids(0), 10_000);
        VirarRebalancer.Swap[] memory partial_ = new VirarRebalancer.Swap[](1);
        partial_[0] = sw[0];
        vm.prank(keeper);
        vm.expectPartialRevert(VirarRebalancer.NetNotClosed.selector);
        rebalancer.execute(_ids(0), partial_);
    }

    function test_netting_oppositeTargetsTradeNothing() public {
        // strategy 0 holds 50% NVDA; strategy 1 has the same NAV in USDC
        _post(0, _weights(0.5e18, 0, 0, 0, 0.5e18));
        _rebalance(_ids(0), 10_000);
        uint256 held0 = vault.holdings(0, address(nvda));
        _deposit(bob, 1, 10_000e6); // its 50% target ($5,000) equals what strategy 0 holds

        // strategy 0 exits NVDA, strategy 1 enters it: the nets cancel
        _post(0, _weights(0, 0, 0, 0, 1e18));
        _post(1, _weights(0.5e18, 0, 0, 0, 0.5e18));
        uint256[] memory both = new uint256[](2);
        (both[0], both[1]) = (0, 1);
        (, int256[] memory net) = rebalancer.preview(both);
        for (uint256 j; j < net.length; j++) assertLe(net[j] >= 0 ? net[j] : -net[j], 1);

        uint256 nvdaInVault = nvda.balanceOf(address(vault));
        vm.prank(keeper);
        rebalancer.execute(both, new VirarRebalancer.Swap[](0));
        assertEq(nvda.balanceOf(address(vault)), nvdaInVault); // no token left the vault
        assertEq(vault.holdings(0, address(nvda)), 0);
        assertApproxEqAbs(vault.holdings(1, address(nvda)), held0, 1);
        // each strategy pays half of the 2 USDC tip; values are otherwise unchanged
        assertApproxEqAbs(vault.nav(0), 9997e18, 1e16);
        assertApproxEqAbs(vault.nav(1), 9999e18, 1e16);
    }
}
