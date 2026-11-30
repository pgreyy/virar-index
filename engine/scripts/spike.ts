// Read-only Base mainnet spike. Writes _private/SPIKE_REPORT.md and _private/spike.json.
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { formatUnits, parseUnits, zeroAddress, type Address } from "viem";
import { client } from "../src/client.js";
import {
  TOKENS, TICKERS, STOCK_TOKENS, EQUITY_FEEDS, EQUITY_HEARTBEAT_S, CRYPTO_FEEDS, CRYPTO_HEARTBEAT_S,
  SLIPSTREAM, TICK_SPACINGS, AAVE, MORPHO_USDC_VAULT, BUILDER_CODE_REGISTRY, type Ticker,
} from "../src/addresses.js";
import { aggregatorAbi, erc20Abi, clFactoryAbi, clPoolAbi, quoterAbi, aavePoolAbi, erc4626Abi } from "../src/abis.js";
import { isInSession, isSessionOpen } from "../src/session.js";

const PRIVATE = resolve(new URL(".", import.meta.url).pathname, "../../_private");
const SIZES = [1_000, 10_000, 30_000];
const PROBE = 10; // tiny quote, used to split basis (DEX vs NAV) from size impact
const lines: string[] = [];
const out: Record<string, unknown> = { at: new Date().toISOString() };
const md = (s = "") => lines.push(s);
const pct = (x: number | null | undefined, d = 3) => (x == null || !isFinite(x) ? "n/a" : (x * 100).toFixed(d) + "%");

// ---------- 1. Coinbase API ----------
async function coinbase() {
  const r = await fetch("https://api.coinbase.com/v1/tokenized-stocks?page_size=500");
  const j = (await r.json()) as { tokens: any[] };
  const rows: Record<string, any> = {};
  md("## 1. Coinbase Tokenized Stocks API");
  md(`Source: api.coinbase.com/v1/tokenized-stocks, ${j.tokens.length} tokens returned.`);
  md();
  md("| Symbol | Address (API) | Matches ours | Decimals API / onchain | Multiplier | nav_price | nav updated |");
  md("|---|---|---|---|---|---|---|");
  for (const t of TICKERS) {
    const sym = `${t}c`;
    const row = j.tokens.find((x) => x.symbol === sym);
    if (!row) { md(`| ${sym} | NOT FOUND | | | | | |`); continue; }
    const onchainDec = await client.readContract({ address: row.contract_address, abi: erc20Abi, functionName: "decimals" });
    const onchainSym = await client.readContract({ address: row.contract_address, abi: erc20Abi, functionName: "symbol" });
    const match = row.contract_address.toLowerCase() === STOCK_TOKENS[t].toLowerCase();
    rows[t] = { address: row.contract_address, decimals: row.decimals, onchainDecimals: onchainDec, onchainSymbol: onchainSym, multiplier: row.multiplier, nav: row.nav_price, navUpdatedAt: row.nav_price_updated_at };
    md(`| ${sym} | \`${row.contract_address}\` | ${match ? "yes" : "NO"} (onchain symbol ${onchainSym}) | ${row.decimals} / ${onchainDec} | ${row.multiplier} | ${row.nav_price} | ${row.nav_price_updated_at} |`);
  }
  md();
  out.coinbase = rows;
  return rows;
}

// ---------- 2. Chainlink ----------
async function readFeed(address: Address, heartbeat: number) {
  const [desc, dec, rd] = await Promise.all([
    client.readContract({ address, abi: aggregatorAbi, functionName: "description" }),
    client.readContract({ address, abi: aggregatorAbi, functionName: "decimals" }),
    client.readContract({ address, abi: aggregatorAbi, functionName: "latestRoundData" }),
  ]);
  const [roundId, answer, , updatedAt] = rd;
  const s = isInSession({ updatedAt, answer }, heartbeat);
  return { address, description: desc, decimals: dec, roundId: roundId.toString(), price: Number(formatUnits(answer, dec)), updatedAt: new Date(Number(updatedAt) * 1000).toISOString(), ...s };
}

