// Backtest KPIs and equity curves from engine/backtest/results.json, read at build time on the server; only the small
// slices below reach the browser. Flagship Steady = variant V2 with dynamic partners, run at a $50k fund with US-hours costs.
import results from "../../../../engine/backtest/results.json";

export type Backtest = {
  kpi: { cagr: number; sharpe: number; maxDd: number; ethCagr: number; fundSize: number };
  curves: { dates: string[]; virar: number[]; stocks: number[]; eth: number[] };
  oosFrom: string;
  oosTo: string;
};

export function backtest(): Backtest {
  const r = results as any;
  const run = r.dynamicPartners.runs["V2-dynamic"];
  const dates: string[] = r.dates;
  const from = dates.findIndex((d) => d >= "2023-01-01");
  const norm = (nav: number[]) => nav.slice(from).map((v) => v / nav[from]);
  const virar = norm(run.nav);
  const stocks = norm(r.benchmarks["Equal-weight hold, 8 stocks"].nav);
  const eth = norm(r.benchmarks["Hold ETH"].nav);
  const ds = dates.slice(from);
  // weekly points (every 5th session) plus the last one keep the page light
  const keep = ds.map((_, i) => i % 5 === 0 || i === ds.length - 1);
  const pick = <T,>(a: T[]) => a.filter((_, i) => keep[i]);
  return {
    kpi: {
      cagr: run.metrics.oos.cagr,
      sharpe: run.metrics.oos.sharpe,
      maxDd: run.metrics.oos.maxDd,
      ethCagr: r.benchmarks["Hold ETH"].metrics.oos.cagr,
      fundSize: r.dynamicPartners.fundSize,
    },
    curves: { dates: pick(ds), virar: pick(virar), stocks: pick(stocks), eth: pick(eth) },
    oosFrom: ds[0],
    oosTo: ds[ds.length - 1],
  };
}
