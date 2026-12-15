// Deployed addresses and the minimal ABIs the app reads and writes.
import { parseAbi, type Address } from "viem";
import { deployment } from "@/lib/deployment";
export { VAULT_VERSION, deploymentV1 } from "@/lib/deployment";
import { STOCK_TOKENS } from "../../../engine/src/addresses.js";

export const C = deployment.contracts as Record<
  "VirarStrategyRegistry" | "VirarSignalOracle" | "VirarFeeModule" | "VirarVault" | "VirarRebalancer" | "VirarYieldAdapter" | "VirarSwitcher",
  Address
>;
export const START_BLOCK = BigInt(deployment.startBlock);
export const USDC: Address = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const WETH: Address = "0x4200000000000000000000000000000000000006";
export const CBBTC: Address = "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf";
export const AAVE_POOL: Address = "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5";
export const EXPLORER = "https://base.blockscout.com";

export const vaultAbi = parseAbi([
  "function nav(uint256 id) view returns (uint256)",
  "function priceOf(address token) view returns (uint256)",
  "function navPerShare(uint256 id) view returns (uint256)",
  "function share(uint256 id) view returns (address)",
  "function tvlCap(uint256 id) view returns (uint256)",
  "function globalCap() view returns (uint256)",
  "function totalNav() view returns (uint256)",
  "function availableUsdc() view returns (uint256)",
  "function paused() view returns (bool)",
  "function usdcBook(uint256 id) view returns (int256)",
  "function exitFeeBps() view returns (uint16)",
  "function offHoursFeeBps() view returns (uint16)",
  "function instantWindow() view returns (uint8)",
  "function instantStatus(uint256 id) view returns (bool open, uint256 offHoursBps)",
  "function previewRedeem(uint256 id, uint256 shares) view returns (uint256)",
  "function claimable(address) view returns (uint256)",
  "function queueHead(uint256 id) view returns (uint256)",
  "function queueLength(uint256 id) view returns (uint256)",
  "struct Request { uint8 kind; address receiver; uint128 amount; uint64 time; }",
  "function request(uint256 id, uint256 index) view returns (Request)",
  "function deposit(uint256 id, uint256 assets, address receiver) returns (uint256 shares)",
  "function requestDeposit(uint256 id, uint256 assets, address receiver) returns (uint256 index)",
  "function redeem(uint256 id, uint256 shares, address receiver) returns (uint256 assets)",
  "function requestRedeem(uint256 id, uint256 shares, address receiver) returns (uint256 index)",
  "function claim() returns (uint256 amount)",
  "function settle(uint256 id, uint256 maxCount) returns (uint256 done)",
  "function assetsOf(uint256 id) view returns (address[])",
  // v2 only
  "function switchIndex(uint256 fromId, uint256 toId, uint256 shares, uint256 minSharesOut) returns (uint256 sharesOut)",
  "function switchFeeBps() view returns (uint16)",
  "function cancelRequest(uint256 id, uint256 index) returns (uint256 amount)",
  "function requestOwner(uint256 id, uint256 index) view returns (address owner, bool cancelled)",
  "error NotAuthorized()",
  "error SameIndex()",
  "error Slippage(uint256 out, uint256 min)",
  "error NotPending(uint256 id, uint256 index)",
  "function holdings(uint256 id, address token) view returns (uint256)",
  "error NotOpen(uint256 id)",
  "error NotInSession(uint256 id)",
  "error CapExceeded(uint256 navAfter, uint256 cap)",
  "error InsufficientLiquidity(uint256 need, uint256 available)",
  "error ZeroAmount()",
  "error NavIsZero(uint256 id)",
  "error OutsideInstantWindow()",
  "error EnforcedPause()",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
]);

/** Vault events a wallet's history is built from. */
export const vaultEventsAbi = parseAbi([
  "event Deposit(uint256 indexed id, address indexed sender, address indexed receiver, uint256 assets, uint256 shares)",
  "event Redeem(uint256 indexed id, address indexed owner, address indexed receiver, uint256 assets, uint256 shares)",
  "event DepositRequested(uint256 indexed id, uint256 index, address indexed receiver, uint256 assets)",
  "event RedeemRequested(uint256 indexed id, uint256 index, address indexed receiver, uint256 shares)",
  "event RequestRefunded(uint256 indexed id, uint256 index, address indexed receiver, uint256 assets)",
  "event Claimed(address indexed receiver, uint256 assets)",
  "event Harvested(address indexed token, uint256 amount)",
]);

