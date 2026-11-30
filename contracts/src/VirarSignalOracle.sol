// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {VirarStrategyRegistry} from "./VirarStrategyRegistry.sol";
import {VirarPricing} from "./lib/VirarPricing.sol";

/// @notice Stores the target allocation per strategy, posted by the keeper and validated onchain.
/// Weights layout for a strategy with n slots: [stock_0, numeraire_0, ..., stock_{n-1}, numeraire_{n-1}, usdcBuffer],
/// 18 decimals, summing to 1e18.
contract VirarSignalOracle is Ownable2Step {
    struct Target {
        uint256[] weights;
        bytes32 dataHash;
        uint64 updatedAt;
        uint64 version;
    }

    VirarStrategyRegistry public immutable registry;
    address public keeper;
    mapping(uint256 => Target) internal _targets;

    event KeeperSet(address keeper);
    event TargetsPosted(uint256 indexed id, uint64 version, bytes32 dataHash, uint256[] weights);

    error NotKeeper();
    error InactiveStrategy(uint256 id);
    error BadLength(uint256 expected, uint256 got);
    error BadSum(uint256 sum);
    error SlotCap(uint256 slot, uint256 weight, uint256 cap);
    error NumeraireCap(uint8 numeraire, uint256 weight, uint256 cap);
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

    function postTargets(uint256 id, uint256[] calldata weights, bytes32 dataHash) external {
        if (msg.sender != keeper) revert NotKeeper();
        VirarStrategyRegistry.Spec memory s = registry.spec(id);
        if (!s.active) revert InactiveStrategy(id);
        VirarStrategyRegistry.Slot[] memory slots = registry.slots(id);
        uint256 n = slots.length;
        if (weights.length != 2 * n + 1) revert BadLength(2 * n + 1, weights.length);

        uint256 sum;
        for (uint256 i; i < weights.length; i++) sum += weights[i];
        if (sum != 1e18) revert BadSum(sum);

        uint256 slotCap = uint256(s.maxSlotBps) * 1e14;
        uint256 eth;
        uint256 btc;
        for (uint256 i; i < n; i++) {
            uint256 w = weights[2 * i] + weights[2 * i + 1];
            if (w > slotCap) revert SlotCap(i, w, slotCap);
            if (slots[i].numeraire == VirarStrategyRegistry.Numeraire.ETH) eth += weights[2 * i + 1];
            if (slots[i].numeraire == VirarStrategyRegistry.Numeraire.BTC) btc += weights[2 * i + 1];
        }
        if (eth > uint256(s.ethCapBps) * 1e14) revert NumeraireCap(1, eth, uint256(s.ethCapBps) * 1e14);
        if (btc > uint256(s.btcCapBps) * 1e14) revert NumeraireCap(2, btc, uint256(s.btcCapBps) * 1e14);

        address bad = _firstDeadFeed(slots);
        if (bad != address(0)) revert FeedNotLive(bad);

        Target storage t = _targets[id];
        t.weights = weights;
        t.dataHash = dataHash;
        t.updatedAt = uint64(block.timestamp);
        t.version += 1;
        emit TargetsPosted(id, t.version, dataHash, weights);
    }

    /// @notice True when every stock feed of the strategy is in session and fresh, and its crypto feeds are fresh.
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
            if (slots[i].numeraire != VirarStrategyRegistry.Numeraire.USD) {
                address tok = registry.numeraireToken(slots[i].numeraire);
                VirarStrategyRegistry.Asset memory c = registry.asset(tok);
                (, uint256 cu) = VirarPricing.read(c.feed);
                if (!VirarPricing.isFresh(cu, c.heartbeat, block.timestamp)) return tok;
            }
        }
        return address(0);
    }

    function targets(uint256 id) external view returns (uint256[] memory weights, bytes32 dataHash, uint64 updatedAt, uint64 version) {
        Target storage t = _targets[id];
        return (t.weights, t.dataHash, t.updatedAt, t.version);
    }

    /// @notice Current regime of one slot: weights of its two legs and the stock share of the slot in bps.
    function regime(uint256 id, uint256 slot) external view returns (uint256 stockWeight, uint256 numeraireWeight, uint256 stockShareBps) {
        Target storage t = _targets[id];
        if (t.version == 0) revert NoTargets(id);
        stockWeight = t.weights[2 * slot];
        numeraireWeight = t.weights[2 * slot + 1];
        uint256 w = stockWeight + numeraireWeight;
        stockShareBps = w == 0 ? 0 : stockWeight * 10_000 / w;
    }

    function lastUpdate(uint256 id) external view returns (uint64) {
        return _targets[id].updatedAt;
    }
}
