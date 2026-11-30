// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {BaseTest} from "./Base.t.sol";
import {VirarSignalOracle} from "../src/VirarSignalOracle.sol";
import {VirarSession} from "../src/lib/VirarSession.sol";

contract SessionHarness {
    function isDst(uint256 ts) external pure returns (bool) {
        return VirarSession.isDst(ts);
    }

    function isSessionOpen(uint256 ts) external pure returns (bool) {
        return VirarSession.isSessionOpen(ts);
    }

    function isUsMarketOpen(uint256 ts) external pure returns (bool) {
        return VirarSession.isUsMarketOpen(ts);
    }
}

/// Target format: asset weights [NVDA, META, WETH, cbBTC, USDC], partners per slot (0 USDC, 1 WETH, 2 cbBTC),
/// partner leg weights per slot. Strategies 0 and 1 are fixed (NVDA/WETH, META/USDC); strategy 2 is dynamic.
contract VirarSignalOracleTest is BaseTest {
    function _a(uint256 nv, uint256 me, uint256 we, uint256 cb, uint256 us) internal pure returns (uint256[] memory a) {
        a = new uint256[](5);
        (a[0], a[1], a[2], a[3], a[4]) = (nv, me, we, cb, us);
    }

    function _p(uint8 p0, uint8 p1) internal pure returns (uint8[] memory p) {
        p = new uint8[](2);
        (p[0], p[1]) = (p0, p1);
    }

    function _pw(uint256 w0, uint256 w1) internal pure returns (uint256[] memory w) {
        w = new uint256[](2);
        (w[0], w[1]) = (w0, w1);
    }

    // NVDA 30% + its WETH leg 10%, META 30% + its USDC leg 10%, buffer 20%
    function _postValid(uint256 id) internal {
        vm.prank(keeper);
        oracle.postTargets(id, _a(0.3e18, 0.3e18, 0.1e18, 0, 0.3e18), _p(1, 0), _pw(0.1e18, 0.1e18), keccak256("data"));
    }

    function test_postValidTargets_storesAndExposesRegime() public {
        _postValid(0);
        (uint256[] memory w, uint8[] memory p, bytes32 h, uint64 at, uint64 version) = oracle.targets(0);
        assertEq(w.length, 5);
        assertEq(p.length, 2);
        assertEq(h, keccak256("data"));
        assertEq(at, block.timestamp);
        assertEq(version, 1);
        (uint256 sw, uint8 partner, uint256 pw, uint256 shareBps) = oracle.regime(0, 0);
        assertEq(sw, 0.3e18);
        assertEq(partner, 1);
        assertEq(pw, 0.1e18);
        assertEq(shareBps, 7500);
    }

    function test_dynamicStrategy_mayPairAnySlotWithCbBtc() public {
        // dynamic strategy 2: NVDA paired with cbBTC, META paired with WETH
        vm.prank(keeper);
        oracle.postTargets(2, _a(0.3e18, 0.3e18, 0.1e18, 0.2e18, 0.1e18), _p(2, 1), _pw(0.2e18, 0.1e18), bytes32(0));
        (, uint8 partner,,) = oracle.regime(2, 0);
        assertEq(partner, 2);
    }

    function test_revert_fixedStrategyCannotChangePartner() public {
        // strategy 0 pairs NVDA with WETH in the registry; cbBTC is refused
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.PartnerNotAllowed.selector, 0, 2));
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0, 0.1e18, 0.3e18), _p(2, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_partnerLegsMustMatchAssetWeights() public {
        // WETH asset weight 15% but the WETH partner legs add to 10%
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.PartnerLegsMismatch.selector, 1, 0.1e18, 0.15e18));
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0.15e18, 0, 0.25e18), _p(1, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_cbBtcWithoutABtcLeg() public {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.PartnerLegsMismatch.selector, 2, 0, 0.05e18));
        oracle.postTargets(2, _a(0.3e18, 0.3e18, 0.1e18, 0.05e18, 0.25e18), _p(1, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_notKeeper() public {
        vm.expectRevert(VirarSignalOracle.NotKeeper.selector);
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0.1e18, 0, 0.3e18), _p(1, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_badSum() public {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.BadSum.selector, 0.99e18));
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0.1e18, 0, 0.29e18), _p(1, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_badLength() public {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.BadLength.selector, 5, 3));
        oracle.postTargets(0, new uint256[](3), _p(1, 0), _pw(0, 0), bytes32(0));
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.BadLength.selector, 2, 1));
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0.1e18, 0, 0.3e18), new uint8[](1), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_slotCapCountsStockAndPartnerLeg() public {
        // META 50% + its USDC leg 15% = 65% > 60% cap
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.SlotCap.selector, 1, 0.65e18, 0.6e18));
        oracle.postTargets(0, _a(0.1e18, 0.5e18, 0.1e18, 0, 0.3e18), _p(1, 0), _pw(0.1e18, 0.15e18), bytes32(0));
    }

    function test_revert_ethCap() public {
        // WETH 45% > 40%
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.NumeraireCap.selector, 1, 0.45e18, 0.4e18));
        oracle.postTargets(0, _a(0.1e18, 0.2e18, 0.45e18, 0, 0.25e18), _p(1, 0), _pw(0.45e18, 0.1e18), bytes32(0));
    }

    function test_revert_btcCap() public {
        // dynamic strategy: cbBTC 35% > 30%
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.NumeraireCap.selector, 2, 0.35e18, 0.3e18));
        oracle.postTargets(2, _a(0.1e18, 0.2e18, 0.2e18, 0.35e18, 0.15e18), _p(2, 1), _pw(0.35e18, 0.2e18), bytes32(0));
    }

    function test_revert_staleStockFeed() public {
        fNvda.set(150e8, block.timestamp - 86401);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.FeedNotLive.selector, address(nvda)));
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0.1e18, 0, 0.3e18), _p(1, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_staleCryptoFeed() public {
        fBtc.set(60_000e8, block.timestamp - 1201); // checked even when no slot holds cbBTC
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.FeedNotLive.selector, address(cbbtc)));
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0.1e18, 0, 0.3e18), _p(1, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_revert_outsideSession() public {
        vm.warp(SAT_1500);
        _touchFeeds();
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.FeedNotLive.selector, address(nvda)));
        oracle.postTargets(0, _a(0.3e18, 0.3e18, 0.1e18, 0, 0.3e18), _p(1, 0), _pw(0.1e18, 0.1e18), bytes32(0));
    }

    function test_session_dstAndWindows() public {
        SessionHarness h = new SessionHarness();
        assertFalse(h.isDst(1772953140)); // 2026-03-08 06:59 UTC
        assertTrue(h.isDst(1772953200)); // 2026-03-08 07:00 UTC, DST starts
        assertTrue(h.isDst(1793512740)); // 2026-11-01 05:59 UTC
        assertFalse(h.isDst(1793512800)); // 2026-11-01 06:00 UTC, DST ends
        assertFalse(h.isSessionOpen(SAT_1500));
        assertFalse(h.isSessionOpen(1796603400)); // Mon 00:30 UTC = Sun 19:30 New York
        assertTrue(h.isSessionOpen(1796605200)); // Mon 01:00 UTC = Sun 20:00 New York
        assertFalse(h.isUsMarketOpen(1784120400)); // Wed 15 Jul 13:00 UTC = 09:00 EDT
        assertTrue(h.isUsMarketOpen(1784124000)); // 10:00 EDT
        assertTrue(h.isUsMarketOpen(WED_1500));
        assertFalse(h.isUsMarketOpen(WED_0300));
    }
}