/** VirarSwitcher: moves a position between indexes (instant, or free through the vault queue). */
export const switcherAbi = parseAbi([
  "struct Switch { address user; uint64 fromId; uint64 toId; uint64 queueIndex; uint8 status; uint128 shares; uint128 usdc; }",
  "function switchInstant(uint256 fromId, uint256 toId, uint256 shares, uint256 minUsdcOut) returns (uint256 usdcOut, uint256 newShares)",
  "function switchQueued(uint256 fromId, uint256 toId, uint256 shares) returns (uint256 switchId)",
  "function process(uint256 switchId) returns (uint256 amount)",
  "function switchesOf(address user) view returns (uint256[])",
  "function getSwitch(uint256 switchId) view returns (Switch)",
  "function ready(uint256 switchId) view returns (bool)",
  "function paused() view returns (bool)",
  "error SameIndex()",
  "error NotInstant(uint256 id)",
  "error Slippage(uint256 out, uint256 min)",
  "error NotPending(uint256 switchId)",
  "error NotSettled(uint256 switchId)",
  "error EnforcedPause()",
  "error NotOpen(uint256 id)",
  "error ZeroAmount()",
  "error NotInSession(uint256 id)",
  "error OutsideInstantWindow()",
  "error InsufficientLiquidity(uint256 need, uint256 available)",
  "error CapExceeded(uint256 navAfter, uint256 cap)",
  "error ERC20InsufficientAllowance(address spender, uint256 allowance, uint256 needed)",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
]);

/** Slippage allowed on an instant switch between the quote and inclusion (NAV can move a little in between). */
export const SWITCH_SLIPPAGE_BPS = 50n;

export const oracleAbi = parseAbi([
  "function feedsLive(uint256 id) view returns (bool)",
  "function lastUpdate(uint256 id) view returns (uint64)",
  "function regime(uint256 id, uint256 slot) view returns (uint256 stockWeight, uint8 partner, uint256 partnerWeight, uint256 stockShareBps)",
  "function feedsUpdatedAfter(uint256 id, uint256 ts) view returns (bool)",
]);

export const registryAbi = parseAbi([
  "struct Spec { string name; uint16 maxSlotBps; uint16 ethCapBps; uint16 btcCapBps; uint16 volTargetBps; uint16 feeBps; bool active; bool dynamicPartners; }",
  "function spec(uint256 id) view returns (Spec)",
]);

export const adapterAbi = parseAbi([
  "function parked(address token) view returns (uint256)",
  "function liquidBps() view returns (uint16)",
]);

export const rebalancerAbi = parseAbi([
  "event SwapExecuted(address indexed router, address tokenIn, address tokenOut, uint256 spent, uint256 received, uint256 fairOut)",
  "event Executed(address indexed caller, uint256 strategies, uint256 swaps, int256 executionPnlUsdc, uint256 tip)",
]);

export const aaveAbi = parseAbi([
  "struct ReserveData { uint256 configuration; uint128 liquidityIndex; uint128 currentLiquidityRate; uint128 variableBorrowIndex; uint128 currentVariableBorrowRate; uint128 currentStableBorrowRate; uint40 lastUpdateTimestamp; uint16 id; address aTokenAddress; address stableDebtTokenAddress; address variableDebtTokenAddress; address interestRateStrategyAddress; uint128 accruedToTreasury; uint128 unbacked; uint128 isolationModeTotalDebt; }",
  "function getReserveData(address asset) view returns (ReserveData)",
]);

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function totalSupply() view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

/** Display names of the six indexes, by deployment key. */
export const INDEX_NAMES: Record<string, string> = {
  flagship: "Virar Flagship",
  "ai-eth": "AI vs ETH",
  saylor: "Saylor Trade",
  defensive: "Defensive",
  "ai-eth-octane": "AI vs ETH",
  "saylor-octane": "Saylor Trade",
};

export const TOKEN_SYMBOL: Record<string, string> = Object.fromEntries([
  [USDC.toLowerCase(), "USDC"], [WETH.toLowerCase(), "WETH"], [CBBTC.toLowerCase(), "cbBTC"],
  ...Object.entries(STOCK_TOKENS).map(([t, a]) => [a.toLowerCase(), t]),
]);
