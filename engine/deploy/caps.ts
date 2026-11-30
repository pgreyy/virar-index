// Per-strategy TVL cap from the newest US-hours liquidity run: the largest fund size (max $100k, $5k steps) at which
// every trade of a full flip quotes at or under 30 bps vs Chainlink. A full flip moves one whole slot (at its cap
// weight) between the stock and its partner, so each trade is maxSlot x fund in size: the stock sold or bought, and
// the partner (WETH or cbBTC; USDC is free) bought or sold.
//   strict:  both directions of every leg <= 30 bps (the rule as written)
//   neutral: average of the two directions <= 30 bps (cancels the DEX vs Chainlink basis, which flips sign by direction)
//   npx tsx deploy/caps.ts [--write strict|neutral]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "../..");
const DIR = resolve(ROOT, "_private/liquidity");
const LIMIT_BPS = 30;
const write = process.argv.includes("--write") ? process.argv[process.argv.indexOf("--write") + 1] : null;

const runs = readdirSync(DIR).filter((f) => f.endsWith(".json")).sort().map((f) => JSON.parse(readFileSync(resolve(DIR, f), "utf8")));
const run = runs.filter((r) => r.usMarketOpen).at(-1);
if (!run) throw new Error("no US-hours liquidity run");
const cfgPath = resolve(ROOT, "deployments/config.base.json");
const cfg = JSON.parse(readFileSync(cfgPath, "utf8"));

/** cost in bps for one direction at a USD size (linear between measured sizes, linear extrapolation past 30k) */
function bps(asset: string, dir: "sell" | "buy", usd: number): number {
  const rows = run.quotes[asset][dir].filter((r: any) => r.costBps != null);
  const x = rows.map((r: any) => r.size), y = rows.map((r: any) => r.costBps);
  if (usd <= x[0]) return y[0];
  for (let i = 1; i < x.length; i++) if (usd <= x[i]) return y[i - 1] + ((usd - x[i - 1]) / (x[i] - x[i - 1])) * (y[i] - y[i - 1]);
  const n = x.length - 1;
  return y[n] + Math.max(0, (y[n] - y[n - 1]) / (x[n] - x[n - 1])) * (usd - x[n]);
}

const result: any[] = [];
for (const s of cfg.strategies) {
  const stocks = [...new Set(s.slots.map((x: any) => x.stock))] as string[];
  const partners = s.dynamicPartners ? ["ETH", "BTC"] : [...new Set(s.slots.map((x: any) => x.numeraire).filter((p: string) => p !== "USD"))] as string[];
  const legs = [...stocks, ...partners];
  const slotFrac = s.maxSlotBps / 1e4;
  const capFor = (mode: "strict" | "neutral") => {
    let best = 0, worst = "";
    for (let f = 5_000; f <= 100_000; f += 5_000) {
      const size = slotFrac * f;
      const bad = legs.map((a) => {
        const sell = bps(a, "sell", size), buy = bps(a, "buy", size);
        const c = mode === "strict" ? Math.max(sell, buy) : (sell + buy) / 2;
        return { a, c };
      }).filter((x) => x.c > LIMIT_BPS);
      if (bad.length) { worst = bad.map((x) => `${x.a} ${x.c.toFixed(0)}`).join(", "); break; }
      best = f;
    }
    return { cap: best, limitedBy: worst };
  };
  const strict = capFor("strict"), neutral = capFor("neutral");
  result.push({ key: s.key, legs: legs.join(" "), slotPct: s.maxSlotBps / 100, strict, neutral });
}

console.log(`liquidity run ${run.at} (US hours)\n`);
console.log("| Strategy | Legs | Slot cap | Cap, strict | Limited by (bps) | Cap, neutral | Limited by (bps) |");
console.log("|---|---|---|---|---|---|---|");
for (const r of result) {
  console.log(`| ${r.key} | ${r.legs} | ${r.slotPct}% | $${r.strict.cap / 1000}k | ${r.strict.limitedBy || "none up to $100k"} | $${r.neutral.cap / 1000}k | ${r.neutral.limitedBy || "none up to $100k"} |`);
}
if (write === "strict" || write === "neutral") {
  for (const r of result) cfg.strategies.find((s: any) => s.key === r.key).tvlCapUsd = r[write].cap;
  cfg.vault.globalCapUsd = 400_000;
  cfg._capsFrom = `liquidity run ${run.at}, rule: ${write}`;
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  console.log(`\nwrote ${write} caps to deployments/config.base.json`);
}
