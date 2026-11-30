// Cost curves from the spike: impact = cost(size) - cost($10 probe), averaged over buy and sell, floored at 0.
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Ticker } from "../src/addresses.js";

const SPIKE = resolve(new URL(".", import.meta.url).pathname, "../../_private/spike.json");
export type Asset = Ticker | "ETH" | "BTC";
type Curve = { x: number[]; y: number[] };

export function loadCurves(): { curves: Record<string, Curve>; measuredAt: string } {
  if (!existsSync(SPIKE)) throw new Error("run the spike first (npm run spike)");
  const j = JSON.parse(readFileSync(SPIKE, "utf8"));
  const curves: Record<string, Curve> = {};
  const pairOf: Record<string, string> = { ETH: "USDC/WETH", BTC: "USDC/cbBTC" };
  for (const [pair, r] of Object.entries<any>(j.aerodrome)) {
    if (!r.best) continue;
    const asset = pair.endsWith("c/USDC") ? pair.slice(0, -6) : Object.keys(pairOf).find((k) => pairOf[k] === pair);
    if (!asset) continue;
    const sizes = [1000, 10000, 30000];
    const y = sizes.map((s) => {
      const v = (["sell", "buy"] as const).map((d) => r.best[d][s].cost - r.best[d][10].cost).filter((n) => isFinite(n));
      return Math.max(0, v.reduce((a, b) => a + b, 0) / v.length);
    });
    curves[asset] = { x: [0, 10, ...sizes], y: [0, 0, ...y] };
  }
  return { curves, measuredAt: j.at };
}

/** Price impact (fraction) for a trade of usd dollars; flat beyond the largest measured size. */
export function impact(c: Curve | undefined, usd: number): number {
  if (!c) throw new Error("missing cost curve");
  if (usd >= c.x.at(-1)!) return c.y.at(-1)!;
  for (let i = 1; i < c.x.length; i++) {
    if (usd <= c.x[i]) {
      const f = (usd - c.x[i - 1]) / (c.x[i] - c.x[i - 1]);
      return c.y[i - 1] + f * (c.y[i] - c.y[i - 1]);
    }
  }
  return c.y.at(-1)!;
}
