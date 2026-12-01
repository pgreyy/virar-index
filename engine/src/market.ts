// Live market history for the signal engine: Tiingo adjusted closes for the stocks, Coinbase Exchange daily candles for
// ETH and BTC (carried forward to the stock dates). Shared by the daily signal job and the web app's /api/state.
//
// Tiingo's free tier counts requests (50 an hour), so the full history is cached (a file for the keeper, Vercel Blob
// for the web app) and each refresh asks only for the last week: still one request per ticker, but small, and callers
// can skip the stock refresh entirely while their cache already holds the latest close. Adjusted closes are revised
// backwards on dividends and splits; when the overlapping days of a fresh fetch disagree with the cache, that ticker's
// full history is fetched again, so the merged series always matches a full download.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { keccak256, toHex } from "viem";
import { TICKERS } from "./addresses.js";
import type { Asset } from "../backtest/costs.js";
import { coinbaseCandles, tiingo, type Series } from "../backtest/fetch.js";
import type { Market } from "../backtest/sim.js";

export type RawHistory = Record<string, Series>; // the 8 tickers, ETH, BTC
export type MarketCache = { load: () => Promise<RawHistory | null>; save: (raw: RawHistory) => Promise<void> };
export type MarketOptions = {
  cache?: MarketCache;
  /** false: use the cached stock closes without calling Tiingo (the caller knows no new close exists yet). */
  refreshStocks?: boolean;
};

const OVERLAP_DAYS = 7;

/** A cache in a local JSON file (used by the keeper, kept between GitHub Actions runs by actions/cache). */
export function fileCache(path: string): MarketCache {
  return {
    load: async () => (existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as RawHistory) : null),
    save: async (raw) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(raw)); },
  };
}

const sameClose = (a: number, b: number) => Math.abs(a / b - 1) < 1e-9;

/** Cached series plus the tail since `start`, or null when the overlap disagrees (adjusted history was revised). */
export function merge(cached: Series, fresh: Series, start: string): Series | null {
  const old = new Map(cached.map((r) => [r.date, r.close]));
  for (const r of fresh) {
    const c = old.get(r.date);
    if (c != null && r.date < fresh.at(-1)!.date && !sameClose(c, r.close)) return null;
  }
  return [...cached.filter((r) => r.date < start), ...fresh];
}

async function stock(t: string, cached?: Series): Promise<Series> {
  if (!cached || cached.length < 300) return tiingo(t);
  const start = cached.at(-OVERLAP_DAYS)!.date;
  const merged = merge(cached, await tiingo(t, start), start);
  return merged ?? tiingo(t); // revised adjusted history: download it in full once
}

async function crypto(product: string, cached?: Series): Promise<Series> {
  if (!cached || cached.length < 300) return coinbaseCandles(product);
  const start = cached.at(-3)!.date; // the last candles may have been in progress when cached
  return [...cached.filter((r) => r.date < start), ...(await coinbaseCandles(product, start))];
}

export async function liveMarket(opts: MarketOptions = {}): Promise<{ m: Market; digest: string; raw: RawHistory }> {
  const cached = (await opts.cache?.load().catch(() => null)) ?? null;
  const useCachedStocks = opts.refreshStocks === false && !!cached && TICKERS.every((t) => (cached[t]?.length ?? 0) > 300);
  const raw: RawHistory = {};
  for (const t of TICKERS) raw[t] = useCachedStocks ? cached![t] : await stock(t, cached?.[t]);
  raw.ETH = await crypto("ETH-USD", cached?.ETH); // today's candle is in progress; its close is the latest price
  raw.BTC = await crypto("BTC-USD", cached?.BTC);
  if (opts.cache) await opts.cache.save(raw).catch(() => {});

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
  return { m: { dates, px }, digest, raw };
}
