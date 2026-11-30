// Runs every strategy under every cost scenario, plus benchmarks.
// Writes _private/BACKTEST.md, _private/charts/*.html and engine/backtest/results.json.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { TICKERS } from "../src/addresses.js";
import { PARAMS, SCENARIOS, STRATEGIES } from "./config.js";
import { loadCurves, type Asset } from "./costs.js";
import { load } from "./fetch.js";
import { holdBasket, simulate, type Market, type SimResult } from "./sim.js";
import { chartHtml } from "./chart.js";

const HERE = new URL(".", import.meta.url).pathname;
const PRIVATE = resolve(HERE, "../../_private");
const CHART_SCENARIO = "fee-only";

function market(): Market {
  const base = load("NVDA");
  const dates = base.map((r) => r.date);
  const px = {} as Record<Asset, number[]>;
  for (const t of TICKERS) {
    const s = load(t);
    const map = new Map(s.map((r) => [r.date, r.close]));
    px[t] = dates.map((d) => { const v = map.get(d); if (v == null) throw new Error(`${t} missing ${d}`); return v; });
  }
  for (const c of ["ETH", "BTC"] as const) {
    const map = new Map(load(c).map((r) => [r.date, r.close]));
    let last = NaN;
    px[c] = dates.map((d) => { const v = map.get(d); if (v != null) last = v; return last; });
  }
  return { dates, px };
}

export interface Metrics { cagr: number; vol: number; sharpe: number; maxDd: number; turnover: number | null; costDrag: number | null; flipsPerYear: number | null; finalMultiple: number }

function metrics(dates: string[], nav: number[], r?: SimResult): Metrics {
  const years = (Date.parse(dates.at(-1)!) - Date.parse(dates[0])) / (365.25 * 86_400_000);
  const rets = nav.slice(1).map((v, i) => v / nav[i] - 1);
  const ppy = rets.length / years;
  const mu = rets.reduce((a, v) => a + v, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((a, v) => a + (v - mu) ** 2, 0) / (rets.length - 1));
  let peak = -Infinity, maxDd = 0;
  for (const v of nav) { peak = Math.max(peak, v); maxDd = Math.min(maxDd, v / peak - 1); }
  return {
    cagr: Math.pow(nav.at(-1)! / nav[0], 1 / years) - 1,
    vol: sd * Math.sqrt(ppy),
    sharpe: sd * Math.sqrt(ppy) > 0.01 ? (mu * ppy) / (sd * Math.sqrt(ppy)) : NaN, // n/a for near-cash series
    maxDd,
    turnover: r ? r.tradedOneSided / years : null,
    costDrag: r ? r.costPaid / years : null,
    flipsPerYear: r ? r.flips.length / years : null,
    finalMultiple: nav.at(-1)! / nav[0],
  };
}

const p = (x: number | null, d = 1) => (x == null || !isFinite(x) ? "n/a" : `${(x * 100).toFixed(d)}%`);
const f = (x: number | null, d = 2) => (x == null || !isFinite(x) ? "n/a" : x.toFixed(d));
const row = (name: string, m: Metrics, extra = "") =>
  `| ${name} | ${p(m.cagr)} | ${p(m.vol)} | ${f(m.sharpe)} | ${p(m.maxDd)} | ${f(m.finalMultiple)}x | ${m.turnover == null ? "n/a" : p(m.turnover, 0)} | ${p(m.costDrag, 2)} | ${f(m.flipsPerYear, 1)} |${extra}`;
const HEAD = "| Strategy / benchmark | CAGR | Vol | Sharpe (rf 0) | Max DD | End multiple | Turnover / yr | Cost drag / yr | Flips / yr |\n|---|---|---|---|---|---|---|---|---|";

