// Strategy simulator implementing blueprint section 3 on daily closes.
// Timing: the check runs on day t's close using prices up to t and covariance up to t-1; trades fill at t's close
// with modelled costs; the new holdings earn returns from t to t+1.
import { TICKERS, type Ticker } from "../src/addresses.js";
import { type Numeraire, type Params, type StrategySpec } from "./config.js";
import type { Asset } from "./costs.js";

/** Cost of trading `frac` of NAV in `asset`, returned as a fraction of NAV. */
export type CostFn = (asset: Asset, frac: number) => number;

export interface Market {
  dates: string[];
  px: Record<Asset, number[]>; // aligned to dates; ETH/BTC are Coinbase UTC closes on the same date
}

export interface Flip { date: string; slot: string; from: number; to: number; score: number }
export interface SimResult {
  dates: string[];
  nav: number[];
  flips: Flip[];
  blocked: number; // flip attempts skipped by the cost gate
  blockedReweight: number; // slot re-weights skipped by the cost gate
  tradedOneSided: number; // sum of one-sided traded notional / NAV
  costPaid: number; // sum of cost / NAV
  reweights: number;
  lastLegs: number[]; // allocation right after the last trade: [stock_0, partnerLeg_0, ..., usdcBuffer], fractions of NAV
  lastPartners: Numeraire[]; // partner of each slot at the last trade
  partnerSwitches: number;
  partnerSwitchDates: string[];
  lastTradeDate: string;
  tradedDaily: number[]; // one-sided traded notional / NAV, per day
  costDaily: number[]; // cost / NAV, per day
  final: {
    slot: string; label: string; partner: Numeraire; score: number; share: number; weight: number;
    riskShare: number; // share of the index's risk from this slot at the final weights (ERC contribution)
    pendingScore: number | null; // raw score waiting for confirmation, if any
    pendingDays: number; // sessions until that score could act (confirmation and cooldown), 0 if none
    partnerSince: string; // date the current partner was set
  }[];
  partnerSwitchLog: { date: string; stock: Ticker; from: Numeraire; to: Numeraire }[];
  bufferFinal: number;
}

const ASSETS: Asset[] = [...TICKERS, "ETH", "BTC"];
const idx = (a: Asset) => ASSETS.indexOf(a);
const slotName = (s: { stock: Ticker; num: Numeraire }) => `${s.stock}c/${s.num === "BTC" ? "cbBTC" : s.num === "USD" ? "USDC" : "ETH"}`;
const partnerName = (p: Numeraire) => (p === "BTC" ? "BTC" : p === "USD" ? "USDC" : "ETH");
/** Pair label with the majority asset first, e.g. "BTC/GOOGL" when cbBTC holds most of the slot. */
export const pairLabel = (stock: Ticker, p: Numeraire, share: number) => (share >= 0.5 ? `${stock}/${partnerName(p)}` : `${partnerName(p)}/${stock}`);

function scoreAt(ratio: number[], t: number, horizons: number[]): number {
  let sc = 0;
  for (const h of horizons) sc += Math.log(ratio[t]) - Math.log(ratio[t - h]) >= 0 ? 1 : -1;
  return sc;
}

/** Equal risk contribution by cyclical coordinate descent; inverse vol fallback. */
export function erc(cov: number[][]): number[] {
  const n = cov.length;
  if (n === 1) return [1];
  const b = 1 / n;
  let x = cov.map((r, i) => 1 / Math.sqrt(r[i]));
  for (let it = 0; it < 500; it++) {
    let maxChange = 0;
    for (let i = 0; i < n; i++) {
      let c = 0;
      for (let j = 0; j < n; j++) if (j !== i) c += cov[i][j] * x[j];
      const xi = (-c + Math.sqrt(c * c + 4 * cov[i][i] * b)) / (2 * cov[i][i]);
      maxChange = Math.max(maxChange, Math.abs(xi - x[i]));
      x[i] = xi;
    }
    if (maxChange < 1e-10) break;
  }
  const sum = x.reduce((a, v) => a + v, 0);
  if (!isFinite(sum) || sum <= 0) {
    const iv = cov.map((r, i) => 1 / Math.sqrt(r[i]));
    const s2 = iv.reduce((a, v) => a + v, 0);
    return iv.map((v) => v / s2);
  }
  return x.map((v) => v / sum);
}

