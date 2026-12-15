// Portfolio of one wallet: positions (average-cost P/L), look-through holdings, pending queue requests, activity and
// its share of the Aave yield the vault has harvested. Chain state from BASE_RPC_URL (historical reads work there);
// vault events from LOGS_RPC_URL, the log-capable node the rebalance log uses.
import { createPublicClient, formatUnits, getAddress, http, type Address } from "viem";
import { base } from "viem/chains";
import { VAULT_VERSION, deployment, deploymentV1 } from "@/lib/deployment";
import { C, START_BLOCK, TOKEN_SYMBOL, USDC, erc20Abi, INDEX_NAMES, vaultAbi, vaultEventsAbi } from "../contracts";
import { requestStatus } from "../queueStatus";
import { client } from "./rpc";
import { readSnapshots } from "./snapshots";

export type Portfolio = {
  address: string;
  asOf: string;
  summary: {
    value: number; // positions (incl. shares escrowed in queued redemptions) + pending deposits + claimable USDC
    positionsValue: number;
    deposited: number; // settled deposits, USDC
    withdrawn: number; // settled redemptions, USDC
    pnl: number; // realized + unrealized, average-cost method
    pnlPct: number | null; // pnl / deposited
    realized: number;
    unrealized: number;
    yieldEarned: number; // this wallet's share of harvested Aave USDC interest
    pendingDeposits: number;
    claimable: number;
  };
  positions: {
    id: number; key: string; name: string; setting: "STEADY" | "HIGH_OCTANE";
    shares: number; escrowed: number; navPerShare: number; value: number; cost: number; pnl: number; pnlPct: number | null;
    spark: { date: string; nav: number }[];
  }[];
  lookThrough: { asset: string; usd: number }[];
  pending: { id: number; name: string; index: number; kind: "Deposit" | "Redeem"; amount: number; unit: "USDC" | "shares"; time: number; ready: boolean; reason: string | null; vault: Address; version: 1 | 2; head: number; cancellable: boolean }[];
  activity: { kind: string; id: number | null; name: string | null; time: number; block: number; tx: string; usdc: number | null; shares: number | null; fee: number | null }[];
};

const CHUNK = 50_000n;
const e18 = (x: bigint) => Number(formatUnits(x, 18));
const u6 = (x: bigint) => Number(formatUnits(x, 6));
const nameOf = (id: number) => {
  const d = deployment.strategies[id];
  return `${INDEX_NAMES[d.key] ?? d.key} (${d.variant === "V3" ? "High Octane" : "Steady"})`;
};

let shareTokens: Address[] | null = null;
async function shares(pc: ReturnType<typeof client>) {
  if (!shareTokens) {
    shareTokens = await Promise.all(deployment.strategies.map((s) => pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "share", args: [BigInt(s.id)] })));
  }
  return shareTokens;
}