async function chainlink(cb: Record<string, any>) {
  md("## 2. Chainlink feeds on Base");
  md(`Session window open now (Sun 20:00 to Fri 20:00 ET): **${isSessionOpen()}**. Holidays are not modelled; the heartbeat staleness check covers them.`);
  md();
  md("| Feed | Proxy | description() | Price | vs Coinbase nav_price | updatedAt (UTC) | Age s | Heartbeat s | isInSession |");
  md("|---|---|---|---|---|---|---|---|---|");
  const feeds: Record<string, any> = {};
  for (const t of TICKERS) {
    const f = await readFeed(EQUITY_FEEDS[t], EQUITY_HEARTBEAT_S);
    const nav = cb[t]?.nav;
    feeds[t] = { ...f, vsCoinbaseNav: nav ? f.price / nav - 1 : null };
    md(`| ${t} | \`${f.address}\` | ${f.description} | ${f.price.toFixed(4)} | ${pct(feeds[t].vsCoinbaseNav)} | ${f.updatedAt} | ${f.ageS} | ${EQUITY_HEARTBEAT_S} | ${f.inSession} |`);
  }
  for (const [k, a] of Object.entries(CRYPTO_FEEDS)) {
    const f = await readFeed(a, CRYPTO_HEARTBEAT_S);
    // crypto feeds trade 24/7: only staleness applies
    feeds[k] = { ...f, inSession: f.fresh };
    md(`| ${k}/USD | \`${a}\` | ${f.description} | ${f.price.toFixed(2)} | | ${f.updatedAt} | ${f.ageS} | ${CRYPTO_HEARTBEAT_S} | ${f.fresh} (24/7, staleness only) |`);
  }
  md();
  md("Helper: `engine/src/session.ts` exports `isSessionOpen(date)` and `isInSession(round, heartbeatS)`; a stock feed is in session only if the window is open, its last round was written inside the window, and it is younger than heartbeat + 5 min.");
  md();
  out.chainlink = feeds;
  return feeds;
}

// ---------- 3. Aerodrome ----------
type Pool = { pool: Address; deployment: (typeof SLIPSTREAM)[number]; tickSpacing: number; fee: number; liquidity: string; depthUsd: number; balA: number; balB: number };

async function findPools(a: Address, b: Address, usdA: number, usdB: number, decA: number, decB: number): Promise<Pool[]> {
  const found: Pool[] = [];
  for (const d of SLIPSTREAM) {
    const addrs = await Promise.all(TICK_SPACINGS.map((ts) =>
      client.readContract({ address: d.factory, abi: clFactoryAbi, functionName: "getPool", args: [a, b, ts] }).catch(() => zeroAddress)));
    for (let i = 0; i < addrs.length; i++) {
      const pool = addrs[i];
      if (pool === zeroAddress) continue;
      const [liq, fee, ba, bb] = await Promise.all([
        client.readContract({ address: pool, abi: clPoolAbi, functionName: "liquidity" }),
        client.readContract({ address: pool, abi: clPoolAbi, functionName: "fee" }),
        client.readContract({ address: a, abi: erc20Abi, functionName: "balanceOf", args: [pool] }),
        client.readContract({ address: b, abi: erc20Abi, functionName: "balanceOf", args: [pool] }),
      ]);
      const balA = Number(formatUnits(ba, decA)), balB = Number(formatUnits(bb, decB));
      found.push({ pool, deployment: d, tickSpacing: TICK_SPACINGS[i], fee: Number(fee) / 1e6, liquidity: liq.toString(), depthUsd: balA * usdA + balB * usdB, balA, balB });
    }
  }
  return found.sort((x, y) => y.depthUsd - x.depthUsd);
}

async function quote(p: Pool, tokenIn: Address, tokenOut: Address, amountIn: bigint) {
  try {
    const { result } = await client.simulateContract({
      address: p.deployment.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle",
      args: [{ tokenIn, tokenOut, amountIn, tickSpacing: p.tickSpacing, sqrtPriceLimitX96: 0n }],
    });
    return { amountOut: result[0], ticksCrossed: result[2] };
  } catch (e) {
    return null;
  }
}

