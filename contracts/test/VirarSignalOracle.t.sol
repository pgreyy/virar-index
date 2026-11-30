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

contract VirarSignalOracleTest is BaseTest {
    // valid: NVDA 30%, ETH leg 10%, META 30%, USDC leg 10%, buffer 20%
    function _valid() internal pure returns (uint256[] memory) {
        return _weights(0.3e18, 0.1e18, 0.3e18, 0.1e18, 0.2e18);
    }

    function test_postValidTargets_storesAndExposesRegime() public {
        vm.prank(keeper);
        oracle.postTargets(0, _valid(), keccak256("data"));
        (uint256[] memory w, bytes32 h, uint64 at, uint64 version) = oracle.targets(0);
        assertEq(w.length, 5);
        assertEq(h, keccak256("data"));
        assertEq(at, block.timestamp);
        assertEq(version, 1);
        (uint256 sw, uint256 nw, uint256 shareBps) = oracle.regime(0, 0);
        assertEq(sw, 0.3e18);
        assertEq(nw, 0.1e18);
        assertEq(shareBps, 7500);
    }

    function test_revert_notKeeper() public {
        vm.expectRevert(VirarSignalOracle.NotKeeper.selector);
        oracle.postTargets(0, _valid(), bytes32(0));
    }

    function test_revert_badSum() public {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.BadSum.selector, 0.99e18));
        oracle.postTargets(0, _weights(0.3e18, 0.1e18, 0.3e18, 0.1e18, 0.19e18), bytes32(0));
    }

    function test_revert_badLength() public {
        uint256[] memory w = new uint256[](3);
        w[0] = 1e18;
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.BadLength.selector, 5, 3));
        oracle.postTargets(0, w, bytes32(0));
    }

    function test_revert_slotCap() public {
        // META slot 50% + 15% = 65% > 60% cap
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.SlotCap.selector, 1, 0.65e18, 0.6e18));
        oracle.postTargets(0, _weights(0.1e18, 0.1e18, 0.5e18, 0.15e18, 0.15e18), bytes32(0));
    }

    function test_revert_ethNumeraireCap() public {
        // ETH leg 45% > 40%
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.NumeraireCap.selector, 1, 0.45e18, 0.4e18));
        oracle.postTargets(0, _weights(0.1e18, 0.45e18, 0.2e18, 0.1e18, 0.15e18), bytes32(0));
    }

    function test_revert_staleStockFeed() public {
        fNvda.set(150e8, block.timestamp - 86401);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.FeedNotLive.selector, address(nvda)));
        oracle.postTargets(0, _valid(), bytes32(0));
    }

    function test_revert_staleCryptoFeed() public {
        fEth.set(1600e8, block.timestamp - 1201);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.FeedNotLive.selector, address(weth)));
        oracle.postTargets(0, _valid(), bytes32(0));
    }

    function test_revert_outsideSession() public {
        vm.warp(SAT_1500);
        _touchFeeds(); // fresh rounds, but the 24/5 window is closed
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.FeedNotLive.selector, address(nvda)));
        oracle.postTargets(0, _valid(), bytes32(0));
    }

    function test_revert_roundWrittenOutsideSession() public {
        // round from Saturday, read on Monday 01:30 UTC (Sunday 20:30 New York, window open), younger than heartbeat
        fNvda.set(150e8, SAT_1500 + 20 hours);
        vm.warp(SAT_1500 + 34 hours + 30 minutes);
        fMeta.touch();
        fEth.touch();
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(VirarSignalOracle.FeedNotLive.selector, address(nvda)));
        oracle.postTargets(0, _valid(), bytes32(0));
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
