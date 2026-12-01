// Engine half of /api/state: rebuilds the market history (Tiingo + Coinbase) and runs every deployed index through the
// same simulator and settings as the daily signal job (engine/keeper/run.ts). Cached for one hour.
import { unstable_cache } from "next/cache";
import { liveMarket } from "../../../../engine/src/market.js";
import { runDeployed } from "../../../../engine/keeper/run.js";
import type { Market } from "../../../../engine/backtest/sim.js";
import type { Numeraire } from "../../../../engine/backtest/config.js";
import cfg from "../../../../deployments/config.base.json";
import deployment from "../../../../deployments/base.json";
import costCurve from "../../../../engine/keeper/cost-curve.json";

export type RatioStat = { votes: (1 | -1)[]; deltas: number[]; flipPct: number };
export type EngineSlot = {
  stock: string;
  partner: "ETH" | "BTC" | "USDC";
  score: number;
  share: number;
  weight: number;
  riskShare: number;
  pendingDays: number;
  daysHeld: number;
  ratio: Record<"ETH" | "BTC" | "USDC", RatioStat>; // votes, R changes and distance to flip against each possible rival
};
export type EngineIndex = { id: number; key: string; horizons: number[]; slots: EngineSlot[] };
export type EngineState = {
  lastDate: string;
  indexes: EngineIndex[];
  partnerScores: { ETH: number; BTC: number };
  partnerScoreHistory: { date: string; ETH: number; BTC: number }[]; // last 90 sessions, Flagship horizons
  partnerSwitches: { date: string; stock: string; from: string; to: string }[];
};

const NAME: Record<Numeraire, "ETH" | "BTC" | "USDC"> = { ETH: "ETH", BTC: "BTC", USD: "USDC" };

/** Votes of R = stock / rival over each horizon (a change of exactly 0 votes +1), the change of R, and the smallest
 *  move of today's R that would flip one vote (R falls below, or rises to, its value h sessions ago). */
function ratioStat(m: Market, stock: string, rival: Numeraire, horizons: number[]): RatioStat {
  const t = m.dates.length - 1;
  const px = (m.px as Record<string, number[]>)[stock];
  const r = (i: number) => px[i] / (rival === "USD" ? 1 : (m.px as Record<string, number[]>)[rival][i]);
  const deltas = horizons.map((h) => r(t) / r(t - h) - 1);
  const votes = deltas.map((d) => (d >= 0 ? 1 : -1)) as (1 | -1)[];
  const moves = horizons.map((h) => r(t - h) / r(t) - 1);
  const flipPct = moves.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
  return { votes, deltas, flipPct };
}

async function compute(): Promise<EngineState> {
  const { m } = await liveMarket();
  const t = m.dates.length - 1;
  const curves = (costCurve as any).curves;
  const indexes: EngineIndex[] = [];
  let switches: EngineState["partnerSwitches"] = [];
  let flagshipHorizons = [21, 63, 252];
  for (const d of deployment.strategies) {
    const s = (cfg as any).strategies[d.id];
    const { spec, params, r } = runDeployed(s, curves, d.tvlCapUsd, m);
    const slots: EngineSlot[] = r.final.map((f, i) => {
      const stock = spec.slots[i].stock;
      const sinceIdx = m.dates.indexOf(f.partnerSince);
      return {
        stock,
        partner: NAME[f.partner],
        score: f.score,
        share: f.share,
        weight: f.weight,
        riskShare: f.riskShare,
        pendingDays: f.pendingDays,
        daysHeld: sinceIdx >= 0 ? t - sinceIdx : 0,
        ratio: {
          ETH: ratioStat(m, stock, "ETH", params.horizons),
          BTC: ratioStat(m, stock, "BTC", params.horizons),
          USDC: ratioStat(m, stock, "USD", params.horizons),
        },
      };
    });
    indexes.push({ id: d.id, key: d.key, horizons: params.horizons, slots });
    if (s.dynamicPartners) {
      flagshipHorizons = params.horizons;
      switches = r.partnerSwitchLog.slice(-10).reverse().map((x) => ({ date: x.date, stock: x.stock, from: NAME[x.from], to: NAME[x.to] }));
    }
  }
  // partner votes vs USD on the Flagship horizons (USDC scores 0)
  const score = (a: "ETH" | "BTC", i = t) => flagshipHorizons.reduce((acc, h) => acc + (m.px[a][i] / m.px[a][i - h] >= 1 ? 1 : -1), 0);
  const partnerScoreHistory = [];
  for (let i = Math.max(Math.max(...flagshipHorizons), t - 89); i <= t; i++) partnerScoreHistory.push({ date: m.dates[i], ETH: score("ETH", i), BTC: score("BTC", i) });
  return { lastDate: m.dates[t], indexes, partnerScores: { ETH: score("ETH"), BTC: score("BTC") }, partnerScoreHistory, partnerSwitches: switches };
}

// One hour: the inputs are daily closes, and every refresh costs 8 Tiingo requests from the same free quota
// (50 an hour) the daily signal job needs.
export const engineState = unstable_cache(compute, ["virar-engine-state-v2"], { revalidate: 3600 });