/** Clip to [lo, hi] and spread the remainder over unclipped slots pro rata. */
function capWeights(w: number[], lo: number, hi: number): number[] {
  if (w.length * hi < 1 || w.length * lo > 1) return w; // infeasible (single-slot strategy): no slot caps
  let out = [...w];
  const fixed = new Array(w.length).fill(false);
  for (let it = 0; it < 50; it++) {
    let changed = false;
    for (let i = 0; i < out.length; i++) {
      if (fixed[i]) continue;
      if (out[i] > hi) { out[i] = hi; fixed[i] = true; changed = true; }
      else if (out[i] < lo) { out[i] = lo; fixed[i] = true; changed = true; }
    }
    const fixedSum = out.reduce((a, v, i) => a + (fixed[i] ? v : 0), 0);
    const freeSum = out.reduce((a, v, i) => a + (fixed[i] ? 0 : v), 0);
    if (freeSum > 0) out = out.map((v, i) => (fixed[i] ? v : (v * (1 - fixedSum)) / freeSum));
    if (!changed) break;
  }
  return out;
}

/**
 * Partner preference order for one slot: higher score vs USD first (USDC scores 0). Ties (in practice WETH vs cbBTC)
 * keep the slot's current partner; otherwise the higher 3-month return wins.
 */
export function rankPartners(scores: Record<Numeraire, number>, current: Numeraire | null, ret3m: Record<Numeraire, number>): Numeraire[] {
  return (["USD", "ETH", "BTC"] as Numeraire[]).slice().sort((a, b) => {
    if (scores[b] !== scores[a]) return scores[b] - scores[a];
    if (a === current) return -1;
    if (b === current) return 1;
    return ret3m[b] - ret3m[a];
  });
}

