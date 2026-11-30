import type { Ticker } from "../src/addresses.js";

export type Numeraire = "ETH" | "BTC" | "USD";
export interface Slot { stock: Ticker; num: Numeraire }
export interface StrategySpec { id: string; name: string; slots: Slot[] }

const s = (stock: Ticker, num: Numeraire): Slot => ({ stock, num });

export const STRATEGIES: StrategySpec[] = [
  {
    id: "flagship", name: "Flagship: Stocks vs Crypto",
    slots: [s("NVDA", "ETH"), s("META", "ETH"), s("GOOGL", "ETH"), s("AMZN", "ETH"), s("TSLA", "ETH"), s("MSTR", "BTC"), s("MSFT", "USD"), s("AAPL", "USD")],
  },
  { id: "preset-a", name: "Preset A: AI vs ETH", slots: [s("NVDA", "ETH"), s("MSFT", "ETH"), s("GOOGL", "ETH"), s("META", "ETH")] },
  { id: "preset-b", name: "Preset B: MSTR vs cbBTC", slots: [s("MSTR", "BTC")] },
  // "Mega-caps" taken as the six largest of the eight names; TSLA and MSTR left out
  { id: "preset-c", name: "Preset C: Defensive", slots: [s("AAPL", "USD"), s("MSFT", "USD"), s("GOOGL", "USD"), s("AMZN", "USD"), s("META", "USD"), s("NVDA", "USD")] },
];

// Blueprint section 3 parameters (the batch 1 baseline)
export const BASE = {
  horizons: [21, 63, 252],
  shareByScore: { 3: 1, 1: 0.67, [-1]: 0.33, [-3]: 0 } as Record<number, number>,
  hysteresisChecks: 2,
  cooldownDays: 2,
  costGate: 0.004, // skip a slot change if expected cost > 0.4% of the change
  ewmaCom: 60,
  annualization: 261,
  slotMin: 0.05,
  slotMax: 0.3,
  numeraireCap: { ETH: 0.4, BTC: 0.3 } as Record<string, number>,
  volTarget: 0.2,
  reweightEveryDays: 5,
  driftPoints: 0.05,
  usdcApy: 0.04,
  cryptoApy: 0, // Aave WETH/cbBTC yield not counted (spike: ~1.3% WETH, ~0% cbBTC)
  varianceFloor: 0.01 ** 2, // annualized; keeps an all-USDC slot solvable
  dynamicPartners: false, // dual momentum partner choice (Flagship only, set per run)
  partnerHoldDays: 10,
};
export type Params = typeof BASE;

// Pre-registered in batch 2. No other variants are run.
export const VARIANTS: { id: string; label: string; params: Params }[] = [
  { id: "V1", label: "V1: votes 63/126/252, 5-day confirm, 5-day cooldown, monthly re-weight, 10-pt drift, 20% vol",
    params: { ...BASE, horizons: [63, 126, 252], hysteresisChecks: 5, cooldownDays: 5, reweightEveryDays: 21, driftPoints: 0.1 } },
  { id: "V2", label: "V2: V1 with votes 21/63/252 and 10-day confirm",
    params: { ...BASE, horizons: [21, 63, 252], hysteresisChecks: 10, cooldownDays: 5, reweightEveryDays: 21, driftPoints: 0.1 } },
  { id: "V3", label: "V3: V1 with a 40% vol target (high octane)",
    params: { ...BASE, horizons: [63, 126, 252], hysteresisChecks: 5, cooldownDays: 5, reweightEveryDays: 21, driftPoints: 0.1, volTarget: 0.4 } },
];

export const FUND_SIZES = [10_000, 50_000, 100_000];
export const PERIODS = [
  { id: "is", label: "In-sample 2019-01 to 2022-12", from: "2019-01-01", to: "2022-12-31" },
  { id: "oos", label: "Out-of-sample 2023-01 to 2026-11", from: "2023-01-01", to: "2026-12-31" },
];
