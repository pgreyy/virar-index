// Execution cost curve from the newest `npm run liquidity` run (aggregator quotes vs Chainlink).
// Per-leg cost at a size = average of the sell and buy cost, so the DEX vs NAV basis (which flips sign between
// directions) cancels and spread plus impact remain. Floor 1 bp. Linear in size between measured points,
// extrapolated linearly past the largest size. A US-hours run is preferred when one exists.
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Ticker } from "../src/addresses.js";

const DIR = resolve(new URL(".", import.meta.url).pathname, "../../_private/liquidity");
export type Asset = Ticker | "ETH" | "BTC";
export interface Curve { x: number[]; y: number[] }

export function loadCurves(): { curves: Record<string, Curve>; at: string; usMarketOpen: boolean } {
  const runs = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort()
    .map((f) => JSON.parse(readFileSync(resolve(DIR, f), "utf8")));
  if (!runs.length) throw new Error("no liquidity run found; run `npm run liquidity` first");
  const us = runs.filter((r) => r.usMarketOpen);
  const run = (us.length ? us : runs).at(-1);
  const curves: Record<string, Curve> = {};
  for (const [asset, q] of Object.entries<any>(run.quotes)) {
    const x: number[] = [], y: number[] = [];
    for (let i = 0; i < q.sell.length; i++) {
      const s = q.sell[i].costBps, b = q.buy[i].costBps;
      if (s == null || b == null) continue;
      x.push(q.sell[i].size);
      y.push(Math.max(1, (s + b) / 2) / 1e4);
    }
    if (!x.length) throw new Error(`no usable quotes for ${asset}`);
    curves[asset] = { x, y };
  }
  return { curves, at: run.at, usMarketOpen: run.usMarketOpen };
}

/** Cost fraction for a trade of `usd` dollars. */
export function costAt(c: Curve, usd: number): number {
  const { x, y } = c;
  if (usd <= x[0]) return y[0];
  for (let i = 1; i < x.length; i++) if (usd <= x[i]) return y[i - 1] + ((usd - x[i - 1]) / (x[i] - x[i - 1])) * (y[i] - y[i - 1]);
  const n = x.length - 1;
  const slope = n > 0 ? Math.max(0, (y[n] - y[n - 1]) / (x[n] - x[n - 1])) : 0;
  return y[n] + slope * (usd - x[n]);
}
