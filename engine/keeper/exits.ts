// Exit step of the rebalance job. A queued redemption is paid only from its index's USDC book, and every rebalance
// sets that book to the signal's USDC weight. When the queued redemptions of an index are worth more than that, the
// queue can never settle (for example a full exit of an index that holds stocks). This step then posts the index's
// signal targets scaled by (1 - q), where q is the queued share of the index's NAV (plus a 2% margin): the leaving
// holders' slice is turned into USDC and the remaining holders keep the signal's weights on their part. The post is
// marked in its dataHash ("EXIT", then q as 8 bytes, then 20 bytes of a hash of the base post), so a later run can
// undo the scaling, and the next daily signal post replaces it. After the queue settles, an index whose targets are
// still marked is left out of rebalances until that post: its book already matches the signal on what is left.
// The signal oracle is shared by vault v1 and v2. When the other vault holds the same index, the scaled targets are
// posted only for this run: rebalance.ts posts the base targets back (same weights and dataHash) right after its own
// rebalance, so the other vault never rebalances against them.
//   npx tsx keeper/exits.ts [--dry-run]
import { concatHex, encodeFunctionData, erc20Abi, formatUnits, keccak256, padHex, toHex, type Address, type Hex } from "viem";
import { oracleAbi, vaultAbi } from "../src/virarAbi.js";
import { C, deployment, flag, otherVault, pub, send } from "./common.js";

const ONE = 10n ** 18n;
const MARK = "0x45584954"; // "EXIT"
const MARGIN_BPS = 200n; // redemptions settle at the NAV of the settle call; 2% covers moves until then

export type Targets = { weights: bigint[]; partners: number[]; partnerWeights: bigint[]; dataHash: Hex; updatedAt: bigint };

/** q (18 decimals) of an exit-marked dataHash, or null for a normal signal post. */
export function exitShare(dataHash: Hex): bigint | null {
  return dataHash.slice(0, 10).toLowerCase() === MARK ? BigInt(`0x${dataHash.slice(10, 26)}`) : null;
}

export async function readTargets(id: bigint): Promise<Targets> {
  const [weights, partners, dataHash, updatedAt] = (await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "targets", args: [id] })) as any;
  const partnerWeights: bigint[] = [];
  for (let i = 0; i < partners.length; i++) {
    const r = (await pub.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "regime", args: [id, BigInt(i)] })) as any;
    partnerWeights.push(r[2]);
  }
  return { weights: [...weights], partners: [...partners].map(Number), partnerWeights, dataHash, updatedAt };
}

/** Scales the risk weights by num/den; WETH and cbBTC are rebuilt from the partner legs and USDC takes the rest, so
 * the oracle's sum and leg checks hold exactly. */
export function scaleTargets(t: Pick<Targets, "weights" | "partners" | "partnerWeights">, num: bigint, den: bigint) {
  const n = t.partners.length;
  const stock = t.weights.slice(0, n).map((w) => (w * num) / den);
  const pw = t.partnerWeights.map((w) => (w * num) / den);
  const leg = (code: number) => pw.reduce((a, w, i) => (t.partners[i] === code ? a + w : a), 0n);
  const weth = leg(1), btc = leg(2);
  const usdc = ONE - stock.reduce((a, w) => a + w, 0n) - weth - btc;
  return { weights: [...stock, weth, btc, usdc], partners: t.partners, partnerWeights: pw };
}

/** Value of the unsettled redemptions of an index (USDC, 6 decimals) at the current NAV, and the index NAV (18 dec). */
export async function queuedExit(id: bigint) {
  const [head, len] = (await Promise.all([
    pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "queueHead", args: [id] }),
    pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "queueLength", args: [id] }),
  ])) as [bigint, bigint];
  let shares = 0n;
  for (let i = head; i < len; i++) {
    const r = (await pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "request", args: [id, i] })) as any;
    if (Number(r.kind) === 1) shares += BigInt(r.amount);
  }
  const nav = (await pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "nav", args: [id] })) as bigint;
  const token = (await pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "share", args: [id] })) as Address;
  const supply = (await pub.readContract({ address: token, abi: erc20Abi, functionName: "totalSupply" })) as bigint;
  const usdc = shares > 0n && supply > 0n ? (nav * shares) / supply / 10n ** 12n : 0n;
  return { pending: len - head, shares, supply, nav, usdc };
}

/**
 * For every index: post exit targets when its queued redemptions need more USDC than its book will hold after a
 * rebalance. Returns the ids to leave out of this run's rebalance (marked targets and nothing left in the queue).
 */
export type Restore = { id: bigint; key: string; weights: bigint[]; partners: number[]; partnerWeights: bigint[]; dataHash: Hex };

/** Index NAV (18 decimals) of the same strategy id in the other vault (0 if there is none). */
async function otherNav(id: bigint): Promise<bigint> {
  if (!otherVault) return 0n;
  return (await pub.readContract({ address: otherVault, abi: vaultAbi, functionName: "nav", args: [id] }).catch(() => 0n)) as bigint;
}

