// Live market history for the signal engine: Tiingo adjusted closes for the stocks, Coinbase Exchange daily candles for
// ETH and BTC (carried forward to the stock dates). Shared by the daily signal job and the web app's /api/state.
import { keccak256, toHex } from "viem";
import { TICKERS } from "./addresses.js";
import type { Asset } from "../backtest/costs.js";
import { coinbaseCandles, tiingo, type Series } from "../backtest/fetch.js";
import type { Market } from "../backtest/sim.js";

export async function liveMarket(): Promise<{ m: Market; digest: string }> {
  const raw: Record<string, Series> = {};
  for (const t of TICKERS) raw[t] = await tiingo(t);
  raw.ETH = await coinbaseCandles("ETH-USD"); // today's candle is in progress; its close is the latest price
  raw.BTC = await coinbaseCandles("BTC-USD");
  const dates = raw.NVDA.map((r) => r.date);
  for (const t of TICKERS) if (raw[t].at(-1)!.date !== dates.at(-1)) throw new Error(`${t} last date ${raw[t].at(-1)!.date} != NVDA ${dates.at(-1)}`);
  const px = {} as Record<Asset, number[]>;
  for (const t of TICKERS) { const mp = new Map(raw[t].map((r) => [r.date, r.close])); px[t] = dates.map((d) => mp.get(d)!); }
  for (const c of ["ETH", "BTC"] as const) {
    const mp = new Map(raw[c].map((r) => [r.date, r.close]));
    let last = NaN;
    px[c] = dates.map((d) => { const v = mp.get(d); if (v != null) last = v; return last; });
  }
  const digest = keccak256(toHex(JSON.stringify({ dates, px })));
  return { m: { dates, px }, digest };
}