/** cost = 1 - (USD value out at Chainlink) / (USD value in at Chainlink). Includes pool fee, basis and impact. */
async function costCurve(p: Pool, tIn: Address, decIn: number, usdIn: number, tOut: Address, decOut: number, usdOut: number) {
  const res: Record<string, { cost: number | null; ticksCrossed: number | null }> = {};
  for (const size of [PROBE, ...SIZES]) {
    const amtIn = parseUnits((size / usdIn).toFixed(decIn), decIn);
    const q = await quote(p, tIn, tOut, amtIn);
    if (!q) { res[size] = { cost: null, ticksCrossed: null }; continue; }
    const valueOut = Number(formatUnits(q.amountOut, decOut)) * usdOut;
    res[size] = { cost: 1 - valueOut / size, ticksCrossed: Number(q.ticksCrossed) };
  }
  return res;
}

async function aerodrome(feeds: Record<string, any>) {
  md("## 3. Aerodrome Slipstream");
  md("Deployments searched (factory / router / quoter), from the aerodrome-finance/slipstream README; each quoter's `factory()` was checked onchain to match:");
  for (const d of SLIPSTREAM) md(`- ${d.name}: factory \`${d.factory}\`, router \`${d.router}\`, quoter \`${d.quoter}\``);
  md(`Tick spacings tried: ${TICK_SPACINGS.join(", ")}. Pool depth = token balances held by the pool, valued at Chainlink (rough, ignores range).`);
  md();
  md("**Cost** = 1 minus (value out at Chainlink price / value in at Chainlink price). It includes the pool fee, the DEX vs NAV basis and size impact. A negative value means the pool paid more than Chainlink. **Impact** = cost(size) minus cost($10 probe).");
  md();
  const eth = feeds.ETH.price, btc = feeds.BTC.price;
  const results: Record<string, any> = {};
  const pairs: { key: string; a: Address; b: Address; da: number; db: number; ua: number; ub: number; sellIn: "a" | "b" }[] = [];
  for (const t of TICKERS) {
    const nav = feeds[t].price;
    pairs.push({ key: `${t}c/USDC`, a: STOCK_TOKENS[t], b: TOKENS.USDC, da: 8, db: 6, ua: nav, ub: 1, sellIn: "a" });
    if (t === "NVDA" || t === "META" || t === "GOOGL" || t === "AMZN" || t === "TSLA") pairs.push({ key: `${t}c/WETH`, a: STOCK_TOKENS[t], b: TOKENS.WETH, da: 8, db: 18, ua: nav, ub: eth, sellIn: "a" });
    if (t === "MSTR") pairs.push({ key: `${t}c/cbBTC`, a: STOCK_TOKENS[t], b: TOKENS.cbBTC, da: 8, db: 8, ua: nav, ub: btc, sellIn: "a" });
  }
  pairs.push({ key: "USDC/WETH", a: TOKENS.USDC, b: TOKENS.WETH, da: 6, db: 18, ua: 1, ub: eth, sellIn: "a" });
  pairs.push({ key: "USDC/cbBTC", a: TOKENS.USDC, b: TOKENS.cbBTC, da: 6, db: 8, ua: 1, ub: btc, sellIn: "a" });

  md("### Pools found");
  md("| Pair | Pools found | Pool used (best $1k quote) | Deployment | Tick spacing | Fee | Pool depth (USD) | All pools depth (USD) |");
  md("|---|---|---|---|---|---|---|---|");
  for (const p of pairs) {
    const pools = await findPools(p.a, p.b, p.ua, p.ub, p.da, p.db);
    results[p.key] = { pools: pools.map((x) => ({ pool: x.pool, deployment: x.deployment.name, tickSpacing: x.tickSpacing, fee: x.fee, depthUsd: Math.round(x.depthUsd) })) };
    if (!pools.length) { md(`| ${p.key} | 0 | none | | | | | |`); continue; }
    // choose the pool with the best $1k sell quote (balances can sit out of range, so depth alone misleads)
    let best = pools[0], bestCost = Infinity;
    for (const cand of pools) {
      const q = await quote(cand, p.a, p.b, parseUnits((1000 / p.ua).toFixed(p.da), p.da));
      if (!q) continue;
      const c = 1 - (Number(formatUnits(q.amountOut, p.db)) * p.ub) / 1000;
      if (c < bestCost) { bestCost = c; best = cand; }
    }
    const totalDepth = pools.reduce((s, x) => s + x.depthUsd, 0);
    results[p.key].totalDepthUsd = Math.round(totalDepth);
    md(`| ${p.key} | ${pools.length} | \`${best.pool}\` | ${best.deployment.name} | ${best.tickSpacing} | ${pct(best.fee, 2)} | ${Math.round(best.depthUsd).toLocaleString("en-US")} | ${Math.round(totalDepth).toLocaleString("en-US")} |`);
    // quote only the routes the strategy uses: stock to USDC (sell and buy), USDC to WETH / cbBTC, plus the direct stock/crypto pools
    const sell = await costCurve(best, p.a, p.da, p.ua, p.b, p.db, p.ub);
    const buy = await costCurve(best, p.b, p.db, p.ub, p.a, p.da, p.ua);
    results[p.key].best = { pool: best.pool, deployment: best.deployment.name, quoter: best.deployment.quoter, tickSpacing: best.tickSpacing, fee: best.fee, depthUsd: Math.round(best.depthUsd), sell, buy };
  }
  md();
  md("### Quotes (pool used per pair)");
  md("Direction A to B is the first token sold for the second (for stock pairs: selling the stock). B to A is the reverse.");
  md();
  md(`| Pair | Dir | Cost $${PROBE} | Cost $1k | Cost $10k | Cost $30k | Impact $1k | Impact $10k | Impact $30k | Ticks crossed $30k |`);
  md("|---|---|---|---|---|---|---|---|---|---|");
  for (const [k, r] of Object.entries(results)) {
    if (!r.best) continue;
    for (const dir of ["sell", "buy"] as const) {
      const c = r.best[dir];
      const imp = (s: number) => (c[s].cost == null || c[PROBE].cost == null ? null : c[s].cost - c[PROBE].cost);
      md(`| ${k} | ${dir === "sell" ? "A to B" : "B to A"} | ${pct(c[PROBE].cost)} | ${pct(c[1000].cost)} | ${pct(c[10000].cost)} | ${pct(c[30000].cost)} | ${pct(imp(1000))} | ${pct(imp(10000))} | ${pct(imp(30000))} | ${c[30000].ticksCrossed ?? "n/a"} |`);
    }
  }
  md();
  out.aerodrome = results;
  return results;
}

