// Rebalance job (every 30 minutes in US hours). Reads the net trade per asset across all strategies from
// VirarRebalancer.preview, builds aggregator routes (KyberSwap, Velora as fallback) with the rebalancer as sender
// and recipient, simulates execute(), then sends it with the Builder Code suffix. If the buys need more idle USDC than
// the vault holds, the shortfall is first unparked from Aave. Every run starts by unparking enough USDC to cover all
// queued redemptions plus the liquid buffer. Then every VirarSwitcher switch that has reached its queue head is
// processed (keeper/switches.ts). In US hours, the exit step (keeper/exits.ts) first scales the targets of any index
// whose queued redemptions need more USDC than its book holds, the rebalance raises that USDC, and then every index
// queue is settled and the switches are processed again. An index with stale targets is left out of the batch
// instead of blocking the others. After each run, the yield step (keeper/yield.ts) parks
// idle USDC above the liquid buffer and harvests interest once a day.
//   npx tsx keeper/rebalance.ts [--dry-run]
import { encodeFunctionData, formatUnits, type Address, type Hex } from "viem";
import { isUsMarketOpen } from "../src/session.js";
import { TOKENS } from "../src/addresses.js";
import { oracleAbi, rebalancerAbi, registryAbi, vaultAbi } from "../src/virarAbi.js";
import { C, deployment, flag, keeperWallet, pub, send } from "./common.js";
import { ensureIdleUsdc, pendingRedemptions, reserveForRedemptions, yieldStep } from "./yield.js";
import { processSwitches } from "./switches.js";
import { exitShare, exitTargets, restoreTargets, settleQueues, type Restore } from "./exits.js";

const USDC = TOKENS.USDC as Address;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Aggregator HTTP call with retries on network errors, 429 and 5xx (backoff 1s, 2s, 4s, 8s). */
async function fetchRetry(url: string, init?: RequestInit, tries = 5): Promise<Response> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await globalThis.fetch(url, init);
      if (r.status !== 429 && r.status < 500) return r;
      last = new Error(`HTTP ${r.status}`);
    } catch (e) { last = e; }
    await sleep(1000 * 2 ** i);
  }
  throw new Error(`${new URL(url).host}: ${(last as Error)?.message ?? last}`);
}

type Route = { router: Address; amountOut: bigint; data: Hex; source: string };

async function kyber(tokenIn: Address, tokenOut: Address, amountIn: bigint, who: Address): Promise<Route | null> {
  const api = "https://aggregator-api.kyberswap.com/base/api/v1";
  const headers = { "x-client-id": "virar", "content-type": "application/json" };
  const q: any = await (await fetchRetry(`${api}/routes?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`, { headers })).json().catch(() => null);
  if (!q?.data?.routeSummary) return null;
  const b: any = await (await fetchRetry(`${api}/route/build`, {
    method: "POST", headers,
    body: JSON.stringify({ routeSummary: q.data.routeSummary, sender: who, recipient: who, slippageTolerance: 100 }),
  })).json().catch(() => null);
  if (!b?.data?.data) return null;
  return { router: b.data.routerAddress, amountOut: BigInt(b.data.amountOut), data: b.data.data, source: "kyberswap" };
}

async function velora(tokenIn: Address, decIn: number, tokenOut: Address, decOut: number, amountIn: bigint, who: Address): Promise<Route | null> {
  const p: any = await (await fetchRetry(`https://api.paraswap.io/prices?srcToken=${tokenIn}&destToken=${tokenOut}&amount=${amountIn}&srcDecimals=${decIn}&destDecimals=${decOut}&side=SELL&network=8453&version=6.2`)).json().catch(() => null);
  if (!p?.priceRoute) return null;
  const t: any = await (await fetchRetry("https://api.paraswap.io/transactions/8453?ignoreChecks=true&ignoreGasEstimate=true", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ srcToken: tokenIn, srcDecimals: decIn, destToken: tokenOut, destDecimals: decOut, srcAmount: amountIn.toString(),
      priceRoute: p.priceRoute, slippage: 100, userAddress: who, receiver: who, partner: "virar" }),
  })).json().catch(() => null);
  if (!t?.data) return null;
  return { router: t.to, amountOut: BigInt(p.priceRoute.destAmount), data: t.data, source: "velora" };
}

