"use client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useProtocolState } from "@/components/providers";
import type { Backtest } from "@/lib/server/backtest";

type Snapshot = { date: string; prices: Record<string, number | null>; indexes: { id: number; key: string; nav: number; tvl: number }[] };
type Series = { key: string; label: string; color: string; width: number; dash?: string; values: number[] };

const CAPITALS = [10_000, 50_000, 100_000];
const W = 860, H = 260, L = 64, R = 16, T = 16, B = 26;
const money = (x: number, d = 0) => `$${x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const launchLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function LineChart({ dates, series, fmt, axisFmt, marker, label }: {
  dates: string[]; series: Series[]; fmt: (v: number) => string; axisFmt: (v: number) => string; marker?: { index: number; text: string }; label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const n = dates.length;
  const all = series.flatMap((s) => s.values).filter(Number.isFinite);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 1e-9) { lo -= Math.abs(lo) * 0.01 || 0.01; hi += Math.abs(hi) * 0.01 || 0.01; }
  const x = (i: number) => L + (n > 1 ? i / (n - 1) : 0.5) * (W - L - R);
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const years = n > 60
    ? dates.map((d, i) => ({ d: d.slice(0, 7), i })).filter((p, k, a) => k === 0 || p.d.slice(0, 4) !== a[k - 1].d.slice(0, 4))
    : dates.map((d, i) => ({ d: d.slice(5), i })).filter((_, i) => i === 0 || i === n - 1 || i % Math.ceil(n / 6) === 0);
  const ticks = [0, 1 / 3, 2 / 3, 1].map((f) => lo + (hi - lo) * f);
  const hv = hover ?? n - 1;
  const onMove = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))));
  };
  return (
    <div className="relative w-full">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-none select-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={label}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border-subtle)" strokeDasharray="2 3" />
            <text x={L - 8} y={y(v) + 3} textAnchor="end" fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">{axisFmt(v)}</text>
          </g>
        ))}
        {years.map((p) => (
          <text key={p.i} x={x(p.i)} y={H - 6} textAnchor={p.i === 0 ? "start" : p.i === n - 1 ? "end" : "middle"} fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">{p.d}</text>
        ))}
        {marker && (
          <g>
            <line x1={x(marker.index)} x2={x(marker.index)} y1={T} y2={H - B} stroke="var(--text-muted)" strokeDasharray="2 3" />
            <text x={x(marker.index) + 6} y={T + 10} fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">{marker.text}</text>
          </g>
        )}
        {[...series].reverse().map((s) => (
          <path key={s.key} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} strokeLinejoin="round" />
        ))}
        {series.map((s) => n === 1 && <circle key={s.key} cx={x(0)} cy={y(s.values[0])} r="3" fill={s.color} />)}
        {hover !== null && (
          <g>
            <line x1={x(hv)} x2={x(hv)} y1={T} y2={H - B} stroke="var(--text-muted)" strokeWidth="1" />
            {series.map((s) => <circle key={s.key} cx={x(hv)} cy={y(s.values[hv])} r="4" fill={s.color} stroke="var(--bg-surface)" strokeWidth="2" />)}
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="num pointer-events-none absolute top-2 rounded-[3px] border border-line-strong bg-elevated px-3 py-2 text-[11px]"
          style={{ left: `${(x(hv) / W) * 100}%`, transform: x(hv) > W * 0.65 ? "translateX(calc(-100% - 12px))" : "translateX(12px)", boxShadow: "var(--shadow-popover)" }}>
          <div className="mb-1 text-muted">{dates[hv]}</div>
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-2">
              <span className="h-0.5 w-3" style={{ background: s.color }} />
              <span className="text-ink2">{s.label}</span>
              <span className="ml-auto pl-3 text-ink">{fmt(s.values[hv])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const Legend = ({ series, fmt, note }: { series: Series[]; fmt: (v: number) => string; note: string }) => (
  <div className="num flex flex-wrap items-center justify-between gap-4 border-b border-line-subtle pb-3 text-xs">
    <div className="flex flex-wrap items-center gap-5">
      {series.map((s) => (
        <span key={s.key} className="inline-flex items-center gap-2 text-ink">
          <span className="h-0.5 w-3" style={{ background: s.color }} />
          {s.label}: <strong>{fmt(s.values[s.values.length - 1])}</strong>
        </span>
      ))}
    </div>
    <span className="text-[11px] text-muted">{note}</span>
  </div>
);

function LiveTab({ rows, stocks, launch }: { rows: Snapshot[]; stocks: Record<string, string[]>; launch: string }) {
  const { data } = useProtocolState();
  const [id, setId] = useState(0);
  const dates = rows.map((r) => r.date);
  const nav = rows.map((r) => r.indexes.find((x) => x.id === id)?.nav ?? NaN);
  const start = nav[0];
  const names = stocks[String(id)] ?? [];
  const basket = rows.map((r) => {
    const rel = names.map((s) => (r.prices[s] && rows[0].prices[s] ? r.prices[s]! / rows[0].prices[s]! : NaN)).filter(Number.isFinite);
    return rel.length ? (rel.reduce((a, b) => a + b, 0) / rel.length) * start : NaN;
  });
  const eth = rows.map((r) => (r.prices.ETH && rows[0].prices.ETH ? (r.prices.ETH / rows[0].prices.ETH) * start : NaN));
  const series: Series[] = [
    { key: "nav", label: "NAV per share", color: "var(--accent-primary)", width: 2.8, values: nav },
    { key: "stocks", label: `Hold the stocks (${names.length})`, color: "var(--accent-positive)", width: 1.8, values: basket },
    { key: "eth", label: "Hold ETH", color: "var(--text-muted)", width: 1.5, dash: "4 3", values: eth },
  ];
  const fmt = (v: number) => (Number.isFinite(v) ? money(v, 4) : "–");
  const idx = data?.indexes ?? [];
  return (
    <>
      <div className="num flex flex-wrap items-center gap-2 text-xs">
        <label htmlFor="live-index" className="text-muted">INDEX:</label>
        <select id="live-index" value={id} onChange={(e) => setId(Number(e.target.value))} className="rounded-[3px] border border-line-strong bg-canvas px-2 py-1 text-ink">
          {(idx.length ? idx : rows[0]?.indexes.map((x) => ({ id: x.id, name: x.key, setting: "STEADY" as const })) ?? []).map((x) => (
            <option key={x.id} value={x.id}>{x.name}{"setting" in x ? ` (${x.setting === "STEADY" ? "Steady" : "High Octane"})` : ""}</option>
          ))}
        </select>
      </div>
      <Legend series={series} fmt={fmt} note={`Live since ${launchLabel(launch)} · daily snapshots · Chainlink prices`} />
      <LineChart dates={dates} series={series} fmt={fmt} axisFmt={(v) => `$${v.toFixed(3)}`} marker={{ index: 0, text: `Live since ${launchLabel(launch)}` }}
        label={`NAV per share since ${launch} against holding the stocks and ETH`} />
      <p className="num text-[10px] text-muted">
        Benchmarks start at the index&apos;s first NAV and follow the same dates: an equal-weight hold of the index&apos;s stocks and a hold of ETH, both from the Chainlink prices the vault uses. {rows.length} daily point{rows.length === 1 ? "" : "s"} so far.
      </p>
    </>
  );
}

export function Comparator({ curves, from, to, fundSize }: { curves: Backtest["curves"]; from: string; to: string; fundSize: number }) {
  const [cap, setCap] = useState(10_000);
  const snaps = useQuery<{ launch: string; rows: Snapshot[]; stocks: Record<string, string[]> }>({
    queryKey: ["snapshots"], queryFn: async () => (await fetch("/api/snapshots")).json(), staleTime: 600_000,
  });
  const liveDays = snaps.data?.rows.length ?? 0;
  const [tab, setTab] = useState<"live" | "backtest" | null>(null);
  useEffect(() => { if (tab === null && snaps.data) setTab(liveDays >= 7 ? "live" : "backtest"); }, [snaps.data, liveDays, tab]);
  const active = tab ?? "backtest";
  const bt: Series[] = useMemo(() => [
    { key: "virar", label: "Virar Flagship", color: "var(--accent-primary)", width: 2.8, values: curves.virar.map((v) => v * cap) },
    { key: "stocks", label: "Hold 8 stocks", color: "var(--accent-positive)", width: 1.8, values: curves.stocks.map((v) => v * cap) },
    { key: "eth", label: "Hold ETH", color: "var(--text-muted)", width: 1.5, dash: "4 3", values: curves.eth.map((v) => v * cap) },
  ], [curves, cap]);

  return (
    <section className="border-b border-line-subtle bg-canvas py-14">
      <div className="mx-auto max-w-page space-y-6 px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="t-eyebrow">{active === "live" ? "LIVE PERFORMANCE ON BASE" : `OUT-OF-SAMPLE EVIDENCE (${from.slice(0, 7)} TO ${to.slice(0, 7)})`}</div>
            <h2 className="t-section mt-1">{active === "live" ? "Live NAV per share vs holding the stocks and ETH" : "Virar Flagship Steady vs buy-and-hold benchmarks"}</h2>
          </div>
          <div className="num flex flex-wrap items-center gap-3 text-xs">
            <div className="flex gap-1 rounded-[4px] border border-line-subtle p-1" role="tablist" aria-label="Chart">
              {(["live", "backtest"] as const).map((k) => (
                <button key={k} role="tab" aria-selected={active === k} onClick={() => setTab(k)} disabled={k === "live" && !liveDays}
                  className={`rounded-[2px] px-2.5 py-1 disabled:opacity-40 ${active === k ? "bg-accent text-on-accent" : "text-ink2"}`}>
                  {k === "live" ? "Live" : "Backtest"}
                </button>
              ))}
            </div>
            {active === "backtest" && (
              <div className="flex items-center gap-2" role="group" aria-label="Initial allocation">
                <span className="text-muted">INITIAL ALLOCATION:</span>
                {CAPITALS.map((c) => (
                  <button key={c} onClick={() => setCap(c)} aria-pressed={cap === c}
                    className={`rounded-[2px] px-2.5 py-1 ${cap === c ? "bg-accent text-on-accent" : "border border-line-strong text-ink2"}`}>
                    {money(c)}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="space-y-5 rounded-[4px] border border-line-strong bg-surface p-5 sm:p-6">
          {active === "live" && snaps.data ? (
            <LiveTab rows={snaps.data.rows} stocks={snaps.data.stocks} launch={snaps.data.launch} />
          ) : (
            <>
              <Legend series={bt} fmt={(v) => money(v)} note="Backtested, not a promise · includes measured trading costs" />
              <LineChart dates={curves.dates} series={bt} fmt={(v) => money(v)} axisFmt={(v) => `$${Math.round(v / 1000)}k`}
                label={`Growth of ${money(cap)} from ${from} to ${to}`} />
              <p className="num text-[10px] text-muted">
                Flagship Steady with dynamic partners, trading costs measured at a ${fundSize / 1000}k fund. Benchmarks: equal-weight buy and hold of the 8 stocks, and ETH. Weekly points.
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
