import type { Address } from "viem";

// Base mainnet (chain id 8453). Sources noted per block; the spike re-checks them onchain.

export const TOKENS = {
  USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  WETH: "0x4200000000000000000000000000000000000006",
  cbBTC: "0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf",
} as const satisfies Record<string, Address>;

export type Ticker = "NVDA" | "META" | "GOOGL" | "AMZN" | "TSLA" | "MSTR" | "MSFT" | "AAPL";
export const TICKERS: Ticker[] = ["NVDA", "META", "GOOGL", "AMZN", "TSLA", "MSTR", "MSFT", "AAPL"];

// Coinbase tokenized stocks (api.coinbase.com/v1/tokenized-stocks)
export const STOCK_TOKENS: Record<Ticker, Address> = {
  NVDA: "0xb20000000000000000000078ee7ce2fE4908108C",
  META: "0xb2000000000000000000008bC8786B856E61707C",
  GOOGL: "0xb2000000000000000000002D0BA3164cc74f58B7",
  AMZN: "0xb200000000000000000000d9192b6B456483C2E8",
  TSLA: "0xb2000000000000000000001e800a7f5189430cD0",
  MSTR: "0xb2000000000000000000004884b426556b92883d",
  MSFT: "0xB200000000000000000000Ab99cFa739E253872B",
  AAPL: "0xb200000000000000000000C2e324d24d7eEcd1fb",
};

// Chainlink "Coinbase <TICKER>" tokenized-equity feeds, market hours us_equities_24/5
// (reference-data-directory feeds-ethereum-mainnet-base-1.json, the source behind docs.chain.link)
export const EQUITY_FEEDS: Record<Ticker, Address> = {
  NVDA: "0x04689a41629776563E6822F76f2e57D148d28513",
  META: "0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D",
  GOOGL: "0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2",
  AMZN: "0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295",
  TSLA: "0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4",
  MSTR: "0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a",
  MSFT: "0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c",
  AAPL: "0x787f13dEa48Db0897CbCDD985de77809D837F988",
};
export const EQUITY_HEARTBEAT_S = 86400;

// Standard (non-SVR) crypto feeds. The directory lists them as the secondary proxy (ens eth-usd / btc-usd)
// next to the SVR proxies. Heartbeat 1200 s.
export const CRYPTO_FEEDS = {
  ETH: "0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70",
  BTC: "0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F",
} as const satisfies Record<string, Address>;
export const CRYPTO_HEARTBEAT_S = 1200;

// Aerodrome Slipstream deployments (github.com/aerodrome-finance/slipstream README)
export const SLIPSTREAM = [
  { name: "initial", factory: "0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A", router: "0xBE6D8f0d05cC4be24d5167a3eF062215bE6D18a5", quoter: "0x254cF9E1E6e233aa1AC962CB9B05b2cfeAaE15b0" },
  { name: "gauge-caps", factory: "0xaDe65c38CD4849aDBA595a4323a8C7DdfE89716a", router: "0xcbBb8035cAc7D4B3Ca7aBb74cF7BdF900215Ce0D", quoter: "0x3d4C22254F86f64B7eC90ab8F7aeC1FBFD271c6C" },
  { name: "gauges-v3", factory: "0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef", router: "0x698Cb2b6dd822994581fEa6eA4Fc755d1363A92F", quoter: "0x514c8B5f54112481E28028F1166Bd78501089259" },
] as const satisfies { name: string; factory: Address; router: Address; quoter: Address }[];
// A fourth Aerodrome CL factory, not in the slipstream README, holds most stock depth (DexScreener dexId "aero"),
// e.g. NVDAc/USDC pool 0xF668e21993f0ACd7ab00BB1cFbAeD0df28A3C8EC. Router and quoter not identified; the engine
// reaches these pools through aggregators (engine/exec).
export const AERO_CL_FACTORY_2: Address = "0x9CB220581b91b0C83223012FE69688b92aD07a76";
// union of tickSpacings() across the three factories (read onchain 30 Nov 2026)
export const TICK_SPACINGS = [1, 10, 50, 80, 100, 150, 200, 500, 2000];

// Aave V3 Base (bgd-labs/aave-address-book AaveV3Base.sol)
export const AAVE = {
  pool: "0xA238Dd80C259a72e81d7e4664a9801593F98d1c5",
  aTokens: {
    USDC: "0x4e65fE4DbA92790696d040ac24Aa414708F5c0AB",
    WETH: "0xD4a0e0b9149BCee3C920d2E00b5dE09138fd8bb7",
    cbBTC: "0xBdb9300b7CDE636d9cD4AFF00f6F009fFBBc8EE6",
  },
} as const;

// Morpho: Gauntlet USDC Prime, largest Base USDC vault by TVL (blue-api.morpho.org, 30 Nov 2026)
export const MORPHO_USDC_VAULT: Address = "0xeE8F4eC5672F09119b96Ab6fB59C27E1b7e44b61";

// Builder Codes registry (docs.base.org builder-codes)
export const BUILDER_CODE_REGISTRY: Address = "0x000000BC7E6457e610fe52Dcc0ca5b3ce59C8E80";
