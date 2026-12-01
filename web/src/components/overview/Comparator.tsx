"use client";
import { useMemo, useRef, useState } from "react";
import type { Backtest } from "@/lib/server/backtest";

const CAPITALS = [10_000, 50_000, 100_000];
const W = 860, H = 260, L = 56, R = 16, T = 16, B = 26;
const money = (x: number) => `$${Math.round(x).toLocaleString("en-US")}`;
const SERIES = [
  { key: "virar", label: "Virar Flagship", color: "var(--accent-primary)", width: 2.8, dash: undefined },
  { key: "stocks", label: "Hold 8 stocks", color: "var(--accent-positive)", width: 1.8, dash: undefined },
  { key: "eth", label: "Hold ETH", color: "var(--text-muted)", width: 1.5, dash: "4 3" },
] as const;

export function Comparator({ curves, from, to, fundSize }: { curves: Backtest["curves"]; from: string; to: string; fundSize: number }) {
  const [cap, setCap] = useState(10_000);
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const n = curves.dates.length;
  const { lo, hi } = useMemo(() => {
    const all = [...curves.virar, ...curves.stocks, ...curves.eth];
    return { lo: Math.min(...all), hi: Math.max(...all) };
  }, [curves]);
  const x = (i: number) => L + (i / (n - 1)) * (W - L - R);
  const y = (v: number) => T + (H - T - B) * (1 - (v - lo) / (hi - lo));
  const path = (vals: number[]) => vals.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const years = curves.dates.map((d, i) => ({ d, i })).filter((p, k, a) => k === 0 || p.d.slice(0, 4) !== a[k - 1].d.slice(0, 4));
  const ticks = [0, 1 / 3, 2 / 3, 1].map((f) => lo + (hi - lo) * f);
  const hv = hover ?? n - 1;

  const onMove = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setHover(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))));
  };

  return (
    <section className="border-b border-line-subtle bg-canvas py-14">
      <div className="mx-auto max-w-page space-y-6 px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="t-eyebrow">OUT-OF-SAMPLE EVIDENCE ({from.slice(0, 7)} TO {to.slice(0, 7)})</div>
            <h2 className="t-section mt-1">Virar Flagship Steady vs buy-and-hold benchmarks</h2>
          </div>
          <div className="num flex items-center gap-2 text-xs" role="group" aria-label="Initial allocation">
            <span className="text-muted">INITIAL ALLOCATION:</span>
            {CAPITALS.map((c) => (
              <button key={c} onClick={() => setCap(c)} aria-pressed={cap === c}
                className={`rounded-[2px] px-2.5 py-1 ${cap === c ? "bg-accent text-on-accent" : "border border-line-strong text-ink2"}`}>
                {money(c)}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-5 rounded-[4px] border border-line-strong bg-surface p-5 sm:p-6">
          <div className="num flex flex-wrap items-center justify-between gap-4 border-b border-line-subtle pb-3 text-xs">
            <div className="flex flex-wrap items-center gap-5">
              {SERIES.map((s) => (
                <span key={s.key} className="inline-flex items-center gap-2 text-ink">
                  <span className="h-0.5 w-3" style={{ background: s.color }} />
                  {s.label}: <strong>{money(curves[s.key][n - 1] * cap)}</strong>
                </span>
              ))}
            </div>
            <span className="text-[11px] text-muted">Backtested, not a promise · includes measured trading costs</span>
          </div>
          <div className="relative w-full">
            <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-none select-none" onPointerMove={onMove} onPointerLeave={() => setHover(null)}
              role="img" aria-label={`Growth of ${money(cap)} from ${from} to ${to}: Virar Flagship ${money(curves.virar[n - 1] * cap)}, hold 8 stocks ${money(curves.stocks[n - 1] * cap)}, hold ETH ${money(curves.eth[n - 1] * cap)}`}>
              {ticks.map((v) => (
                <g key={v}>
                  <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border-subtle)" strokeDasharray="2 3" />
                  <text x={L - 8} y={y(v) + 3} textAnchor="end" fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">
                    ${Math.round((v * cap) / 1000)}k
                  </text>
                </g>
              ))}
              {years.map((p) => (
                <text key={p.d} x={x(p.i)} y={H - 6} textAnchor={p.i === 0 ? "start" : "middle"} fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">{p.d.slice(0, 7)}</text>
              ))}
              {[...SERIES].reverse().map((s) => (
                <path key={s.key} d={path(curves[s.key])} fill="none" stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} strokeLinejoin="round" />
              ))}
              {hover !== null && (
                <g>
                  <line x1={x(hv)} x2={x(hv)} y1={T} y2={H - B} stroke="var(--text-muted)" strokeWidth="1" />
                  {SERIES.map((s) => <circle key={s.key} cx={x(hv)} cy={y(curves[s.key][hv])} r="4" fill={s.color} stroke="var(--bg-surface)" strokeWidth="2" />)}
                </g>
              )}
            </svg>
            {hover !== null && (
              <div className="num pointer-events-none absolute top-2 rounded-[3px] border border-line-strong bg-elevated px-3 py-2 text-[11px]"
                style={{ left: `${(x(hv) / W) * 100}%`, transform: x(hv) > W * 0.65 ? "translateX(calc(-100% - 12px))" : "translateX(12px)", boxShadow: "var(--shadow-popover)" }}>
                <div className="mb-1 text-muted">{curves.dates[hv]}</div>
                {SERIES.map((s) => (
                  <div key={s.key} className="flex items-center gap-2">
                    <span className="h-0.5 w-3" style={{ background: s.color }} />
                    <span className="text-ink2">{s.label}</span>
                    <span className="ml-auto pl-3 text-ink">{money(curves[s.key][hv] * cap)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <p className="num text-[10px] text-muted">
            Flagship Steady with dynamic partners, trading costs measured at a ${fundSize / 1000}k fund. Benchmarks: equal-weight buy and hold of the 8 stocks, and ETH. Weekly points.
          </p>
        </div>
      </div>
    </section>
  );
}