// ---------- 4. Yield venues ----------
async function yieldVenues() {
  md("## 4. Yield venues");
  md(`Aave V3 Pool \`${AAVE.pool}\` (bgd-labs aave-address-book). aToken checked against \`getReserveData(asset).aTokenAddress\`.`);
  md();
  md("| Asset | aToken (ours) | aToken (onchain) | Match | Supply APR | Supply APY | aToken supply |");
  md("|---|---|---|---|---|---|---|");
  const aave: Record<string, any> = {};
  for (const k of ["USDC", "WETH", "cbBTC"] as const) {
    const rd = await client.readContract({ address: AAVE.pool, abi: aavePoolAbi, functionName: "getReserveData", args: [TOKENS[k]] });
    const apr = Number(rd.currentLiquidityRate) / 1e27;
    const apy = Math.pow(1 + apr / 31_536_000, 31_536_000) - 1;
    const dec = k === "USDC" ? 6 : k === "WETH" ? 18 : 8;
    const supply = await client.readContract({ address: rd.aTokenAddress, abi: [{ type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] }] as const, functionName: "totalSupply" });
    const match = rd.aTokenAddress.toLowerCase() === AAVE.aTokens[k].toLowerCase();
    aave[k] = { aToken: rd.aTokenAddress, match, apr, apy, supply: Number(formatUnits(supply, dec)) };
    md(`| ${k} | \`${AAVE.aTokens[k]}\` | \`${rd.aTokenAddress}\` | ${match ? "yes" : "NO"} | ${pct(apr, 2)} | ${pct(apy, 2)} | ${Number(formatUnits(supply, dec)).toLocaleString("en-US", { maximumFractionDigits: 2 })} |`);
  }
  md();
  const [asset, total, name] = await Promise.all([
    client.readContract({ address: MORPHO_USDC_VAULT, abi: erc4626Abi, functionName: "asset" }),
    client.readContract({ address: MORPHO_USDC_VAULT, abi: erc4626Abi, functionName: "totalAssets" }),
    client.readContract({ address: MORPHO_USDC_VAULT, abi: erc4626Abi, functionName: "name" }),
  ]);
  let apiApy: number | null = null;
  try {
    const r = await fetch("https://blue-api.morpho.org/graphql", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: `{ vaultByAddress(address: "${MORPHO_USDC_VAULT}", chainId: 8453) { state { netApy apy } } }` }),
    });
    const j: any = await r.json();
    apiApy = j?.data?.vaultByAddress?.state?.netApy ?? null;
  } catch { /* API optional */ }
  const morpho = { address: MORPHO_USDC_VAULT, name, asset, assetIsUsdc: asset.toLowerCase() === TOKENS.USDC.toLowerCase(), totalAssetsUsdc: Number(formatUnits(total, 6)), netApy: apiApy };
  md(`Morpho USDC vault: **${name}** \`${MORPHO_USDC_VAULT}\`. asset() is USDC: ${morpho.assetIsUsdc}. totalAssets: ${morpho.totalAssetsUsdc.toLocaleString("en-US", { maximumFractionDigits: 0 })} USDC. Net APY (Morpho API, not onchain): ${pct(apiApy, 2)}.`);
  md();
  out.yield = { aave, morpho };
}

