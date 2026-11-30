// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {VirarStrategyRegistry} from "./VirarStrategyRegistry.sol";
import {VirarPricing} from "./lib/VirarPricing.sol";

/// @notice Stores the target allocation per strategy, posted by the keeper and validated onchain.
///
/// Targets are asset weights (18 decimals, summing to 1e18) over the strategy's universe:
///   [stock_0, ..., stock_{n-1}, WETH, cbBTC, USDC]   (stocks in slot order)
/// plus, per slot, the partner it is paired with (0 = USDC, 1 = WETH, 2 = cbBTC) and the weight of that partner leg.
/// The partner legs must add up exactly to the WETH and cbBTC weights (USDC legs fit inside the USDC weight), which
/// keeps the per-slot cap checkable. Fixed-partner strategies must use the partner set in the registry; strategies
/// with `dynamicPartners` may pair any slot with any of the three.
contract VirarSignalOracle is Ownable2Step {
    struct Target {
        uint256[] weights;
        uint8[] partners;
        uint256[] partnerWeights;
        bytes32 dataHash;
        uint64 updatedAt;
        uint64 version;
    }

    VirarStrategyRegistry public immutable registry;
    address public keeper;
    mapping(uint256 => Target) internal _targets;

    event KeeperSet(address keeper);
    event TargetsPosted(uint256 indexed id, uint64 version, bytes32 dataHash, uint256[] weights, uint8[] partners);

    error NotKeeper();
    error InactiveStrategy(uint256 id);
    error BadLength(uint256 expected, uint256 got);
    error BadSum(uint256 sum);
    error SlotCap(uint256 slot, uint256 weight, uint256 cap);
    error NumeraireCap(uint8 numeraire, uint256 weight, uint256 cap);
    error PartnerNotAllowed(uint256 slot, uint8 partner);
    error PartnerLegsMismatch(uint8 numeraire, uint256 legs, uint256 assetWeight);
    error FeedNotLive(address token);
    error NoTargets(uint256 id);

    constructor(address owner_, VirarStrategyRegistry registry_, address keeper_) Ownable(owner_) {
        registry = registry_;
        keeper = keeper_;
    }

    function setKeeper(address k) external onlyOwner {
        keeper = k;
        emit KeeperSet(k);
    }

    function postTargets(
        uint256 id,
        uint256[] calldata weights,
        uint8[] calldata partners,
        uint256[] calldata partnerWeights,
        bytes32 dataHash
    ) external {
        if (msg.sender != keeper) revert NotKeeper();
        VirarStrategyRegistry.Spec memory s = registry.spec(id);
        if (!s.active) revert InactiveStrategy(id);
        VirarStrategyRegistry.Slot[] memory slots = registry.slots(id);
        uint256 n = slots.length;
        if (weights.length != n + 3) revert BadLength(n + 3, weights.length);
        if (partners.length != n) revert BadLength(n, partners.length);
        if (partnerWeights.length != n) revert BadLength(n, partnerWeights.length);

        uint256 sum;
        for (uint256 i; i < weights.length; i++) sum += weights[i];
        if (sum != 1e18) revert BadSum(sum);

        uint256 slotCap = uint256(s.maxSlotBps) * 1e14;
        uint256[3] memory legs; // by partner: USDC, WETH, cbBTC
        for (uint256 i; i < n; i++) {
            uint8 p = partners[i];
            if (p > 2) revert PartnerNotAllowed(i, p);
            if (!s.dynamicPartners && p != uint8(slots[i].numeraire)) revert PartnerNotAllowed(i, p);
            uint256 w = weights[i] + partnerWeights[i];
            if (w > slotCap) revert SlotCap(i, w, slotCap);
            legs[p] += partnerWeights[i];
        }
        if (legs[1] != weights[n]) revert PartnerLegsMismatch(1, legs[1], weights[n]);
        if (legs[2] != weights[n + 1]) revert PartnerLegsMismatch(2, legs[2], weights[n + 1]);
        if (legs[0] > weights[n + 2]) revert PartnerLegsMismatch(0, legs[0], weights[n + 2]);
        if (weights[n] > uint256(s.ethCapBps) * 1e14) revert NumeraireCap(1, weights[n], uint256(s.ethCapBps) * 1e14);
        if (weights[n + 1] > uint256(s.btcCapBps) * 1e14) revert NumeraireCap(2, weights[n + 1], uint256(s.btcCapBps) * 1e14);

        address bad = _firstDeadFeed(slots);
        if (bad != address(0)) revert FeedNotLive(bad);

        Target storage t = _targets[id];
        t.weights = weights;
        t.partners = partners;
        t.partnerWeights = partnerWeights;
        t.dataHash = dataHash;
        t.updatedAt = uint64(block.timestamp);
        t.version += 1;
        emit TargetsPosted(id, t.version, dataHash, weights, partners);
    }

    /// @notice True when every stock feed of the strategy is in session and fresh, and the WETH and cbBTC feeds are
    /// fresh (any slot may hold either).
    function feedsLive(uint256 id) public view returns (bool) {
        return _firstDeadFeed(registry.slots(id)) == address(0);
    }

    /// @notice True when every stock feed of the strategy has a round newer than `ts` (used to settle queued requests
    /// at the first in-session NAV after the request).
    function feedsUpdatedAfter(uint256 id, uint256 ts) external view returns (bool) {
        VirarStrategyRegistry.Slot[] memory slots = registry.slots(id);
        for (uint256 i; i < slots.length; i++) {
            (, uint256 updatedAt) = VirarPricing.read(registry.asset(slots[i].stock).feed);
            if (updatedAt <= ts) return false;
        }
        return true;
    }

    function _firstDeadFeed(VirarStrategyRegistry.Slot[] memory slots) internal view returns (address) {
        for (uint256 i; i < slots.length; i++) {
            VirarStrategyRegistry.Asset memory a = registry.asset(slots[i].stock);
            (, uint256 updatedAt) = VirarPricing.read(a.feed);
            if (!VirarPricing.equityLive(updatedAt, a.heartbeat, block.timestamp)) return slots[i].stock;
        }
        address[2] memory crypto = [registry.weth(), registry.cbBtc()];
        for (uint256 k; k < 2; k++) {
            VirarStrategyRegistry.Asset memory c = registry.asset(crypto[k]);
            (, uint256 cu) = VirarPricing.read(c.feed);
            if (!VirarPricing.isFresh(cu, c.heartbeat, block.timestamp)) return crypto[k];
        }
        return address(0);
    }

    function targets(uint256 id)
        external
        view
        returns (uint256[] memory weights, uint8[] memory partners, bytes32 dataHash, uint64 updatedAt, uint64 version)
    {
        Target storage t = _targets[id];
        return (t.weights, t.partners, t.dataHash, t.updatedAt, t.version);
    }

    /// @notice Current regime of one slot: the stock's weight, its partner (0 USDC, 1 WETH, 2 cbBTC), the partner
    /// leg's weight, and the stock share of the slot in bps.
    function regime(uint256 id, uint256 slot)
        external
        view
        returns (uint256 stockWeight, uint8 partner, uint256 partnerWeight, uint256 stockShareBps)
    {
        Target storage t = _targets[id];
        if (t.version == 0) revert NoTargets(id);
        stockWeight = t.weights[slot];
        partner = t.partners[slot];
        partnerWeight = t.partnerWeights[slot];
        uint256 w = stockWeight + partnerWeight;
        stockShareBps = w == 0 ? 0 : stockWeight * 10_000 / w;
    }

    function lastUpdate(uint256 id) external view returns (uint64) {
        return _targets[id].updatedAt;
    }
}