function main() {
  const m = market();
  const { curves, measuredAt } = loadCurves();
  const start = Math.max(...PARAMS.horizons);
  const dates = m.dates.slice(start);
  const bench = {
    "Hold ETH": holdBasket(m, ["ETH"], start),
    "Hold BTC": holdBasket(m, ["BTC"], start),
    "Equal-weight hold, 8 stocks": holdBasket(m, TICKERS, start),
    "Hold USDC (4% APY)": holdBasket(m, ["USD"], start),
  };
  const benchMetrics = Object.fromEntries(Object.entries(bench).map(([k, v]) => [k, metrics(dates, v)]));

  const results: any = {
    generatedAt: new Date().toISOString(), period: { from: dates[0], to: dates.at(-1) }, params: PARAMS,
    costCurvesMeasuredAt: measuredAt, scenarios: SCENARIOS, benchmarks: {}, strategies: {},
  };
  for (const [k, v] of Object.entries(bench)) results.benchmarks[k] = { metrics: benchMetrics[k], nav: v.map((x) => +x.toFixed(5)) };
  results.dates = dates;

  const md: string[] = [];
  md.push("# Backtest");
  md.push("");
  md.push(`Period ${dates[0]} to ${dates.at(-1)} (first ${start} trading days of 2018 history used as signal warm-up). Daily closes: Tiingo adjusted closes for stocks, Coinbase Exchange UTC daily closes for ETH and BTC, aligned on US trading days.`);
  md.push(`Cost curves from the spike run at ${measuredAt}. Sharpe uses a 0% risk-free rate. Turnover is one-sided traded notional / NAV per year. Cost drag is total modelled cost / NAV per year. A flip is any executed change of a slot's stock share.`);
  md.push("");

  for (const sc of SCENARIOS) {
    md.push(`## Scenario: ${sc.label}`);
    md.push("");
    md.push(HEAD);
    for (const spec of STRATEGIES) {
      const r = simulate(spec, m, sc, curves);
      const mt = metrics(r.dates, r.nav, r);
      md.push(row(spec.name, mt));
      results.strategies[spec.id] ??= { name: spec.name, slots: spec.slots, scenarios: {} };
      results.strategies[spec.id].scenarios[sc.id] = {
        metrics: mt, blockedByCostGate: r.blocked, reweightSlotsBlocked: r.blockedReweight, reweights: r.reweights, final: r.final, bufferFinal: r.bufferFinal,
        nav: r.nav.map((x) => +x.toFixed(5)), flips: r.flips,
      };
    }
    md.push("");
  }
  md.push("## Benchmarks");
  md.push("");
  md.push(HEAD);
  for (const [k, mt] of Object.entries(benchMetrics)) md.push(row(k, mt));
  md.push("");
  md.push("## Cost gate");
  md.push("");
  md.push("Skipped because expected cost exceeded 0.4% of the slot change. First number: flip attempts (counted once per day a flip stayed blocked). Second: slot re-weights skipped.");
  md.push("");
  md.push("| Strategy | " + SCENARIOS.map((s) => s.id).join(" | ") + " |");
  md.push("|---|" + SCENARIOS.map(() => "---").join("|") + "|");
  for (const spec of STRATEGIES) md.push(`| ${spec.name} | ` + SCENARIOS.map((s) => { const x = results.strategies[spec.id].scenarios[s.id]; return `${x.blockedByCostGate} / ${x.reweightSlotsBlocked}`; }).join(" | ") + " |");
  md.push("");
  md.push("## State on the last day (fee-only scenario)");
  md.push("");
  for (const spec of STRATEGIES) {
    const s = results.strategies[spec.id].scenarios["fee-only"];
    md.push(`**${spec.name}** (USDC buffer ${p(s.bufferFinal)}): ` + s.final.map((x: any) => `${x.slot} score ${x.score > 0 ? "+" : ""}${x.score}, stock ${p(x.share, 0)}, weight ${p(x.weight)}`).join("; "));
    md.push("");
  }
  md.push("## Modelling notes");
  md.push("");
  md.push("- Signals use historical closes (blueprint 3.5 bootstrap), not Chainlink rounds. Crypto closes are 00:00 UTC, about 3 hours after the 16:00 ET stock close.");
  md.push("- The check runs each trading day at the close; covariance and vol use data up to the day before; trades fill at that close and earn returns from the next day.");
  md.push("- Covariance: EWMA (center of mass 60 days, x261) of daily stock, ETH and BTC returns; slot risk uses each slot's current stock/numeraire blend. ERC by coordinate descent, inverse vol fallback, then slot caps 5% to 30% (not applied to the single-slot Preset B, where they are infeasible), then the 20% vol target, then numeraire caps (ETH 40%, BTC 30%); all leftovers sit in the USDC buffer.");
  md.push("- Re-weight every 5 trading days or when a slot drifts 5 points from its target. Flips run daily and only move the flipping slot (plus numeraire caps).");
  md.push("- Costs per asset after netting inside the strategy: 0.05% fee per leg plus measured impact at (trade share of NAV x AUM). ETH and BTC legs route through USDC. USDC (buffer and USDC legs) earns 4% APY; ETH and cbBTC lending yield and the management fee are not included. Gas not included.");
  md.push("- The first allocation is built without cost. Score ties (zero ratio change) count as up votes.");
  md.push("- Preset C uses AAPL, MSFT, GOOGL, AMZN, META, NVDA as the mega-caps.");

  writeFileSync(resolve(PRIVATE, "BACKTEST.md"), md.join("\n"));
  writeFileSync(resolve(HERE, "results.json"), JSON.stringify(results));

  mkdirSync(resolve(PRIVATE, "charts"), { recursive: true });
  for (const spec of STRATEGIES) {
    const s = results.strategies[spec.id].scenarios[CHART_SCENARIO];
    const own = holdBasket(m, [...new Set(spec.slots.map((x) => x.stock))], start);
    const scLabel = SCENARIOS.find((x) => x.id === CHART_SCENARIO)!.label;
    const html = chartHtml({
      title: spec.name, subtitle: `Growth of $1, ${dates[0]} to ${dates.at(-1)}, log scale. ${scLabel}. Flips are marked per slot below the chart.`, dates,
      series: [
        { name: "Strategy", values: s.nav },
        { name: "Hold ETH", values: bench["Hold ETH"] },
        { name: "Hold BTC", values: bench["Hold BTC"] },
        { name: "Equal-weight hold, its stocks", values: own },
        { name: "Hold USDC", values: bench["Hold USDC (4% APY)"] },
      ],
      flips: s.flips,
    });
    writeFileSync(resolve(PRIVATE, "charts", `${spec.id}.html`), html);
  }
  console.log(md.join("\n"));
}

main();