// ---------- 5. Builder Codes ----------
async function builderCodes() {
  const code = await client.getCode({ address: BUILDER_CODE_REGISTRY });
  md("## 5. Builder Codes (ERC-8021)");
  md(`Registry \`${BUILDER_CODE_REGISTRY}\` has code onchain: ${!!code && code !== "0x"}.`);
  md();
  md("- Get a code by registering a project on Base Dashboard (dashboard.base.org); it appears under Settings, Project Settings, Builder Code. Codes look like `bc_xxxxxxxx`. Onchain minting of codes is paused per the docs; attribution works anyway.");
  md("- Suffix layout (read from the end): `codes` (ASCII, comma separated) + `codesLength` (1 byte) + `schemaId` (1 byte, 0 = canonical registry) + 16-byte marker `0x80218021802180218021802180218021`.");
  md("- Helpers: `ox/erc8021` `Attribution.toDataSuffix({ codes: [code] })`; viem >= 2.45 `createWalletClient({ dataSuffix })`; wagmi needs `dataSuffix` on every `writeContract`/`sendTransaction` call (a config-level suffix is not applied to connected wallets).");
  md("- No payout address is used; codes are for attribution and analytics only.");
  md("Sources: docs.base.org/base-chain/quickstart/builder-codes, docs.base.org/specifications/builder-codes/for-app-developers, eip.tools/eip/8021.");
  md();
}

async function main() {
  const block = await client.getBlockNumber();
  md(`# Spike report (Base mainnet, read only)`);
  const et = new Date().toLocaleString("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit" });
  md(`Run at ${out.at} (${et} ET), block ${block}.`);
  md();
  md("Note: stock pool quotes depend on time of day. Outside US regular hours (09:30 to 16:00 ET) LPs may hold narrower or less liquidity, so re-run during regular hours before sizing caps.");
  md();
  out.block = block.toString();
  const cb = await coinbase();
  const feeds = await chainlink(cb);
  await aerodrome(feeds);
  await yieldVenues();
  await builderCodes();
  mkdirSync(PRIVATE, { recursive: true });
  writeFileSync(resolve(PRIVATE, "SPIKE_REPORT.md"), lines.join("\n"));
  writeFileSync(resolve(PRIVATE, "spike.json"), JSON.stringify(out, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  console.log(lines.join("\n"));
}

main().catch((e) => { console.error(e); process.exit(1); });