async function route(tokenIn: Address, decIn: number, tokenOut: Address, decOut: number, amountIn: bigint): Promise<Route> {
  const who = C.VirarRebalancer;
  const r = (await kyber(tokenIn, tokenOut, amountIn, who)) ?? (await sleep(300), await velora(tokenIn, decIn, tokenOut, decOut, amountIn, who));
  if (!r) throw new Error(`no route ${tokenIn} -> ${tokenOut} ${amountIn}`);
  const spender = await pub.readContract({ address: C.VirarRebalancer, abi: rebalancerAbi, functionName: "spenderOf", args: [r.router] });
  if (/^0x0+$/.test(spender)) throw new Error(`router ${r.router} from ${r.source} is not whitelisted`);
  return r;
}

async function main() {
  const dry = flag("--dry-run");
  await reserveForRedemptions(dry);
  await processSwitches(dry);
  const window = await pub.readContract({ address: C.VirarRebalancer, abi: rebalancerAbi, functionName: "tradingWindow" });
  if (window === 0 && !isUsMarketOpen() && !dry) { console.log("trading window is US session and the US market is closed; nothing to do"); return; }
  const p: any = await pub.readContract({ address: C.VirarRebalancer, abi: rebalancerAbi, functionName: "params" });
  const restore: Restore[] = [];
  let failed: unknown = null;
  try {
    const skip = await exitTargets(dry, BigInt(p.maxTargetAge), restore);
    // a failed rebalance must not stop the queues from settling: report it, settle and process, then fail the run
    try { await rebalance(p, skip); } catch (e) { failed = e; console.error(`rebalance failed: ${errText(e)}`); }
  } finally {
    // targets scaled only for this run (the other vault holds the index) go back before anything else happens
    await restoreTargets(restore);
  }
  await reserveForRedemptions(dry);
  await settleQueues(dry, dry ? deployment.keeper : keeperWallet().account.address);
  await processSwitches(dry);
  await yieldStep(dry);
  if (failed) throw failed;
}

const errText = (e: any) => {
  const named = e?.walk?.((x: any) => x?.data?.errorName)?.data;
  return named ? `reverted: ${named.errorName}(${(named.args ?? []).join(", ")})` : (e?.shortMessage ?? e?.message ?? String(e));
};

