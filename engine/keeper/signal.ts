// Daily signal job (after the US close). For every deployed strategy: rebuild the market history, run the same
// simulator as the backtest with the strategy's variant (V2 or V3), take today's target allocation, enforce the
// onchain caps, and post it to VirarSignalOracle with a hash of the inputs.
//   npx tsx keeper/signal.ts [--dry-run] [--allow-stale]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { encodeFunctionData, keccak256, toHex } from "viem";
import type { Curve } from "../backtest/costs.js";
import { fileCache, liveMarket } from "../src/market.js";
import { runDeployed } from "./run.js";
import { oracleAbi } from "../src/virarAbi.js";
import { C, deployment, flag, pub, send } from "./common.js";

const HERE = new URL(".", import.meta.url).pathname;
const cfg = JSON.parse(readFileSync(resolve(HERE, "../../deployments/config.base.json"), "utf8"));
const curves: Record<string, Curve> = JSON.parse(readFileSync(resolve(HERE, "cost-curve.json"), "utf8")).curves;

const PARTNER_CODE: Record<string, number> = { USD: 0, ETH: 1, BTC: 2 };

/**
 * Builds the oracle's target format from the simulator's slot legs and partners, applying every onchain cap:
 *   weights = [stock_0..stock_{n-1}, WETH, cbBTC, USDC], partners[n], partnerWeights[n]  (18 decimals)
 * Slot cap (stock + partner leg), then ETH and BTC caps on the partner legs; any excess goes to USDC.
 * Rounding is done on the legs so that WETH and cbBTC equal their partner legs exactly.
 */
export function buildTargets(legs: number[], partners: string[], s: any) {
  const n = s.slots.length;
  const stock = Array.from({ length: n }, (_, i) => legs[2 * i]);
  const leg = Array.from({ length: n }, (_, i) => legs[2 * i + 1]);
  const maxSlot = s.maxSlotBps / 1e4 - 1e-6;
  for (let i = 0; i < n; i++) {
    const w = stock[i] + leg[i];
    if (w > maxSlot) { const f = maxSlot / w; stock[i] *= f; leg[i] *= f; }
  }
  for (const [coin, capBps] of [["ETH", s.ethCapBps], ["BTC", s.btcCapBps]] as const) {
    const ids = partners.map((p, i) => (p === coin ? i : -1)).filter((i) => i >= 0);
    const e = ids.reduce((a, i) => a + leg[i], 0);
    const cap = capBps / 1e4 - 1e-6;
    if (e > cap) for (const i of ids) leg[i] *= cap / e;
  }
  const wei = (x: number) => BigInt(Math.floor(Math.max(0, x) * 1e12)) * 1_000_000n;
  const stockW = stock.map(wei);
  const legW = leg.map(wei);
  const sumBy = (code: string) => legW.reduce((a, v, i) => (partners[i] === code ? a + v : a), 0n);
  const weth = sumBy("ETH"), cbbtc = sumBy("BTC");
  const usdc = 10n ** 18n - stockW.reduce((a, v) => a + v, 0n) - weth - cbbtc;
  return { weights: [...stockW, weth, cbbtc, usdc], partners: partners.map((p) => PARTNER_CODE[p]), partnerWeights: legW };
}

async function main() {
  // MARKET_CACHE_FILE (set in the workflow, kept by actions/cache): fetch only the last week from Tiingo
  const cacheFile = process.env.MARKET_CACHE_FILE;
  const { m, digest } = await liveMarket(cacheFile ? { cache: fileCache(cacheFile) } : {});
  const lastDate = m.dates.at(-1)!;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  if (lastDate !== today && !flag("--allow-stale")) {
    console.log(`no close for ${today} yet (latest ${lastDate}); nothing to post`);
    return;
  }
  const report: any[] = [];
  for (const d of deployment.strategies) {
    const s = cfg.strategies[d.id];
    const { r } = runDeployed(s, curves, d.tvlCapUsd, m);
    const { weights, partners, partnerWeights } = buildTargets(r.lastLegs, r.lastPartners, s);
    const dataHash = keccak256(toHex(JSON.stringify({ strategy: s.key, variant: s.variant, dynamicPartners: !!s.dynamicPartners, lastDate, digest, sources: ["tiingo adjClose", "coinbase exchange daily candles"] })));
    const [cur, curPartners, , updatedAt] = (await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "targets", args: [BigInt(d.id)] })) as any;
    const same = cur.length === weights.length && cur.every((x: bigint, i: number) => x === weights[i])
      && curPartners.every((x: number, i: number) => x === partners[i]);
    const live = await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "feedsLive", args: [BigInt(d.id)] });
    const entry: any = { id: d.id, key: s.key, variant: s.variant, lastDate, lastTradeDate: r.lastTradeDate,
      slots: r.final.map((x) => ({ pair: x.label, partner: x.partner, score: x.score, stockShare: x.share })),
      weights: weights.map(String), partners, partnerWeights: partnerWeights.map(String), dataHash, changed: !same };
    if (!live) entry.skipped = "feeds not live";
    // repost unchanged targets once they are 20 hours old: a Friday post must still be younger than the
    // rebalancer's maxTargetAge (4 days) at Monday's close, and an exit-scaled post (keeper/exits.ts) is replaced
    else if (same && Date.now() / 1000 - Number(updatedAt) < 20 * 3600) entry.skipped = "unchanged and fresh";
    else if (flag("--dry-run")) entry.skipped = "dry run";
    else entry.tx = await send(C.VirarSignalOracle, encodeFunctionData({ abi: oracleAbi, functionName: "postTargets", args: [BigInt(d.id), weights, partners, partnerWeights, dataHash] }));
    console.log(`${s.key.padEnd(14)} ${s.variant} ${entry.slots.map((x: any) => `${x.pair} ${x.score > 0 ? "+" : ""}${x.score}`).join(", ")} -> ${entry.tx ?? entry.skipped}`);
    report.push(entry);
  }
  const outDir = resolve(HERE, "out");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(resolve(outDir, `signals-${lastDate}.json`), JSON.stringify({ at: new Date().toISOString(), digest, report }, null, 2));
}

main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
