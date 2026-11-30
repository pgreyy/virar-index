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

// Blueprint section 3 parameters
export const PARAMS = {
  horizons: [21, 63, 252],
  shareByScore: { 3: 1, 1: 0.67, [-1]: 0.33, [-3]: 0 } as Record<number, number>,
  hysteresisChecks: 2,
  cooldownDays: 2,
  costGate: 0.004, // skip a flip if expected cost > 0.4% of the slot change
  ewmaCom: 60,
  annualization: 261,
  slotMin: 0.05,
  slotMax: 0.3,
  numeraireCap: { ETH: 0.4, BTC: 0.3 } as Record<string, number>,
  volTarget: 0.2,
  reweightEveryDays: 5,
  driftPoints: 0.05,
  feePerLeg: 0.0005,
  usdcApy: 0.04,
  cryptoApy: 0, // Aave WETH/cbBTC yield not counted (spike: ~1.3% WETH, ~0% cbBTC)
  varianceFloor: 0.01 ** 2, // annualized; keeps an all-USDC slot solvable
};

export interface CostScenario { id: string; label: string; aumUsd: number; useImpact: boolean }
export const SCENARIOS: CostScenario[] = [
  { id: "fee-only", label: "Fee only (0.05% per leg, no impact)", aumUsd: 0, useImpact: false },
  { id: "measured-10k", label: "Measured impact + 0.05% fee, AUM $10k", aumUsd: 10_000, useImpact: true },
  { id: "measured-100k", label: "Measured impact + 0.05% fee, AUM $100k", aumUsd: 100_000, useImpact: true },
];