async function rebalance(p: any, skip: Set<bigint>) {
  const ids: bigint[] = [];
  let exits = false;
  const now = BigInt(Math.floor(Date.now() / 1000));
  // targets must stay younger than maxTargetAge until execute lands; 15 minutes of margin
  const maxAge = BigInt(p.maxTargetAge) - 900n;
  for (const s of deployment.strategies) {
    const id = BigInt(s.id);
    if (skip.has(id)) continue;
    const [w, , dataHash, updatedAt] = (await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "targets", args: [id] })) as any;
    const live = await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "feedsLive", args: [id] });
    if (!w.length || !live) continue;
    if (now - BigInt(updatedAt) > maxAge) { console.log(`${s.key}: targets from ${new Date(Number(updatedAt) * 1000).toISOString()} are stale; left out of this batch`); continue; }
    if (exitShare(dataHash) !== null) exits = true;
    ids.push(id);
  }
  if (!ids.length) { console.log("no strategy with fresh targets and live feeds"); return; }
  const [tokens, net] = await pub.readContract({ address: C.VirarRebalancer, abi: rebalancerAbi, functionName: "preview", args: [ids] });
  const chunkUsd = Number(formatUnits(p.maxChunkUsd, 18)) * 0.95;
  // smaller nets are left; the contract accepts them as dust. With a queued exit in the batch, sales down to $0.10 are
  // made, so the leaving holders are paid the value of small positions instead of it staying behind as dust.
  const minTradeUsd = Number(formatUnits(p.dustUsd, 18));
  const minSellUsd = exits ? 0.1 : minTradeUsd;

  const sells: any[] = [], buys: any[] = [];
  for (let j = 0; j < tokens.length; j++) {
    if (net[j] === 0n) continue;
    const tok = tokens[j] as Address;
    const price = Number(formatUnits(await pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "priceOf", args: [tok] }), 18));
    const dec = (await pub.readContract({ address: C.VirarStrategyRegistry, abi: registryAbi, functionName: "asset", args: [tok] })).decimals;
    const units = net[j] < 0n ? -net[j] : net[j];
    const usd = Number(formatUnits(units, dec)) * price;
    if (usd < (net[j] < 0n ? minSellUsd : minTradeUsd)) continue;
    const pieces = Math.ceil(usd / chunkUsd);
    for (let k = 0; k < pieces; k++) {
      const part = k < pieces - 1 ? units / BigInt(pieces) : units - (units / BigInt(pieces)) * BigInt(pieces - 1);
      (net[j] < 0n ? sells : buys).push({ tok, dec, price, part });
    }
  }
  // with exit targets the books must be rewritten even when no trade is needed (the batch nets out)
  if (!sells.length && !buys.length && !exits) { console.log("books already at target (within dust)"); return; }

  const swaps: any[] = [];
  for (const s of sells) {
    const r = await route(s.tok, s.dec, USDC, 6, s.part);
    swaps.push({ router: r.router, tokenIn: s.tok, tokenOut: USDC, amountIn: s.part, quotedOut: r.amountOut, data: r.data });
    console.log(`sell ${formatUnits(s.part, s.dec)} ${s.tok} via ${r.source} -> ${formatUnits(r.amountOut, 6)} USDC`);
  }
  for (const b of buys) {
    // exact-in routes: probe, then size USDC so the expected output covers the net
    const usdc = BigInt(Math.ceil(Number(formatUnits(b.part, b.dec)) * b.price * 1e6));
    const probe = await route(USDC, 6, b.tok, b.dec, usdc);
    const amountIn = (usdc * b.part) / probe.amountOut + 1n;
    const r = await route(USDC, 6, b.tok, b.dec, amountIn);
    swaps.push({ router: r.router, tokenIn: USDC, tokenOut: b.tok, amountIn, quotedOut: r.amountOut, data: r.data });
    console.log(`buy ${formatUnits(b.part, b.dec)} ${b.tok} via ${r.source} for ${formatUnits(amountIn, 6)} USDC`);
  }

  // swaps run in order (sells first), but count none of the sale proceeds: unpark enough for all buys on top of the
  // USDC kept for queued redemptions
  const queued = (await pendingRedemptions()).reduce((a, p) => a + p.usdc, 0n);
  await ensureIdleUsdc(queued + swaps.filter((s) => s.tokenIn === USDC).reduce((a, s) => a + s.amountIn, 0n), flag("--dry-run"));

  const w = keeperWallet();
  console.log(`simulating execute with ${swaps.length} swaps...`);
  await pub.simulateContract({ address: C.VirarRebalancer, abi: rebalancerAbi, functionName: "execute", args: [ids, swaps], account: w.account });
  console.log("simulation ok");
  if (flag("--dry-run")) { console.log("dry run: not sent"); return; }
  const hash = await send(C.VirarRebalancer, encodeFunctionData({ abi: rebalancerAbi, functionName: "execute", args: [ids, swaps] }));
  console.log(`executed ${swaps.length} swaps for strategies ${ids.join(",")}: ${hash}`);
}

main().catch((e) => {
  console.error(errText(e));
  process.exit(1);
});
