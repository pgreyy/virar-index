// Strategy v2 backtest: pre-registered variants V1 to V3, fund sizes, in-sample / out-of-sample split.
// Writes _private/BACKTEST_V2.md, _private/charts/*.html and engine/backtest/results.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { TICKERS } from "../src/addresses.js";
import { BASE, FUND_SIZES, PERIODS, STRATEGIES, VARIANTS } from "./config.js";
import { costAt, loadCurves, type Asset } from "./costs.js";
import { load } from "./fetch.js";
import { holdBasket, simulate, type Market, type SimResult } from "./sim.js";
import { chartHtml } from "./chart.js";

const HERE = new URL(".", import.meta.url).pathname;
const PRIVATE = resolve(HERE, "../../_private");
const CHART_SIZE = 50_000;

function market(): Market {
  const dates = load("NVDA").map((r) => r.date);
  const px = {} as Record<Asset, number[]>;
  for (const t of TICKERS) {
    const map = new Map(load(t).map((r) => [r.date, r.close]));
    px[t] = dates.map((d) => { const v = map.get(d); if (v == null) throw new Error(`${t} missing ${d}`); return v; });
  }
  for (const c of ["ETH", "BTC"] as const) {
    const map = new Map(load(c).map((r) => [r.date, r.close]));
    let last = NaN;
    px[c] = dates.map((d) => { const v = map.get(d); if (v != null) last = v; return last; });
  }
  return { dates, px };
}

export interface Metrics { cagr: number; vol: number; sharpe: number; maxDd: number; turnover: number | null; costDrag: number | null; flipsPerYear: number | null }

/** Metrics over [i0, i1] of a series aligned to `dates`; the base is the close before i0 when there is one. */
function metrics(dates: string[], nav: number[], i0: number, i1: number, r?: SimResult): Metrics {
  const b = Math.max(0, i0 - 1);
  const series = nav.slice(b, i1 + 1);
  const years = (Date.parse(dates[i1]) - Date.parse(dates[b])) / (365.25 * 86_400_000);
  const rets = series.slice(1).map((v, i) => v / series[i] - 1);
  const ppy = rets.length / years;
  const mu = rets.reduce((a, v) => a + v, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, v) => a + (v - mu) ** 2, 0) / (rets.length - 1));
  let peak = -Infinity, maxDd = 0;
  for (const v of series) { peak = Math.max(peak, v); maxDd = Math.min(maxDd, v / peak - 1); }
  const sum = (a: number[]) => a.slice(i0, i1 + 1).reduce((x, y) => x + y, 0);
  const flips = r ? r.flips.filter((f) => f.date >= dates[i0] && f.date <= dates[i1]).length : 0;
  return {
    cagr: Math.pow(series.at(-1)! / series[0], 1 / years) - 1,
    vol: sd * Math.sqrt(ppy),
    sharpe: sd * Math.sqrt(ppy) > 0.01 ? (mu * ppy) / (sd * Math.sqrt(ppy)) : NaN,
    maxDd,
    turnover: r ? sum(r.tradedDaily) / years : null,
    costDrag: r ? sum(r.costDaily) / years : null,
    flipsPerYear: r ? flips / years : null,
  };
}

const p = (x: number | null, d = 1) => (x == null || !isFinite(x) ? "n/a" : `${(x * 100).toFixed(d)}%`);
const f = (x: number | null, d = 2) => (x == null || !isFinite(x) ? "n/a" : x.toFixed(d));
const row = (name: string, m: Metrics) =>
  `| ${name} | ${p(m.cagr)} | ${p(m.vol)} | ${f(m.sharpe)} | ${p(m.maxDd)} | ${m.turnover == null ? "n/a" : p(m.turnover, 0)} | ${p(m.costDrag, 2)} | ${f(m.flipsPerYear, 1)} |`;
const HEAD = "| Strategy | CAGR | Vol | Sharpe (rf 0) | Max DD | Turnover / yr | Cost drag / yr | Flips / yr |\n|---|---|---|---|---|---|---|---|";

