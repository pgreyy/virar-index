// Minimal ABIs for the keeper (keeps GitHub Actions free of a Foundry build).
import { parseAbi } from "viem";

export const oracleAbi = parseAbi([
  "function postTargets(uint256 id, uint256[] weights, uint8[] partners, uint256[] partnerWeights, bytes32 dataHash)",
  "function targets(uint256 id) view returns (uint256[] weights, uint8[] partners, bytes32 dataHash, uint64 updatedAt, uint64 version)",
  "function feedsLive(uint256 id) view returns (bool)",
  "function keeper() view returns (address)",
  "function regime(uint256 id, uint256 slot) view returns (uint256 stockWeight, uint8 partner, uint256 partnerWeight, uint256 stockShareBps)",
  "error NotKeeper()",
  "error BadSum(uint256 sum)",
  "error SlotCap(uint256 slot, uint256 weight, uint256 cap)",
  "error PartnerLegsMismatch(uint8 numeraire, uint256 legs, uint256 assetWeight)",
  "error FeedNotLive(address token)",
]);

export const rebalancerAbi = parseAbi([
  "struct Swap { address router; address tokenIn; address tokenOut; uint256 amountIn; uint256 quotedOut; bytes data; }",
  "struct Params { uint16 maxSlippageBps; uint16 basisBandBps; uint128 maxChunkUsd; uint128 dustUsd; uint64 maxTargetAge; uint64 keeperTipUsdc; }",
  "function execute(uint256[] ids, Swap[] swaps) returns (uint256 tip)",
  "function preview(uint256[] ids) view returns (address[] tokens, int256[] net)",
  "function params() view returns (Params)",
  "function spenderOf(address router) view returns (address)",
  "function tradingWindow() view returns (uint8)",
  "error OutsideUsHours()",
  "error FeedsNotLive(uint256 id)",
  "error StaleTargets(uint256 id)",
  "error RouterNotAllowed(address router)",
  "error NotUsdcPair()",
  "error AssetNotInBatch(address token)",
  "error WrongDirection(address token)",
  "error ExceedsNeed(address token, uint256 amount, uint256 need)",
  "error ChunkTooLarge(uint256 usd, uint256 max)",
  "error BasisOutOfBand(uint256 quotedOut, uint256 fairOut)",
  "error MinOut(uint256 got, uint256 min)",
  "error RouterCallFailed()",
  "error Overspent(uint256 spent, uint256 amountIn)",
  "error NetNotClosed(address token, int256 residual)",
  "error NegativeBook(uint256 id)",
]);

export const vaultAbi = parseAbi([
  "function priceOf(address token) view returns (uint256)",
  "function nav(uint256 id) view returns (uint256)",
  "function deposit(uint256 id, uint256 assets, address receiver) returns (uint256 shares)",
  "function share(uint256 id) view returns (address)",
  "function tvlCap(uint256 id) view returns (uint256)",
  "function availableUsdc() view returns (uint256)",
  "function usdcBook(uint256 id) view returns (int256)",
  "function harvest(address token)",
  "struct Request { uint8 kind; address receiver; uint128 amount; uint64 time; }",
  "function queueLength(uint256 id) view returns (uint256)",
  "function queueHead(uint256 id) view returns (uint256)",
  "function request(uint256 id, uint256 index) view returns (Request)",
  "function settle(uint256 id, uint256 maxCount) returns (uint256 done)",
  "error NotInSession(uint256 id)",
  "event Harvested(address indexed token, uint256 amount)",
]);

export const adapterAbi = parseAbi([
  "function parked(address token) view returns (uint256)",
  "function liquidBps() view returns (uint16)",
  "function park(address token, uint256 amount)",
  "function unpark(address token, uint256 amount)",
]);

export const registryAbi = parseAbi([
  "struct Asset { address feed; uint32 heartbeat; uint8 decimals; bool isEquity; bool listed; }",
  "function asset(address token) view returns (Asset)",
]);

export const switcherAbi = parseAbi([
  "struct Switch { address user; uint64 fromId; uint64 toId; uint64 queueIndex; uint8 status; uint128 shares; uint128 usdc; }",
  "function switchCount() view returns (uint256)",
  "function getSwitch(uint256 switchId) view returns (Switch)",
  "function ready(uint256 switchId) view returns (bool)",
  "function process(uint256 switchId) returns (uint256 amount)",
  "error NotPending(uint256 switchId)",
  "error NotSettled(uint256 switchId)",
  "error NotInSession(uint256 id)",
]);
