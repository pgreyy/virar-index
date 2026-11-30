// npm run liquidity
// Read only. Lists Base pools per stock (DexScreener), quotes executable routes (KyberSwap, Velora) at several sizes,
// compares each to the Chainlink price, appends a timestamped section to _private/LIQUIDITY.md and saves the raw run
// to _private/liquidity/<timestamp>.json (the backtest reads the newest run from there).
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { formatUnits, parseUnits, type Address } from "viem";
import { STOCK_TOKENS, TICKERS, TOKENS, type Ticker } from "../src/addresses.js";
import { allPrices } from "../src/chainlink.js";
import { isSessionOpen, isUsMarketOpen } from "../src/session.js";
import { kyberswap, velora, type Quote } from "./aggregators.js";
import { poolsFor } from "./dexscreener.js";

const PRIVATE = resolve(new URL(".", import.meta.url).pathname, "../../_private");
export const SIZES = [1_000, 5_000, 10_000, 30_000];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Asset = Ticker | "ETH" | "BTC";
const tokenOf = (a: Asset): { address: Address; dec: number } =>
  a === "ETH" ? { address: TOKENS.WETH, dec: 18 } : a === "BTC" ? { address: TOKENS.cbBTC, dec: 8 } : { address: STOCK_TOKENS[a], dec: 8 };

export interface QuoteRow { size: number; costBps: number | null; source: string | null; route: string | null; all: { source: string; costBps: number }[] }

async function quoteBoth(tIn: { address: Address; dec: number }, tOut: { address: Address; dec: number }, amountIn: bigint) {
  const qs: Quote[] = [];
  const k = await kyberswap(tIn.address, tOut.address, amountIn); if (k) qs.push(k);
  await sleep(250);
  const v = await velora(tIn.address, tIn.dec, tOut.address, tOut.dec, amountIn); if (v) qs.push(v);
  await sleep(250);
  return qs;
}

/** dir "sell": asset -> USDC. dir "buy": USDC -> asset. Cost = 1 - value out / value in, both at Chainlink (USDC = $1). */
async function curve(asset: Asset, dir: "sell" | "buy", px: number): Promise<QuoteRow[]> {
  const usdc = { address: TOKENS.USDC as Address, dec: 6 };
  const tok = tokenOf(asset);
  const rows: QuoteRow[] = [];
  for (const size of SIZES) {
    const [tIn, tOut, pxIn, pxOut] = dir === "sell" ? [tok, usdc, px, 1] : [usdc, tok, 1, px];
    const amountIn = parseUnits((size / pxIn).toFixed(tIn.dec), tIn.dec);
    const qs = await quoteBoth(tIn, tOut, amountIn);
    const all = qs.map((q) => ({ source: q.source, route: q.route, costBps: (1 - (Number(formatUnits(q.amountOut, tOut.dec)) * pxOut) / size) * 1e4 }));
    all.sort((a, b) => a.costBps - b.costBps);
    rows.push({ size, costBps: all[0]?.costBps ?? null, source: all[0]?.source ?? null, route: all[0]?.route ?? null, all: all.map(({ source, costBps }) => ({ source, costBps })) });
  }
  return rows;
}

async function main() {
  const now = new Date();
  const at = now.toISOString();
  const usOpen = isUsMarketOpen(now), session = isSessionOpen(now);
  const prices = await allPrices();
  const md: string[] = [];
  const out: any = { at, usMarketOpen: usOpen, sessionOpen: session, prices, pools: {}, quotes: {} };

  md.push("", `## Run ${at.replace("T", " ").slice(0, 19)} UTC`, "");
  md.push(`US regular market open (09:30 to 16:00 ET, holidays not modelled): **${usOpen ? "yes" : "no"}**. Chainlink 24/5 session open: ${session ? "yes" : "no"}.`);
  md.push("Sources: DexScreener pool list; quotes from KyberSwap and Velora (ParaSwap) public APIs (Odos skipped: public API down, enterprise API needs a key). Cost = 1 minus value out / value in at Chainlink prices, in bps; it includes DEX fees, the DEX vs NAV basis and impact, not gas. Best of the two aggregators shown.", "");

  // pools
  md.push("### Where the depth is (DexScreener, liquidity in USD)", "");
  md.push("| Stock | Total listed | Aerodrome (all) | Uniswap v3 | Uniswap v4 | Other | Top pool (dex, pair, liquidity) |");
  md.push("|---|---|---|---|---|---|---|");
  for (const t of TICKERS) {
    const pools = await poolsFor(STOCK_TOKENS[t]);
    out.pools[t] = pools;
    const sum = (f: (p: (typeof pools)[number]) => boolean) => pools.filter(f).reduce((a, p) => a + p.liquidityUsd, 0);
    const aero = sum((p) => p.dex.startsWith("aero"));
    const v3 = sum((p) => p.dex === "uniswap" && p.labels.includes("v3"));
    const v4 = sum((p) => p.dex === "uniswap" && p.labels.includes("v4"));
    const total = sum(() => true);
    const top = pools[0];
    const k = (x: number) => `$${Math.round(x / 1000).toLocaleString("en-US")}k`;
    md.push(`| ${t}c | ${k(total)} | ${k(aero)} | ${k(v3)} | ${k(v4)} | ${k(total - aero - v3 - v4)} | ${top ? `${top.dex}${top.labels ? " " + top.labels : ""} ${top.base}/${top.quote} \`${top.pair.slice(0, 12)}…\` ${k(top.liquidityUsd)}` : ""} |`);
    await sleep(300);
  }
  md.push("", "Liquidity figures are DexScreener's (both sides of each pool, all ranges). Uniswap v4 pools paired with memecoins are counted in the totals but are not useful depth.", "");

  // quotes
  md.push("### Executable cost vs Chainlink (bps, best aggregator)", "");
  md.push(`| Asset | Direction | ${SIZES.map((s) => `$${s / 1000}k`).join(" | ")} | Route at $10k |`);
  md.push(`|---|---|${SIZES.map(() => "---").join("|")}|---|`);
  const assets: Asset[] = [...TICKERS, "ETH", "BTC"];
  for (const a of assets) {
    out.quotes[a] = {};
    for (const dir of ["sell", "buy"] as const) {
      const rows = await curve(a, dir, prices[a].price);
      out.quotes[a][dir] = rows;
      const label = a === "ETH" ? "WETH" : a === "BTC" ? "cbBTC" : `${a}c`;
      const d = dir === "sell" ? `${label} to USDC` : `USDC to ${label}`;
      const r10 = rows.find((r) => r.size === 10_000);
      md.push(`| ${label} | ${d} | ${rows.map((r) => (r.costBps == null ? "no quote" : `${r.costBps.toFixed(0)} (${r.source === "kyberswap" ? "K" : "V"})`)).join(" | ")} | ${(r10?.route ?? "").slice(0, 120)} |`);
    }
  }
  md.push("", "K = KyberSwap, V = Velora. Negative cost means the route paid more than Chainlink (DEX price above NAV).", "");

  mkdirSync(resolve(PRIVATE, "liquidity"), { recursive: true });
  const file = resolve(PRIVATE, "LIQUIDITY.md");
  if (!existsSync(file)) writeFileSync(file, "# Liquidity checks\n\nAppended by `npm run liquidity` (engine/exec/liquidity.ts).\n");
  appendFileSync(file, md.join("\n"));
  writeFileSync(resolve(PRIVATE, "liquidity", `${at.replace(/[:.]/g, "-")}.json`), JSON.stringify(out, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log(md.join("\n"));
}

main().catch((e) => { console.error(e); process.exit(1); });