export function simulate(spec: StrategySpec, m: Market, P: Params, costFn: CostFn): SimResult {
  const T = m.dates.length;
  const n = spec.slots.length;
  const delta = P.ewmaCom / (P.ewmaCom + 1);
  const start = Math.max(...P.horizons);

  // partners: fixed from the spec, or chosen daily (dual momentum) when P.dynamicPartners
  let partner: Numeraire[] = spec.slots.map((s) => s.num);
  const pxOf = (p: Numeraire, t: number) => (p === "USD" ? 1 : m.px[p][t]);
  /** stock-vs-partner votes on the ratio stock / partner */
  const pairScore = (i: number, p: Numeraire, t: number) => {
    let sc = 0;
    const st = m.px[spec.slots[i].stock];
    for (const h of P.horizons) sc += Math.log(st[t] / pxOf(p, t)) - Math.log(st[t - h] / pxOf(p, t - h)) >= 0 ? 1 : -1;
    return sc;
  };
  /** partner votes vs USD (USDC scores 0) */
  const partnerScore = (p: Numeraire, t: number) => {
    if (p === "USD") return 0;
    let sc = 0;
    for (const h of P.horizons) sc += Math.log(m.px[p][t]) - Math.log(m.px[p][t - h]) >= 0 ? 1 : -1;
    return sc;
  };
  const ranking = (t: number, current: Numeraire | null): Numeraire[] => {
    const scores = { USD: 0, ETH: partnerScore("ETH", t), BTC: partnerScore("BTC", t) } as Record<Numeraire, number>;
    const ret3m = { USD: 0, ETH: m.px.ETH[t] / m.px.ETH[t - 63] - 1, BTC: m.px.BTC[t] / m.px.BTC[t - 63] - 1 } as Record<Numeraire, number>;
    return rankPartners(scores, current, ret3m);
  };
  const partnerPending: (Numeraire | null)[] = new Array(n).fill(null);
  const partnerCount = new Array(n).fill(0);
  let partnerSwitches = 0;
  const partnerSwitchDates: string[] = [];
  const partnerSwitchLog: { date: string; stock: Ticker; from: Numeraire; to: Numeraire }[] = [];
  const partnerSinceIdx: number[] = new Array(n).fill(start);

  // EWMA mean and covariance of daily asset returns (stocks, ETH, BTC)
  const k = ASSETS.length;
  let mean = new Array(k).fill(0);
  let cov = Array.from({ length: k }, () => new Array(k).fill(0));
  const assetRet = (t: number) => ASSETS.map((a) => m.px[a][t] / m.px[a][t - 1] - 1);
  const updateCov = (r: number[]) => {
    mean = mean.map((mu, i) => delta * mu + (1 - delta) * r[i]);
    const d = r.map((v, i) => v - mean[i]);
    for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) cov[i][j] = delta * cov[i][j] + (1 - delta) * d[i] * d[j];
  };
  for (let t = 1; t < start; t++) updateCov(assetRet(t));

  // slot covariance for current shares: slot return = s * r_stock + (1 - s) * r_num (USD leg has zero variance)
  const slotCov = (shares: number[]) => {
    const B = spec.slots.map((s, i) => {
      const row = new Array(k).fill(0);
      row[idx(s.stock)] = shares[i];
      if (partner[i] !== "USD") row[idx(partner[i] as Asset)] = 1 - shares[i];
      return row;
    });
    return B.map((bi, i) => B.map((bj) => {
      let v = 0;
      for (let a = 0; a < k; a++) { if (!bi[a]) continue; for (let c = 0; c < k; c++) if (bj[c]) v += bi[a] * cov[a][c] * bj[c]; }
      return v * P.annualization;
    }).map((v, j) => (i === j ? Math.max(v, P.varianceFloor) : v)));
  };

  // state
  const shares = new Array(n).fill(0);
  const active = new Array(n).fill(0);
  const pending = new Array(n).fill(null as number | null);
  const pendingCount = new Array(n).fill(0);
  const lastChange = new Array(n).fill(-Infinity);
  let stk = new Array(n).fill(0), num = new Array(n).fill(0), buf = 0;
  let targetW = new Array(n).fill(0);
  let lastReweight = -Infinity;

  const nav: number[] = [], dates: string[] = [], flips: Flip[] = [];
  const tradedDaily: number[] = [], costDaily: number[] = [];
  let lastLegs: number[] = [], lastPartners: Numeraire[] = [], lastTradeDate = "", curDate = "";
  let dayTraded = 0, dayCost = 0;
  let blocked = 0, blockedReweight = 0, traded = 0, costPaid = 0, reweights = 0;
  const total = () => stk.reduce((a, v) => a + v, 0) + num.reduce((a, v) => a + v, 0) + buf;

  const legCost = (asset: Asset, usdFrac: number) => {
    return costFn(asset, usdFrac);
  };

  /** Net trades per asset between current and new holdings; charge costs; return the cost fraction of NAV. */
  const execute = (nStk: number[], nNum: number[], nBuf: number, charge: boolean, nPartner: Numeraire[] = partner) => {
    const V = total();
    const delta: Partial<Record<Asset, number>> = {};
    spec.slots.forEach((s, i) => {
      delta[s.stock] = (delta[s.stock] ?? 0) + nStk[i] - stk[i];
      if (partner[i] !== "USD") delta[partner[i] as Asset] = (delta[partner[i] as Asset] ?? 0) - num[i];
      if (nPartner[i] !== "USD") delta[nPartner[i] as Asset] = (delta[nPartner[i] as Asset] ?? 0) + nNum[i];
    });
    partner = [...nPartner];
    let cost = 0, gross = 0;
    for (const [a, d] of Object.entries(delta) as [Asset, number][]) {
      const f = Math.abs(d) / V;
      gross += f;
      if (charge) cost += legCost(a, f);
    }
    stk = nStk; num = nNum; buf = nBuf;
    { const V2 = total(); lastLegs = [...spec.slots.flatMap((_, i) => [stk[i] / V2, num[i] / V2]), buf / V2]; lastPartners = [...partner]; lastTradeDate = curDate; }
    if (charge) {
      const keep = 1 - cost;
      stk = stk.map((v) => v * keep); num = num.map((v) => v * keep); buf *= keep;
      traded += gross; costPaid += cost; dayTraded += gross; dayCost += cost;
    }
  };

  /** Cap each numeraire's share of NAV; excess goes to the USDC buffer. Works on value arrays. */
  const applyNumCaps = (nStk: number[], nNum: number[], nBuf: number, nPartner: Numeraire[] = partner) => {
    const V = nStk.reduce((a, v) => a + v, 0) + nNum.reduce((a, v) => a + v, 0) + nBuf;
    const out = [...nNum];
    for (const [coin, cap] of Object.entries(P.numeraireCap)) {
      const ids = spec.slots.map((_, i) => (nPartner[i] === coin ? i : -1)).filter((i) => i >= 0);
      const exp = ids.reduce((a, i) => a + out[i], 0) / V;
      if (exp > cap) {
        const f = cap / exp;
        for (const i of ids) { nBuf += out[i] * (1 - f); out[i] *= f; }
      }
    }
    return { nNum: out, nBuf };
  };

  const fullTarget = () => {
    const C = slotCov(shares);
    let w = capWeights(erc(C), P.slotMin, P.slotMax);
    let pv = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) pv += w[i] * C[i][j] * w[j];
    const scale = Math.min(1, P.volTarget / Math.sqrt(pv));
    w = w.map((v) => v * scale);

    const V = total();
    const nStk = w.map((wi, i) => wi * shares[i] * V);
    const nNum0 = w.map((wi, i) => wi * (1 - shares[i]) * V);
    const nBuf0 = V - w.reduce((a, v) => a + v, 0) * V;
    const { nNum, nBuf } = applyNumCaps(nStk, nNum0, nBuf0);
    targetW = nStk.map((v, i) => (v + nNum[i]) / V); // drift is measured against post-cap slot weights
    return { nStk, nNum, nBuf };
  };

  /**
   * Dual momentum partner choice (runs before the stock signal each day):
   * preferred partner = best of WETH / cbBTC / USDC by votes vs USD (USDC = 0); a slot switches only when the
   * preferred partner leads its current partner by at least 1 vote for P.partnerHoldDays checks in a row. Then, if the
   * ETH or BTC cap would be breached, the slots with the weakest stock-vs-partner score move to their next-best partner.
   * A switched slot takes the new pair's score at once. On the first day partners are set without waiting.
   */
  const choosePartners = (t: number) => {
    const nPartner = [...partner];
    const first = t === start;
    for (let i = 0; i < n; i++) {
      const best = ranking(t, first ? null : partner[i])[0];
      if (first) { nPartner[i] = best; continue; }
      if (best !== partner[i] && partnerScore(best, t) - partnerScore(partner[i], t) >= 1) {
        if (partnerPending[i] === best) partnerCount[i]++;
        else { partnerPending[i] = best; partnerCount[i] = 1; }
        if (partnerCount[i] >= P.partnerHoldDays) { nPartner[i] = best; partnerPending[i] = null; partnerCount[i] = 0; }
      } else { partnerPending[i] = null; partnerCount[i] = 0; }
    }
    // caps: estimate each slot's partner value with the share it would hold under that partner
    const V = first ? 1 : total();
    const slotV = spec.slots.map((_, i) => (first ? 1 / n : (stk[i] + num[i]) / V));
    const shareFor = (i: number, p: Numeraire) =>
      (p === partner[i] && !first ? shares[i] : P.shareByScore[pairScore(i, p, t)]);
    const full = new Set<Numeraire>(); // coins that hit their cap today take no more slots
    for (let guard = 0; guard < 2 * n; guard++) {
      let changed = false;
      for (const [coin, cap] of Object.entries(P.numeraireCap) as [Numeraire, number][]) {
        const ids = spec.slots.map((_, i) => i).filter((i) => nPartner[i] === coin);
        const exp = ids.reduce((a, i) => a + slotV[i] * (1 - shareFor(i, coin)), 0);
        if (exp <= cap || !ids.length) continue;
        full.add(coin);
        const weakest = ids.sort((a, b) => pairScore(a, coin, t) - pairScore(b, coin, t))[0];
        nPartner[weakest] = ranking(t, partner[weakest]).find((p) => p !== coin && !full.has(p)) ?? "USD";
        changed = true;
      }
      if (!changed) break;
    }
    if (first) { partner = nPartner; return; }
    const switched = spec.slots.map((_, i) => i).filter((i) => nPartner[i] !== partner[i]);
    if (!switched.length) return;
    const nStk = [...stk], nNum0 = [...num];
    for (const i of switched) {
      const sc = pairScore(i, nPartner[i], t);
      const sh = P.shareByScore[sc];
      const sv = stk[i] + num[i];
      nStk[i] = sv * sh; nNum0[i] = sv * (1 - sh);
      shares[i] = sh; active[i] = sc; pending[i] = null; pendingCount[i] = 0; lastChange[i] = t;
      partnerSwitches++;
      partnerSwitchDates.push(curDate);
      partnerSwitchLog.push({ date: curDate, stock: spec.slots[i].stock, from: partner[i], to: nPartner[i] });
      partnerSinceIdx[i] = t;
    }
    const { nNum, nBuf } = applyNumCaps(nStk, nNum0, buf, nPartner);
    execute(nStk, nNum, nBuf, true, nPartner);
  };

  for (let t = start; t < T; t++) {
    curDate = m.dates[t];
    // 1. mark to market from t-1 to t
    if (t > start) {
      const days = (Date.parse(m.dates[t]) - Date.parse(m.dates[t - 1])) / 86_400_000;
      const usdGrow = Math.pow(1 + P.usdcApy, days / 365);
      const cryGrow = Math.pow(1 + P.cryptoApy, days / 365);
      spec.slots.forEach((s, i) => {
        stk[i] *= m.px[s.stock][t] / m.px[s.stock][t - 1];
        num[i] *= partner[i] === "USD" ? usdGrow : (m.px[partner[i] as Asset][t] / m.px[partner[i] as Asset][t - 1]) * cryGrow;
      });
      buf *= usdGrow;
    }

    // 2. signals
    dayTraded = 0; dayCost = 0;
    if (P.dynamicPartners) choosePartners(t);
    const scores = spec.slots.map((_, i) => pairScore(i, partner[i], t));
    if (t === start) {
      for (let i = 0; i < n; i++) { active[i] = scores[i]; shares[i] = P.shareByScore[scores[i]]; }
      buf = 1; // start at NAV 1 in USDC, build the first target without charging costs
      const tg = fullTarget();
      execute(tg.nStk, tg.nNum, tg.nBuf, false);
      lastReweight = t;
    } else {
      let flipped = false;
      for (let i = 0; i < n; i++) {
        const s = scores[i];
        if (s === active[i]) { pending[i] = null; pendingCount[i] = 0; continue; }
        if (pending[i] === s) pendingCount[i]++;
        else { pending[i] = s; pendingCount[i] = 1; }
        if (pendingCount[i] < P.hysteresisChecks) continue;
        if (t - lastChange[i] < P.cooldownDays) continue;
        const newShare = P.shareByScore[s];
        const V = total();
        const slotV = stk[i] + num[i];
        const moveFrac = (Math.abs(newShare - shares[i]) * slotV) / V;
        if (moveFrac <= 0) { active[i] = s; continue; }
        const slot = spec.slots[i];
        const expCost = legCost(slot.stock, moveFrac) + (partner[i] === "USD" ? 0 : legCost(partner[i] as Asset, moveFrac));
        if (expCost / moveFrac > P.costGate) { blocked++; continue; }
        flips.push({ date: m.dates[t], slot: slotName({ stock: slot.stock, num: partner[i] }), from: shares[i], to: newShare, score: s });
        const nStk = [...stk], nNum0 = [...num];
        nStk[i] = slotV * newShare; nNum0[i] = slotV * (1 - newShare);
        shares[i] = newShare; active[i] = s; lastChange[i] = t; pending[i] = null; pendingCount[i] = 0;
        const { nNum, nBuf } = applyNumCaps(nStk, nNum0, buf);
        execute(nStk, nNum, nBuf, true);
        flipped = true;
      }
      // 3. re-weight weekly or on drift
      const V = total();
      const drift = targetW.some((w, i) => Math.abs((stk[i] + num[i]) / V - w) > P.driftPoints);
      if (t - lastReweight >= P.reweightEveryDays || drift) {
        const tg = fullTarget();
        // cost gate per slot: keep a slot as it is if its change would cost more than 0.4% of the change
        for (let i = 0; i < n; i++) {
          const s = spec.slots[i];
          const dS = Math.abs(tg.nStk[i] - stk[i]) / V;
          const dN = partner[i] === "USD" ? 0 : Math.abs(tg.nNum[i] - num[i]) / V;
          const change = Math.max(dS, dN);
          if (change < 1e-9) continue;
          const c = legCost(s.stock, dS) + (partner[i] === "USD" ? 0 : legCost(partner[i] as Asset, dN));
          if (c / change > P.costGate) {
            tg.nStk[i] = stk[i]; tg.nNum[i] = num[i];
            targetW[i] = (stk[i] + num[i]) / V;
            blockedReweight++;
          }
        }
        tg.nBuf = V - tg.nStk.reduce((a, v) => a + v, 0) - tg.nNum.reduce((a, v) => a + v, 0);
        execute(tg.nStk, tg.nNum, tg.nBuf, true);
        lastReweight = t;
        reweights++;
      }
      void flipped;
    }

    // 4. update covariance with today's return (used from t+1)
    updateCov(assetRet(t));
    nav.push(total());
    tradedDaily.push(dayTraded / 2);
    costDaily.push(dayCost);
    dates.push(m.dates[t]);
  }

  const V = total();
  const wFinal = spec.slots.map((_, i) => (stk[i] + num[i]) / V);
  const Cf = slotCov(shares);
  const Cw = wFinal.map((_, i) => wFinal.reduce((a, wj, j) => a + Cf[i][j] * wj, 0));
  const pvFinal = wFinal.reduce((a, wi, i) => a + wi * Cw[i], 0);
  const last = T - 1;
  return {
    dates, nav, flips, blocked, blockedReweight, tradedOneSided: traded / 2, costPaid, reweights, tradedDaily, costDaily, lastLegs, lastTradeDate,
    lastPartners, partnerSwitches, partnerSwitchDates,
    final: spec.slots.map((s, i) => ({ slot: slotName({ stock: s.stock, num: partner[i] }), label: pairLabel(s.stock, partner[i], shares[i]),
      partner: partner[i], score: active[i], share: shares[i], weight: (stk[i] + num[i]) / V,
      riskShare: pvFinal > 0 ? (wFinal[i] * Cw[i]) / pvFinal : 0,
      pendingScore: pending[i],
      pendingDays: pending[i] === null ? 0 : Math.max(0, P.hysteresisChecks - pendingCount[i], P.cooldownDays - (last - lastChange[i])),
      partnerSince: m.dates[partnerSinceIdx[i]] })),
    partnerSwitchLog,
    bufferFinal: buf / V,
  };
}

/** Buy and hold an equal-weight basket from the start date (no rebalancing). */
export function holdBasket(m: Market, assets: (Asset | "USD")[], from: number, usdcApy = 0.04): number[] {
  const out: number[] = [];
  for (let t = from; t < m.dates.length; t++) {
    let v = 0;
    for (const a of assets) {
      if (a === "USD") {
        const days = (Date.parse(m.dates[t]) - Date.parse(m.dates[from])) / 86_400_000;
        v += Math.pow(1 + usdcApy, days / 365);
      } else v += m.px[a][t] / m.px[a][from];
    }
    out.push(v / assets.length);
  }
  return out;
}
