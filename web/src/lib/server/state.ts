// Assembles GET /api/state: onchain reads (vault, oracle, registry, adapter, Aave) on every call, merged with the
// cached engine state (votes, R changes, partner scores, days held, distance to flip, switch log).
import { createPublicClient, formatUnits, http } from "viem";
import { base } from "viem/chains";
import { isSessionOpen, isUsMarketOpen } from "../../../../engine/src/session.js";
import deployment from "../../../../deployments/base.json";
import { AAVE_POOL, C, START_BLOCK, USDC, aaveAbi, adapterAbi, INDEX_NAMES, oracleAbi, registryAbi, vaultAbi } from "../contracts";
import type { IndexState, ProtocolState, Rival, SlotState } from "../types";
import { engineState } from "./engine";

export const rpcUrl = () => process.env.BASE_RPC_URL || "https://mainnet.base.org";
export const client = () =>
  createPublicClient({ chain: base, transport: http(rpcUrl(), { retryCount: 2, timeout: 20_000 }), batch: { multicall: true } });

const BLOCKS_PER_DAY = 43_200n; // Base: 2 s blocks
const RIVAL_CODE: Rival[] = ["USDC", "ETH", "BTC"];
const e18 = (x: bigint) => Number(formatUnits(x, 18));

/** Next weekday 23:30 UTC (the daily signal job's schedule). */
function nextSignal(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 30));
  while (d <= now || d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

const snapPct = (bps: number): SlotState["stockPct"] => {
  const opts = [0, 33, 67, 100] as const;
  return opts.reduce((a, b) => (Math.abs(b - bps / 100) < Math.abs(a - bps / 100) ? b : a));
};
const PCT_SCORE: Record<number, SlotState["score"]> = { 0: -3, 33: -1, 67: 1, 100: 3 };

export async function protocolState(): Promise<ProtocolState> {
  const pc = client();
  const [eng, head] = await Promise.all([engineState(), pc.getBlockNumber()]);
  const ids = deployment.strategies.map((s) => BigInt(s.id));

  const [instantWindow, exitFeeBps, offHoursFeeBps, availableUsdc, globalCap, totalNav, parked, liquidBps, reserve] = await Promise.all([
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "instantWindow" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "exitFeeBps" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "offHoursFeeBps" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "availableUsdc" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "globalCap" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "totalNav" }),
    pc.readContract({ address: C.VirarYieldAdapter, abi: adapterAbi, functionName: "parked", args: [USDC] }),
    pc.readContract({ address: C.VirarYieldAdapter, abi: adapterAbi, functionName: "liquidBps" }),
    pc.readContract({ address: AAVE_POOL, abi: aaveAbi, functionName: "getReserveData", args: [USDC] }),
  ]);
  // Aave rates are per-second-compounded APRs in ray (1e27)
  const apr = Number(reserve.currentLiquidityRate) / 1e27;
  const aaveUsdcApy = Math.pow(1 + apr / 31_536_000, 31_536_000) - 1;

  const navAt = async (id: bigint, blocksAgo: bigint): Promise<number | null> => {
    const block = head - blocksAgo;
    if (block < START_BLOCK) return null;
    try {
      return e18(await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [id], blockNumber: block }));
    } catch {
      return null;
    }
  };

  const indexes: IndexState[] = await Promise.all(
    ids.map(async (id) => {
      const d = deployment.strategies[Number(id)];
      const e = eng.indexes.find((x) => x.id === Number(id))!;
      const [spec, nav, navPs, cap, live, posted, book] = await Promise.all([
        pc.readContract({ address: C.VirarStrategyRegistry, abi: registryAbi, functionName: "spec", args: [id] }),
        pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "nav", args: [id] }),
        pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [id] }),
        pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "tvlCap", args: [id] }),
        pc.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "feedsLive", args: [id] }),
        pc.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "lastUpdate", args: [id] }),
        pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [id] }),
      ]);
      const regimes = await Promise.all(
        e.slots.map((_, i) =>
          pc.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "regime", args: [id, BigInt(i)] }).catch(() => null),
        ),
      );
      const slots: SlotState[] = e.slots.map((es, i) => {
        const rg = regimes[i];
        const rival: Rival = rg ? RIVAL_CODE[rg[1]] : es.partner;
        const stockPct = rg ? snapPct(Number(rg[3])) : snapPct(es.share * 10_000);
        const st = es.ratio[rival];
        return {
          stock: es.stock,
          rival,
          rivalDaysHeld: es.daysHeld,
          votes: st.votes as SlotState["votes"],
          score: PCT_SCORE[stockPct],
          stockPct,
          ratioDelta: { d21: st.deltas[0], d63: st.deltas[1], d252: st.deltas[2] },
          horizons: e.horizons as SlotState["horizons"],
          weight: rg ? e18(rg[0] + rg[2]) : es.weight,
          riskShare: es.riskShare,
          distToFlip: { pct: st.flipPct, pendingDays: rival === es.partner ? es.pendingDays : 0 },
        };
      });
      const [ret7, ret30] = await Promise.all([navAt(id, 7n * BLOCKS_PER_DAY), navAt(id, 30n * BLOCKS_PER_DAY)]);
      const ps = e18(navPs);
      return {
        id: Number(id),
        key: d.key,
        name: INDEX_NAMES[d.key] ?? spec.name,
        setting: d.variant === "V3" ? "HIGH_OCTANE" : "STEADY",
        dynamicPartners: spec.dynamicPartners,
        volTarget: spec.volTargetBps / 1e4,
        feeBps: spec.feeBps,
        navPerShare: ps,
        tvl: e18(nav),
        cap: e18(cap),
        ret7d: ret7 ? ps / ret7 - 1 : null,
        ret30d: ret30 ? ps / ret30 - 1 : null,
        targetsPostedAt: Number(posted) || null,
        usdcWeight: regimes.every(Boolean)
          ? Math.max(0, 1 - regimes.reduce((a, rg, i) => a + e18(rg![0]) + (slots[i].rival === "USDC" ? 0 : e18(rg![2])), 0))
          : 0,
        usdcBook: Number(formatUnits(book, 6)),
        slots,
        _live: live,
      } as IndexState & { _live: boolean };
    }),
  );

  const flagship = indexes.find((x) => x.dynamicPartners);
  const exposure = { ETH: 0, BTC: 0 };
  if (flagship) {
    for (const s of flagship.slots) if (s.rival !== "USDC") exposure[s.rival] += s.weight * (1 - s.stockPct / 100);
  }
  const win = instantWindow === 1 ? "TWENTY_FOUR_FIVE" : "US_SESSION";
  const now = new Date();
  const feedsFresh = indexes.every((x) => (x as IndexState & { _live: boolean })._live);
  for (const x of indexes) delete (x as Partial<IndexState & { _live: boolean }>)._live;

  return {
    asOf: now.toISOString(),
    engineDate: eng.lastDate,
    window: win,
    windowOpen: win === "US_SESSION" ? isUsMarketOpen(now) : isSessionOpen(now),
    feedsFresh,
    // A rebalance refused by the basis gate reverts and leaves no onchain trace, so this cannot be read yet.
    basisGuard: false,
    nextSignalUtc: nextSignal(now),
    aaveUsdcApy,
    partnerScores: { ...eng.partnerScores, USDC: 0 },
    partnerExposure: exposure,
    partnerSwitches: eng.partnerSwitches,
    indexes,
    vault: {
      totalTvl: e18(totalNav),
      globalCap: e18(globalCap),
      exitFeeBps: Number(exitFeeBps),
      offHoursFeeBps: Number(offHoursFeeBps),
      instantUsdc: Number(formatUnits(availableUsdc, 6)),
      parkedUsdc: Number(formatUnits(parked, 6)),
      liquidBps: Number(liquidBps),
    },
  };
}
