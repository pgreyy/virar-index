// Daily snapshots of NAV per share and TVL for every index, plus the Chainlink prices the vault uses, stored as one
// private JSON file in Vercel Blob. Written by the daily cron (/api/snapshot); read by /api/state and /api/snapshots.
import { get, put } from "@vercel/blob";
import { formatUnits } from "viem";
import { STOCK_TOKENS } from "../../../../engine/src/addresses.js";
import deployment from "../../../../deployments/base.json";
import { C, CBBTC, START_BLOCK, WETH, vaultAbi } from "../contracts";
import { client } from "./rpc";

export type Snapshot = {
  date: string; // UTC date, YYYY-MM-DD
  block: number;
  ts: number;
  prices: Record<string, number | null>; // Chainlink USD prices via VirarVault.priceOf: the 8 stocks, ETH (WETH), BTC (cbBTC)
  indexes: { id: number; key: string; nav: number; tvl: number }[]; // nav = NAV per share, tvl = index NAV in USD
};

const PATH = "snapshots/v1.json";
export const LAUNCH_DATE = "2026-11-30";
const SNAPSHOT_UTC = { h: 21, m: 30 }; // after the US close
const BLOCK_SECONDS = 2;

export async function readSnapshots(): Promise<Snapshot[]> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return [];
  try {
    const r = await get(PATH, { access: "private", useCache: false });
    if (!r) return [];
    const text = await new Response(r.stream).text();
    const rows = JSON.parse(text) as Snapshot[];
    return rows.sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

async function writeSnapshots(rows: Snapshot[]) {
  await put(PATH, JSON.stringify(rows), {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json", cacheControlMaxAge: 60,
  });
}

const e18 = (x: bigint) => Number(formatUnits(x, 18));

/** Reads one snapshot at `block` (historical state works on the Base RPC). */
async function snapshotAt(date: string, block: bigint, ts: number): Promise<Snapshot> {
  const pc = client();
  const tokens: [string, `0x${string}`][] = [...Object.entries(STOCK_TOKENS), ["ETH", WETH], ["BTC", CBBTC]] as [string, `0x${string}`][];
  const prices: Snapshot["prices"] = {};
  await Promise.all(tokens.map(async ([sym, t]) => {
    try {
      prices[sym] = e18(await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "priceOf", args: [t], blockNumber: block }));
    } catch {
      prices[sym] = null;
    }
  }));
  const indexes = await Promise.all(deployment.strategies.map(async (s) => {
    const id = BigInt(s.id);
    const [nav, tvl] = await Promise.all([
      pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [id], blockNumber: block }),
      pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "nav", args: [id], blockNumber: block }),
    ]);
    return { id: s.id, key: s.key, nav: e18(nav), tvl: e18(tvl) };
  }));
  return { date, block: Number(block), ts, prices, indexes };
}

const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Stores the snapshot for today (at the current block) or, with backfill, one per UTC day from launch to today at
 * 21:30 UTC (the current block for a day whose 21:30 has not come yet). Existing dates are replaced.
 */
export async function takeSnapshots(backfill: boolean): Promise<Snapshot[]> {
  const pc = client();
  const head = await pc.getBlock();
  const headTs = Number(head.timestamp);
  const now = new Date(headTs * 1000);
  const dates: string[] = [];
  if (backfill) {
    for (let d = new Date(`${LAUNCH_DATE}T00:00:00Z`); day(d) <= day(now); d.setUTCDate(d.getUTCDate() + 1)) dates.push(day(d));
  } else {
    dates.push(day(now));
  }
  const fresh: Snapshot[] = [];
  for (const date of dates) {
    const target = Date.parse(`${date}T${String(SNAPSHOT_UTC.h).padStart(2, "0")}:${String(SNAPSHOT_UTC.m).padStart(2, "0")}:00Z`) / 1000;
    const ts = Math.min(target, headTs);
    const block = head.number - BigInt(Math.ceil((headTs - ts) / BLOCK_SECONDS));
    if (block < START_BLOCK) continue;
    fresh.push(await snapshotAt(date, block, ts));
  }
  const rows = new Map((await readSnapshots()).map((r) => [r.date, r]));
  for (const r of fresh) rows.set(r.date, r);
  const all = [...rows.values()].sort((a, b) => a.date.localeCompare(b.date));
  await writeSnapshots(all);
  return fresh;
}

/** NAV per share of `id` on the latest snapshot dated on or before `daysAgo` days before today, or null. */
export function navDaysAgo(rows: Snapshot[], id: number, daysAgo: number): number | null {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  const target = day(d);
  const row = [...rows].reverse().find((r) => r.date <= target);
  return row?.indexes.find((x) => x.id === id)?.nav ?? null;
}
