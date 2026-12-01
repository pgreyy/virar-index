// Fetch daily history into _private/data/ (cached; delete a file to refetch).
// Stocks: Tiingo adjusted closes. Crypto: Coinbase Exchange daily candles (UTC days).
import "../src/env.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { TICKERS } from "../src/addresses.js";

export const DATA_DIR = resolve(new URL(".", import.meta.url).pathname, "../../_private/data");
const START = "2018-01-01";

export type Series = { date: string; close: number }[];

/** fetch with retries (network errors, 429 and 5xx), backing off 1s, 2s, 4s, 8s. */
async function fetchRetry(url: string, init?: RequestInit, tries = 5): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await globalThis.fetch(url, init);
      if (r.status !== 429 && r.status < 500) return r;
      last = new Error(`HTTP ${r.status}`);
    } catch (e) { last = e; }
    await new Promise((res) => setTimeout(res, 1000 * 2 ** i));
  }
  throw new Error(`${new URL(url).host}: ${(last as Error)?.message ?? last}`);
}

/** Daily adjusted closes from `startDate` (default: the start of the history). One Tiingo request. */
export async function tiingo(ticker: string, startDate = START): Promise<Series> {
  const key = process.env.TIINGO_API_KEY;
  if (!key) throw new Error("TIINGO_API_KEY missing in .env");
  const url = `https://api.tiingo.com/tiingo/daily/${ticker}/prices?startDate=${startDate}&resampleFreq=daily`;
  const r = await fetchRetry(url, { headers: { Authorization: `Token ${key}`, "Content-Type": "application/json" } });
  if (!r.ok) throw new Error(`Tiingo ${ticker}: HTTP ${r.status}`);
  const j = (await r.json()) as { date: string; adjClose: number }[];
  return j.map((x) => ({ date: x.date.slice(0, 10), close: x.adjClose }));
}

export async function coinbaseCandles(product: string, startDate = START): Promise<Series> {
  const out = new Map<string, number>();
  const dayMs = 86_400_000;
  let start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.now();
  while (start < end) {
    const stop = Math.min(start + 299 * dayMs, end);
    const url = `https://api.exchange.coinbase.com/products/${product}/candles?granularity=86400&start=${new Date(start).toISOString()}&end=${new Date(stop).toISOString()}`;
    const r = await fetchRetry(url, { headers: { "User-Agent": "virar-backtest" } });
    if (!r.ok) throw new Error(`Coinbase ${product}: HTTP ${r.status}`);
    const rows = (await r.json()) as number[][]; // [time, low, high, open, close, volume]
    for (const [t, , , , close] of rows) out.set(new Date(t * 1000).toISOString().slice(0, 10), close);
    start = stop + dayMs;
    await new Promise((res) => setTimeout(res, 350)); // public rate limit
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, close]) => ({ date, close }));
}

export function load(name: string): Series {
  return JSON.parse(readFileSync(resolve(DATA_DIR, `${name}.json`), "utf8"));
}

async function main() {
  mkdirSync(DATA_DIR, { recursive: true });
  const jobs: [string, () => Promise<Series>][] = [
    ...TICKERS.map((t) => [t, () => tiingo(t)] as [string, () => Promise<Series>]),
    ["ETH", () => coinbaseCandles("ETH-USD")],
    ["BTC", () => coinbaseCandles("BTC-USD")],
  ];
  for (const [name, fn] of jobs) {
    const file = resolve(DATA_DIR, `${name}.json`);
    if (existsSync(file)) { console.log(`${name}: cached`); continue; }
    const s = await fn();
    writeFileSync(file, JSON.stringify(s));
    console.log(`${name}: ${s.length} rows, ${s[0]?.date} to ${s.at(-1)?.date}`);
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split("/").pop()!)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