export async function exitTargets(dryRun: boolean, maxTargetAge: bigint, restore: Restore[] = []): Promise<Set<bigint>> {
  const skip = new Set<bigint>();
  const now = BigInt(Math.floor(Date.now() / 1000));
  for (const s of deployment.strategies) {
    const id = BigInt(s.id);
    const t = await readTargets(id);
    if (!t.weights.length) continue;
    const qOld = exitShare(t.dataHash);
    const x = await queuedExit(id);
    if (x.shares === 0n) {
      if (qOld !== null) { skip.add(id); console.log(`exit ${s.key}: queue settled; targets stay scaled until the next signal post, not rebalanced`); }
      continue;
    }
    if (x.nav === 0n) continue;
    const book = (await pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [id] })) as bigint;
    const need = (x.usdc * (10_000n + MARGIN_BPS)) / 10_000n + 1n;
    const usdcW = t.weights[t.weights.length - 1];
    const afterRebalance = (usdcW * x.nav) / ONE / 10n ** 12n;
    const willHold = book < afterRebalance ? book : afterRebalance;
    const usd = (v: bigint) => `$${Number(formatUnits(v, 6)).toFixed(2)}`;
    if (need <= willHold) continue;
    let q = (need * 10n ** 12n * ONE) / x.nav;
    if (q > ONE) q = ONE;
    if (qOld !== null && q <= qOld) { console.log(`exit ${s.key}: queued ${usd(x.usdc)}; targets already scaled for ${formatUnits(qOld, 16)}%`); continue; }
    // base = the signal post these targets came from (undo an earlier scaling)
    let base: Pick<Targets, "weights" | "partners" | "partnerWeights"> = t;
    if (qOld !== null) {
      if (qOld >= ONE) continue; // already all USDC
      base = scaleTargets(t, ONE, ONE - qOld);
    }
    const stale = now - t.updatedAt > maxTargetAge;
    const shared = (await otherNav(id)) > ONE; // the other vault holds more than $1 of this index
    if (shared && (stale || qOld !== null)) { console.log(`exit ${s.key}: queued ${usd(x.usdc)}; the other vault holds this index and its targets are ${stale ? "stale" : "already scaled"}; waiting for the next signal post`); continue; }
    if (stale && q < ONE) { console.log(`exit ${s.key}: queued ${usd(x.usdc)} but the signal targets are stale; waiting for the next signal post`); continue; }
    const next = scaleTargets(base, ONE - q, ONE);
    const tag = keccak256(toHex(JSON.stringify({ base: t.dataHash, q: q.toString(), shares: x.shares.toString(), nav: x.nav.toString() })));
    const dataHash = concatHex([MARK, padHex(toHex(q), { size: 8 }), `0x${tag.slice(2, 42)}`]) as Hex;
    console.log(`exit ${s.key}: queued redemptions ${usd(x.usdc)} (${formatUnits(x.shares, 18)} of ${formatUnits(x.supply, 18)} shares), USDC book ${usd(book)}, after a rebalance ${usd(afterRebalance)}; posting targets with ${formatUnits(q, 16)}% in USDC for the leavers`);
    if (dryRun) continue;
    const hash = await send(C.VirarSignalOracle, encodeFunctionData({ abi: oracleAbi, functionName: "postTargets", args: [id, next.weights, next.partners, next.partnerWeights, dataHash] }));
    console.log(`exit ${s.key}: posted ${hash}${shared ? " (restored after this run's rebalance: the other vault holds this index)" : ""}`);
    if (shared) restore.push({ id, key: s.key, weights: t.weights, partners: t.partners, partnerWeights: t.partnerWeights, dataHash: t.dataHash });
  }
  return skip;
}

/** Posts the base targets back for every index scaled only for this run. */
export async function restoreTargets(restore: Restore[]) {
  for (const r of restore) {
    const hash = await send(C.VirarSignalOracle, encodeFunctionData({ abi: oracleAbi, functionName: "postTargets", args: [r.id, r.weights, r.partners, r.partnerWeights, r.dataHash] }));
    console.log(`exit ${r.key}: base targets restored: ${hash}`);
  }
}

/** Settles every index queue that can settle now (simulated first; the vault stops at the first request it cannot
 * pay yet, so a simulation that settles nothing is not sent). */
export async function settleQueues(dryRun: boolean, account: Address) {
  for (const s of deployment.strategies) {
    const id = BigInt(s.id);
    const [head, len] = (await Promise.all([
      pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "queueHead", args: [id] }),
      pub.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "queueLength", args: [id] }),
    ])) as [bigint, bigint];
    if (len <= head) continue;
    try {
      const sim = await pub.simulateContract({ address: C.VirarVault, abi: vaultAbi, functionName: "settle", args: [id, len - head], account });
      if (sim.result === 0n) { console.log(`settle ${s.key}: ${len - head} queued, none can settle yet`); continue; }
      if (dryRun) { console.log(`settle ${s.key}: would settle ${sim.result} of ${len - head}`); continue; }
      const hash = await send(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "settle", args: [id, len - head] }));
      console.log(`settle ${s.key}: settled ${sim.result} of ${len - head}: ${hash}`);
    } catch (e: any) {
      const named = e.walk?.((x: any) => x?.data?.errorName)?.data;
      console.log(`settle ${s.key}: not yet (${named?.errorName ?? e.shortMessage ?? e.message})`);
    }
  }
}

if (process.argv[1]?.endsWith("exits.ts")) {
  exitTargets(flag("--dry-run"), 4n * 86400n).then(() => undefined).catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
}