function main() {
  const m = market();
  const cost = loadCurves();
  const start = Math.max(...VARIANTS.flatMap((v) => v.params.horizons));
  const dates = m.dates.slice(start);
  const range = (from: string, to: string) => {
    const i0 = dates.findIndex((d) => d >= from);
    let i1 = dates.length - 1;
    while (dates[i1] > to) i1--;
    return [i0, i1] as const;
  };
  const periods = PERIODS.map((pp) => ({ ...pp, idx: range(pp.from, pp.to) }));

  const bench: Record<string, number[]> = {
    "Hold ETH": holdBasket(m, ["ETH"], start),
    "Hold BTC": holdBasket(m, ["BTC"], start),
    "Equal-weight hold, 8 stocks": holdBasket(m, TICKERS, start),
    "Hold USDC (4% APY)": holdBasket(m, ["USD"], start, BASE.usdcApy),
  };

  const results: any = {
    generatedAt: new Date().toISOString(), dates, periods: PERIODS, fundSizes: FUND_SIZES,
    variants: VARIANTS, costCurve: { measuredAt: cost.at, usMarketOpen: cost.usMarketOpen, curves: cost.curves },
    benchmarks: {}, strategies: {},
  };
  for (const [k, v] of Object.entries(bench)) {
    results.benchmarks[k] = { nav: v.map((x) => +x.toFixed(4)), metrics: Object.fromEntries(periods.map((pp) => [pp.id, metrics(dates, v, pp.idx[0], pp.idx[1])])) };
  }

  for (const spec of STRATEGIES) {
    results.strategies[spec.id] = { name: spec.name, slots: spec.slots, runs: {} };
    for (const v of VARIANTS) {
      for (const size of FUND_SIZES) {
        const costFn = (a: Asset, frac: number) => frac * costAt(cost.curves[a], frac * size);
        const r = simulate(spec, m, v.params, costFn);
        if (r.dates[0] !== dates[0]) throw new Error("date misalignment");
        results.strategies[spec.id].runs[`${v.id}@${size}`] = {
          variant: v.id, fundSize: size,
          metrics: Object.fromEntries(periods.map((pp) => [pp.id, metrics(dates, r.nav, pp.idx[0], pp.idx[1], r)])),
          blockedFlipAttempts: r.blocked, blockedReweightSlots: r.blockedReweight, final: r.final, bufferFinal: r.bufferFinal,
          nav: r.nav.map((x) => +x.toFixed(4)), flips: size === CHART_SIZE ? r.flips : undefined,
        };
      }
    }
  }

  // Recommendation rule, fixed before looking at results: average out-of-sample Sharpe over the four strategies
  // at $50k; steady = the better of V1 and V2 (20% vol), ties within 0.05 go to lower turnover; high octane = V3
  // (the only 40% vol variant), reported with the same numbers so it can be rejected if it is worse.
  const avg = (vid: string, key: "sharpe" | "turnover" | "cagr" | "maxDd") =>
    STRATEGIES.reduce((a, s) => a + (results.strategies[s.id].runs[`${vid}@${CHART_SIZE}`].metrics.oos[key] ?? 0), 0) / STRATEGIES.length;
  const summary = VARIANTS.map((v) => ({ id: v.id, sharpe: avg(v.id, "sharpe"), turnover: avg(v.id, "turnover"), cagr: avg(v.id, "cagr"), maxDd: avg(v.id, "maxDd") }));
  const [a, b] = summary.filter((s) => s.id !== "V3");
  const steady = Math.abs(a.sharpe - b.sharpe) <= 0.05 ? (a.turnover <= b.turnover ? a : b) : a.sharpe > b.sharpe ? a : b;
  const octane = summary.find((s) => s.id === "V3")!;
  results.recommendation = { steady: steady.id, highOctane: octane.id, rule: "average out-of-sample Sharpe at $50k across the four strategies; ties within 0.05 broken by lower turnover", summary };

  const md: string[] = [];
  md.push("# Backtest v2");
  md.push("");
  md.push(`Data ${dates[0]} to ${dates.at(-1)}; signals warm up on 2018. In-sample ${PERIODS[0].from.slice(0, 7)} to ${PERIODS[0].to.slice(0, 7)}, out-of-sample ${PERIODS[1].from.slice(0, 7)} to ${dates.at(-1)!.slice(0, 7)}. Each run is one continuous simulation; the periods are slices of it.`);
  md.push("");
  md.push("Pre-registered variants (nothing else was run):");
  for (const v of VARIANTS) md.push(`- ${v.label}`);
  md.push("");
  md.push(`Cost model: aggregator quotes (KyberSwap, Velora) from the liquidity run at ${cost.at} (US market open: ${cost.usMarketOpen ? "yes" : "**no**"}). Per leg cost = average of sell and buy cost vs Chainlink at that size (basis cancels), floor 1 bp, interpolated by trade size; ETH and BTC legs route through USDC. Cost gate 0.4% of the slot change. Rebalances are assumed to fill at the US close (US hours only). USDC earns 4%. No management fee, no gas.`);
  if (!cost.usMarketOpen) md.push("", "**The cost curve comes from an off-hours run. Re-run `npm run liquidity` in US hours, then `npm run backtest`; the newest US-hours run is used automatically.**");
  md.push("");
  md.push("## Recommendation");
  md.push("");
  md.push(`Rule (fixed before the run): ${results.recommendation.rule}.`);
  md.push("");
  md.push("| Variant | Avg OOS Sharpe | Avg OOS CAGR | Avg OOS max DD | Avg OOS turnover / yr |");
  md.push("|---|---|---|---|---|");
  for (const s of summary) md.push(`| ${s.id} | ${f(s.sharpe)} | ${p(s.cagr)} | ${p(s.maxDd)} | ${p(s.turnover, 0)} |`);
  md.push("");
  md.push(`- Steady: **${steady.id}**.`);
  md.push(`- High octane: **${octane.id}** (OOS Sharpe ${f(octane.sharpe)} vs steady ${f(steady.sharpe)}).`);
  md.push("");

  for (const pp of periods) {
    md.push(`## ${pp.label}`);
    md.push("");
    for (const size of FUND_SIZES) {
      md.push(`### Fund size $${(size / 1000).toFixed(0)}k`);
      md.push("");
      md.push(HEAD);
      for (const spec of STRATEGIES) for (const v of VARIANTS) md.push(row(`${spec.name}, ${v.id}`, results.strategies[spec.id].runs[`${v.id}@${size}`].metrics[pp.id]));
      md.push("");
    }
    md.push("### Benchmarks");
    md.push("");
    md.push(HEAD);
    for (const k of Object.keys(bench)) md.push(row(k, results.benchmarks[k].metrics[pp.id]));
    md.push("");
  }

  // Flagship: fixed partners vs dynamic partners (dual momentum), V2 and V3, $50k
  const flag = STRATEGIES.find((x) => x.id === "flagship")!;
  const costFn50 = (a: Asset, frac: number) => frac * costAt(cost.curves[a], frac * CHART_SIZE);
  results.dynamicPartners = { strategy: "flagship", fundSize: CHART_SIZE, runs: {} };
  md.push("## Flagship: fixed vs dynamic partners ($50k)");
  md.push("");
  md.push("Dynamic partners (dual momentum): each slot's partner is chosen daily from WETH, cbBTC and USDC. WETH and cbBTC are scored with the variant's votes against USD, USDC scores 0, and the best score is preferred (USDC when both cryptos are negative). A slot switches only when the preferred partner leads by at least 1 vote for 10 checks in a row. If the ETH (40%) or BTC (30%) cap would be breached, the slots with the weakest stock-vs-partner score take their next-best partner. The stock share then follows the stock-vs-partner votes as before. ERC weights and vol target unchanged. Interpretation used: \"weakest\" = lowest stock-vs-partner score.");
  md.push("");
  for (const pp of periods) {
    md.push(`### ${pp.label}`);
    md.push("");
    md.push(HEAD.replace("| Flips / yr |", "| Flips / yr | Partner switches / yr |").replace("|---|---|---|---|---|---|---|---|", "|---|---|---|---|---|---|---|---|---|"));
    for (const vid of ["V2", "V3"]) {
      const v = VARIANTS.find((x) => x.id === vid)!;
      for (const dyn of [false, true]) {
        const r = simulate(flag, m, { ...v.params, dynamicPartners: dyn }, costFn50);
        const mt = metrics(dates, r.nav, pp.idx[0], pp.idx[1], r);
        const years = (Date.parse(dates[pp.idx[1]]) - Date.parse(dates[Math.max(0, pp.idx[0] - 1)])) / (365.25 * 86_400_000);
        const sw = r.partnerSwitchDates.filter((d) => d >= dates[pp.idx[0]] && d <= dates[pp.idx[1]]).length / years;
        md.push(`${row(`Flagship ${vid}, ${dyn ? "dynamic" : "fixed"} partners`, mt)} ${dyn ? sw.toFixed(1) : "0"} |`);
        const key = `${vid}-${dyn ? "dynamic" : "fixed"}`;
        results.dynamicPartners.runs[key] ??= { metrics: {}, final: r.final, nav: r.nav.map((x) => +x.toFixed(4)) };
        results.dynamicPartners.runs[key].metrics[pp.id] = { ...mt, partnerSwitchesPerYear: dyn ? sw : 0 };
      }
    }
    md.push("");
  }
  for (const vid of ["V2", "V3"]) {
    const f = results.dynamicPartners.runs[`${vid}-dynamic`].final;
    md.push(`Today's pairs, ${vid} dynamic (majority asset first): ${f.map((x: any) => `${x.label} (${Math.round(x.share * 100)}% stock)`).join(", ")}`);
    md.push("");
  }

  md.push("## Cost gate skips at $50k (flip attempts / slot re-weights)");
  md.push("");
  md.push("| Strategy | " + VARIANTS.map((v) => v.id).join(" | ") + " |");
  md.push("|---|" + VARIANTS.map(() => "---").join("|") + "|");
  for (const spec of STRATEGIES) md.push(`| ${spec.name} | ` + VARIANTS.map((v) => { const r = results.strategies[spec.id].runs[`${v.id}@${CHART_SIZE}`]; return `${r.blockedFlipAttempts} / ${r.blockedReweightSlots}`; }).join(" | ") + " |");
  md.push("");
  md.push("## Notes");
  md.push("");
  md.push("- Sharpe uses a 0% risk-free rate. Turnover is one-sided traded notional / NAV per year. Cost drag is modelled cost / NAV per year. A flip is any executed change of a slot's stock share.");
  md.push("- Rules otherwise as in batch 1 (blueprint section 3): EWMA covariance (center of mass 60 days), ERC weights with slot caps 5% to 30% (not applied to single-slot Preset B), vol target, numeraire caps ETH 40% and BTC 30%, leftovers in the USDC buffer.");
  md.push("- Preset C uses AAPL, MSFT, GOOGL, AMZN, META, NVDA as the mega-caps.");

  writeFileSync(resolve(PRIVATE, "BACKTEST_V2.md"), md.join("\n"));
  writeFileSync(resolve(HERE, "results.json"), JSON.stringify(results));

  mkdirSync(resolve(PRIVATE, "charts"), { recursive: true });
  for (const spec of STRATEGIES) {
    const s = results.strategies[spec.id].runs[`${steady.id}@${CHART_SIZE}`];
    const o = results.strategies[spec.id].runs[`${octane.id}@${CHART_SIZE}`];
    const own = holdBasket(m, [...new Set(spec.slots.map((x) => x.stock))], start);
    writeFileSync(resolve(PRIVATE, "charts", `${spec.id}.html`), chartHtml({
      title: spec.name,
      subtitle: `Growth of $1, ${dates[0]} to ${dates.at(-1)}, log scale, $50k fund with aggregator costs. Out-of-sample from 2023. Flips (steady variant) marked per slot below.`,
      dates, splitDate: PERIODS[1].from,
      series: [
        { name: `Steady (${steady.id})`, values: s.nav },
        { name: `High octane (${octane.id})`, values: o.nav },
        { name: "Hold ETH", values: bench["Hold ETH"] },
        { name: "Hold BTC", values: bench["Hold BTC"] },
        { name: "Equal-weight hold, its stocks", values: own },
        { name: "Hold USDC", values: bench["Hold USDC (4% APY)"] },
      ],
      flips: s.flips,
    }));
  }
  console.log(md.slice(0, 40).join("\n"));
}

main();