export async function portfolio(addrIn: string): Promise<Portfolio> {
  const address = getAddress(addrIn);
  const lower = address.toLowerCase();
  const pc = client();
  const logs = createPublicClient({ chain: base, transport: http(process.env.LOGS_RPC_URL || "https://base-rpc.publicnode.com", { retryCount: 2 }) });
  const ids = deployment.strategies.map((s) => s.id);
  const [tokens, head, snaps] = await Promise.all([shares(pc), logs.getBlockNumber(), readSnapshots()]);

  // ---- vault events
  const all: any[] = [];
  for (let from = START_BLOCK; from <= head; from += CHUNK) {
    const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
    all.push(...(await logs.getLogs({ address: C.VirarVault, events: vaultEventsAbi, fromBlock: from, toBlock: to })));
  }
  all.sort((a, b) => Number(a.blockNumber - b.blockNumber) || a.logIndex - b.logIndex);
  const mine = all.filter((l) => {
    const a = l.args as any;
    if (l.eventName === "Harvested") return false;
    return (a.receiver ?? "").toLowerCase() === lower || (l.eventName === "Redeem" && (a.owner ?? "").toLowerCase() === lower);
  });
  const blockTime = new Map<bigint, number>();
  const timeOf = async (b: bigint) => {
    if (!blockTime.has(b)) blockTime.set(b, Number((await pc.getBlock({ blockNumber: b })).timestamp));
    return blockTime.get(b)!;
  };
  const navBefore = async (id: bigint, b: bigint) => e18(await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [id], blockNumber: b - 1n }));

  // ---- average cost per index, activity with fees
  const book = new Map<number, { cost: number; shares: number }>();
  let deposited = 0, withdrawn = 0, realized = 0;
  const activity: Portfolio["activity"] = [];
  for (const l of mine) {
    const a = l.args as any;
    const time = await timeOf(l.blockNumber);
    const meta = { block: Number(l.blockNumber), tx: l.transactionHash as string, time };
    const id = a.id != null ? Number(a.id) : null;
    const b = id != null ? book.get(id) ?? { cost: 0, shares: 0 } : null;
    if (l.eventName === "Deposit") {
      const usdc = u6(a.assets), sh = e18(a.shares);
      const queued = (a.sender as string).toLowerCase() === C.VirarVault.toLowerCase();
      // an instant off-hours deposit pays its fee through fewer shares: fee = assets - shares x NAV/share before
      const fee = queued ? 0 : Math.max(0, usdc - sh * (await navBefore(a.id, l.blockNumber)));
      b!.cost += usdc; b!.shares += sh; deposited += usdc;
      activity.push({ kind: queued ? "Deposit (queued, settled)" : "Deposit", id, name: nameOf(id!), usdc, shares: sh, fee, ...meta });
    } else if (l.eventName === "Redeem") {
      const usdc = u6(a.assets), sh = e18(a.shares);
      const queued = (a.owner as string).toLowerCase() === C.VirarVault.toLowerCase();
      const fee = queued ? 0 : Math.max(0, sh * (await navBefore(a.id, l.blockNumber)) - usdc);
      const avg = b!.shares > 0 ? b!.cost / b!.shares : 0;
      const out = Math.min(b!.cost, avg * sh);
      realized += usdc - out; b!.cost -= out; b!.shares = Math.max(0, b!.shares - sh); withdrawn += usdc;
      activity.push({ kind: queued ? "Redeem (queued, settled)" : "Redeem", id, name: nameOf(id!), usdc, shares: sh, fee, ...meta });
    } else if (l.eventName === "DepositRequested") {
      activity.push({ kind: "Deposit request", id, name: nameOf(id!), usdc: u6(a.assets), shares: null, fee: 0, ...meta });
    } else if (l.eventName === "RedeemRequested") {
      activity.push({ kind: "Redeem request", id, name: nameOf(id!), usdc: null, shares: e18(a.shares), fee: 0, ...meta });
    } else if (l.eventName === "RequestRefunded") {
      activity.push({ kind: "Refund (cap reached)", id, name: nameOf(id!), usdc: u6(a.assets), shares: null, fee: 0, ...meta });
    } else if (l.eventName === "Claimed") {
      activity.push({ kind: "Claim", id: null, name: null, usdc: u6(a.assets), shares: null, fee: null, ...meta });
    }
    if (id != null && b) book.set(id, b);
  }

  // ---- pending queue requests (receiver = this wallet) and claimable USDC
  const pending: Portfolio["pending"] = [];
  const escrow = new Map<number, number>();
  let pendingDeposits = 0;
  // the active vault, plus vault v1 (legacy) while v2 is live: its queued redemptions (for example the first step of
  // "Move to v2" outside US hours) belong on this list too
  const vaults: { vault: Address; version: 1 | 2 }[] = [{ vault: C.VirarVault as Address, version: VAULT_VERSION }];
  if (VAULT_VERSION === 2) vaults.push({ vault: deploymentV1.contracts.VirarVault as Address, version: 1 });
  for (const { vault, version } of vaults) {
    const active = vault === C.VirarVault;
    for (const id of ids) {
      const bid = BigInt(id);
      const [qh, ql] = await Promise.all([
        pc.readContract({ address: vault, abi: vaultAbi, functionName: "queueHead", args: [bid] }),
        pc.readContract({ address: vault, abi: vaultAbi, functionName: "queueLength", args: [bid] }),
      ]);
      for (let i = qh; i < ql; i++) {
        const r = await pc.readContract({ address: vault, abi: vaultAbi, functionName: "request", args: [bid, i] });
        // v2 records the owner (who can cancel) apart from the receiver; cancelled entries stay in the queue at 0
        let owner = r.receiver, cancelled = false;
        if (version === 2) [owner, cancelled] = await pc.readContract({ address: vault, abi: vaultAbi, functionName: "requestOwner", args: [bid, i] });
        if (cancelled || (r.receiver.toLowerCase() !== lower && owner.toLowerCase() !== lower)) continue;
        // ready only when an eth_call of settle() reaches this request; otherwise the real reason
        const { ready, reason } = await requestStatus(pc, bid, i, qh, address as Address, new Date(), vault);
        const isDep = r.kind === 0;
        const amount = isDep ? u6(r.amount) : e18(r.amount);
        if (active) { if (isDep) pendingDeposits += amount; else escrow.set(id, (escrow.get(id) ?? 0) + amount); }
        pending.push({ id, name: nameOf(id), index: Number(i), kind: isDep ? "Deposit" : "Redeem", amount, unit: isDep ? "USDC" : "shares",
          time: Number(r.time), ready, reason, vault, version, head: Number(qh), cancellable: version === 2 && owner.toLowerCase() === lower });
      }
    }
  }
  const claimable = u6(await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "claimable", args: [address] }));

  // ---- positions
  const bal = await Promise.all(tokens.map((t) => pc.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [address] })));
  const supply = await Promise.all(tokens.map((t) => pc.readContract({ address: t, abi: erc20Abi, functionName: "totalSupply" })));
  const navPs = await Promise.all(ids.map((id) => pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [BigInt(id)] })));
  const positions: Portfolio["positions"] = [];
  for (const id of ids) {
    const sh = e18(bal[id]), esc = escrow.get(id) ?? 0;
    const b = book.get(id);
    if (sh + esc <= 0 && !(b && b.cost > 0)) continue; // only indexes with shares or an open cost basis
    const nav = e18(navPs[id]);
    const value = (sh + esc) * nav;
    const cost = b?.cost ?? 0;
    const d = deployment.strategies[id];
    positions.push({
      id, key: d.key, name: INDEX_NAMES[d.key] ?? d.key, setting: d.variant === "V3" ? "HIGH_OCTANE" : "STEADY",
      shares: sh, escrowed: esc, navPerShare: nav, value, cost, pnl: value - cost, pnlPct: cost > 0 ? (value - cost) / cost : null,
      spark: snaps.slice(-30).map((s) => ({ date: s.date, nav: s.indexes.find((x) => x.id === id)?.nav ?? nav })).concat([{ date: "now", nav }]),
    });
  }
  const positionsValue = positions.reduce((a, p) => a + p.value, 0);
  const unrealized = positions.reduce((a, p) => a + p.pnl, 0);

  // ---- look-through: pro-rata share of each held index's books, summed by asset (USDC book includes parked USDC)
  const sums = new Map<string, number>();
  const priceCache = new Map<string, number>(), decCache = new Map<string, number>();
  for (const p of positions) {
    const totalSh = e18(supply[p.id]);
    if (totalSh <= 0) continue;
    const frac = (p.shares + p.escrowed) / totalSh;
    const bid = BigInt(p.id);
    const assets = await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "assetsOf", args: [bid] });
    for (const t of assets) {
      const k = t.toLowerCase();
      const h = await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "holdings", args: [bid, t] });
      if (h === 0n) continue;
      if (!priceCache.has(k)) {
        const [px, dec] = await Promise.all([
          pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "priceOf", args: [t] }),
          pc.readContract({ address: t, abi: erc20Abi, functionName: "decimals" }),
        ]);
        priceCache.set(k, e18(px)); decCache.set(k, Number(dec));
      }
      const usd = Number(formatUnits(h, decCache.get(k)!)) * priceCache.get(k)! * frac;
      const sym = TOKEN_SYMBOL[k] ?? k;
      sums.set(sym, (sums.get(sym) ?? 0) + usd);
    }
    const ub = await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [bid] });
    sums.set("USDC", (sums.get("USDC") ?? 0) + Math.max(0, u6(ub)) * frac);
  }
  const lookThrough = [...sums.entries()].map(([asset, usd]) => ({ asset, usd })).filter((x) => x.usd > 0.000001).sort((a, b) => b.usd - a.usd);

  // ---- yield: each USDC harvest is split across indexes by positive USDC book; this wallet gets its share of each
  let yieldEarned = 0;
  for (const h of all.filter((l) => l.eventName === "Harvested" && (l.args as any).token.toLowerCase() === USDC.toLowerCase())) {
    const at = h.blockNumber - 1n;
    const books = await Promise.all(ids.map((id) => pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [BigInt(id)], blockNumber: at })));
    const pos = books.reduce((a, b) => a + (b > 0n ? b : 0n), 0n);
    if (pos === 0n) continue;
    for (const id of ids) {
      if (books[id] <= 0n) continue;
      const [ub, us] = await Promise.all([
        pc.readContract({ address: tokens[id], abi: erc20Abi, functionName: "balanceOf", args: [address], blockNumber: at }),
        pc.readContract({ address: tokens[id], abi: erc20Abi, functionName: "totalSupply", blockNumber: at }),
      ]);
      if (ub === 0n || us === 0n) continue;
      yieldEarned += u6((h.args as any).amount) * (Number(books[id]) / Number(pos)) * (Number(ub) / Number(us));
    }
  }

  const pnl = realized + unrealized;
  return {
    address,
    asOf: new Date().toISOString(),
    summary: {
      value: positionsValue + pendingDeposits + claimable, positionsValue, deposited, withdrawn, pnl,
      pnlPct: deposited > 0 ? pnl / deposited : null, realized, unrealized, yieldEarned, pendingDeposits, claimable,
    },
    positions,
    lookThrough,
    pending,
    activity: activity.reverse(),
  };
}
