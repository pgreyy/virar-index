// Daily signal job (after the US close). For every deployed strategy: rebuild the market history, run the same
// simulator as the backtest with the strategy's variant (V2 or V3), take today's target allocation, enforce the
// onchain caps, and post it to VirarSignalOracle with a hash of the inputs.
//   npx tsx keeper/signal.ts [--dry-run] [--allow-stale]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { encodeFunctionData, keccak256, toHex } from "viem";
import { TICKERS } from "../src/addresses.js";
import { STRATEGIES, VARIANTS } from "../backtest/config.js";
import { costAt, type Asset, type Curve } from "../backtest/costs.js";
import { coinbaseCandles, tiingo, type Series } from "../backtest/fetch.js";
import { simulate, type Market } from "../backtest/sim.js";
import { oracleAbi } from "../src/virarAbi.js";
import { C, deployment, flag, pub, send } from "./common.js";

const HERE = new URL(".", import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(resolve(HERE, "../../deployments/config.base.json"), "utf8"));
const curves: Record<string, Curve> = JSON.parse(readFileSync(resolve(HERE, "cost-curve.json"), "utf8")).curves;

async function market(): Promise<{ m: Market; digest: string }> {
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

/** Slot cap and numeraire caps as the oracle checks them; any excess moves to the USDC buffer. */
function enforceCaps(legs: number[], s: any): number[] {
  const out = [...legs];
  const n = s.slots.length;
  const maxSlot = s.maxSlotBps / 1e4 - 1e-6;
  for (let i = 0; i < n; i++) {
    const w = out[2 * i] + out[2 * i + 1];
    if (w > maxSlot) { const f = maxSlot / w; out[2 * i] *= f; out[2 * i + 1] *= f; }
  }
  for (const [coin, capBps] of [["ETH", s.ethCapBps], ["BTC", s.btcCapBps]] as const) {
    const ids = s.slots.map((x: any, i: number) => (x.numeraire === coin ? i : -1)).filter((i: number) => i >= 0);
    const e = ids.reduce((a: number, i: number) => a + out[2 * i + 1], 0);
    const cap = capBps / 1e4 - 1e-6;
    if (e > cap) for (const i of ids) out[2 * i + 1] *= cap / e;
  }
  out[2 * n] = 0;
  out[2 * n] = Math.max(0, 1 - out.reduce((a, v) => a + v, 0));
  return out;
}

function toWei(legs: number[]): bigint[] {
  const w = legs.slice(0, -1).map((x) => BigInt(Math.floor(x * 1e12)) * 1_000_000n);
  const sum = w.reduce((a, v) => a + v, 0n);
  return [...w, 10n ** 18n - sum];
}

async function main() {
  const { m, digest } = await market();
  const lastDate = m.dates.at(-1)!;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (lastDate !== today && !flag("--allow-stale")) {
    console.log(`no close for ${today} yet (latest ${lastDate}); nothing to post`);
    return;
  }
  const report: any[] = [];
  for (const d of deployment.strategies) {
    const s = cfg.strategies[d.id];
    const spec = STRATEGIES.find((x) => x.id === s.engineStrategy)!;
    const v = VARIANTS.find((x) => x.id === s.variant)!;
    const fund = d.tvlCapUsd;
    const r = simulate(spec, m, v.params, (a, frac) => frac * costAt(curves[a], frac * fund));
    const legs = enforceCaps(r.lastLegs, s);
    const weights = toWei(legs);
    const dataHash = keccak256(toHex(JSON.stringify({ strategy: s.key, variant: s.variant, lastDate, digest, sources: ["tiingo adjClose", "coinbase exchange daily candles"] })));
    const [cur, , updatedAt] = (await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "targets", args: [BigInt(d.id)] })) as any;
    const same = cur.length === weights.length && cur.every((x: bigint, i: number) => x === weights[i]);
    const live = await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "feedsLive", args: [BigInt(d.id)] });
    const entry: any = { id: d.id, key: s.key, variant: s.variant, lastDate, lastTradeDate: r.lastTradeDate,
      slots: r.final.map((x) => ({ slot: x.slot, score: x.score, stockShare: x.share })), weights: weights.map(String), dataHash, changed: !same };
    if (!live) entry.skipped = "feeds not live";
    else if (same && Date.now() / 1000 - Number(updatedAt) < 2 * 86400) entry.skipped = "unchanged and fresh";
    else if (flag("--dry-run")) entry.skipped = "dry run";
    else entry.tx = await send(C.VirarSignalOracle, encodeFunctionData({ abi: oracleAbi, functionName: "postTargets", args: [BigInt(d.id), weights, dataHash] }));
    console.log(`${s.key.padEnd(14)} ${s.variant} ${entry.slots.map((x: any) => `${x.slot} ${x.score > 0 ? "+" : ""}${x.score}`).join(", ")} -> ${entry.tx ?? entry.skipped}`);
    report.push(entry);
  }
  const outDir = resolve(HERE, "out");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, `signals-${lastDate}.json`), JSON.stringify({ at: new Date().toISOString(), digest, report }, null, 2));
}

main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
