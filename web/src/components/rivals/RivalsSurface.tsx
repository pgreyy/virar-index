"use client";
// Rivals: the Flagship's partner board. Rival score cards, which rival each stock faces (and for how long), the partner
// switch log, and the ETH and BTC rival scores over the last 90 sessions.
import { useState } from "react";
import { useProtocolState } from "@/components/providers";
import { pairName, pct, signed } from "@/lib/format";
import type { ProtocolState } from "@/lib/types";

const head = "num border-b border-line-subtle bg-subtle px-4 py-2.5 text-xs font-bold";

function Cards({ data }: { data: ProtocolState }) {
  const f = data.indexes.find((x) => x.dynamicPartners)!;
  const cards = (["USDC", "BTC", "ETH"] as const)
    .map((a) => {
      const k = f.slots.filter((s) => s.rival === a).length;
      const score = data.partnerScores[a];
      return {
        a, score, k,
        status: k > 0 ? `ACTIVE RIVAL (${k}/${f.slots.length} SLOTS)` : score < 0 ? "TRENDING DOWN" : `NO SLOTS (0/${f.slots.length})`,
        cap: a === "ETH" ? "Index cap ≤ 40%" : a === "BTC" ? "Index cap ≤ 30%" : "Cash floor",
        exposure: a === "USDC" ? f.usdcWeight : data.partnerExposure[a],
      };
    })
    .sort((x, y) => y.score - x.score);
  return (
    <div className="num grid grid-cols-1 gap-4 md:grid-cols-3">
      {cards.map((c) => (
        <div key={c.a} className={`space-y-2 rounded-[4px] border bg-surface p-4 ${c.k > 0 ? "border-accent" : "border-line-strong"}`}>
          <div className="flex items-center justify-between">
            <span className="font-display text-xl font-bold">{c.a === "BTC" ? "BTC (cbBTC)" : c.a}</span>
            <span className={`text-sm font-bold ${c.score > 0 ? "text-pos" : c.score < 0 ? "text-warn" : "text-ink2"}`}>Score {signed(c.score)}</span>
          </div>
          <div className={`text-[11px] font-semibold ${c.k > 0 ? "text-accent" : "text-muted"}`}>{c.status}</div>
          <div className="flex justify-between text-[11px] text-ink2">
            <span>{c.cap}</span>
            <span>Exposure <strong className="text-ink">{pct(c.exposure)}</strong></span>
          </div>
        </div>
      ))}
    </div>
  );
}

function Pairings({ data }: { data: ProtocolState }) {
  const f = data.indexes.find((x) => x.dynamicPartners)!;
  return (
    <div className="overflow-hidden rounded-[4px] border border-line-strong bg-surface">
      <div className={head}>WHICH RIVAL EACH FLAGSHIP STOCK FACES</div>
      <div className="overflow-x-auto">
        <table className="num w-full text-left text-xs">
          <thead>
            <tr className="border-b border-line-subtle bg-canvas text-[10px] uppercase text-muted">
              <th scope="col" className="px-4 py-2.5">Stock</th>
              <th scope="col" className="px-3 py-2.5">Rival</th>
              <th scope="col" className="px-3 py-2.5 text-right">Days held</th>
              <th scope="col" className="px-3 py-2.5">Pair (majority first)</th>
              <th scope="col" className="px-4 py-2.5 text-right">Score</th>
            </tr>
          </thead>
          <tbody>
            {f.slots.map((s) => (
              <tr key={s.stock} className="h-10 border-b border-line-subtle last:border-0">
                <th scope="row" className="px-4 py-2 text-left font-bold">{s.stock}</th>
                <td className="px-3 py-2">{s.rival}</td>
                <td className="px-3 py-2 text-right">{s.rivalDaysHeld}</td>
                <td className="px-3 py-2">{pairName(s.stock, s.rival, s.stockPct)}</td>
                <td className={`px-4 py-2 text-right ${s.stockPct >= 50 ? "text-pos" : "text-warn"}`}>{signed(s.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="num border-t border-line-subtle px-4 py-2 text-[10px] text-muted">Days held counts trading sessions since the engine set this rival.</p>
    </div>
  );
}

function SwitchLog({ data }: { data: ProtocolState }) {
  return (
    <div className="overflow-hidden rounded-[4px] border border-line-subtle bg-surface">
      <div className={head}>PARTNER SWITCH LOG · LATEST 10</div>
      <table className="num w-full text-left text-xs">
        <thead>
          <tr className="border-b border-line-subtle text-[10px] uppercase text-muted">
            <th scope="col" className="px-4 py-2">Date</th><th scope="col" className="px-3 py-2">Stock</th><th scope="col" className="px-3 py-2">Switch</th>
          </tr>
        </thead>
        <tbody>
          {data.partnerSwitches.map((s, i) => (
            <tr key={i} className="border-b border-line-subtle last:border-0">
              <td className="px-4 py-2 text-ink2">{s.date}</td>
              <td className="px-3 py-2 font-semibold">{s.stock}</td>
              <td className="px-3 py-2">{s.from} → {s.to}</td>
            </tr>
          ))}
          {!data.partnerSwitches.length && <tr><td colSpan={3} className="px-4 py-3 text-muted">No switches yet.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Step chart of the ETH and BTC rival scores (-3 to +3) with USDC fixed at 0. */
function ScoreChart({ data }: { data: ProtocolState }) {
  const h = data.partnerScoreHistory ?? [];
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = 200, L = 30, R = 10, T = 12, B = 22;
  const n = h.length;
  if (n < 2) return null;
  const x = (i: number) => L + (i / (n - 1)) * (W - L - R);
  const y = (v: number) => T + ((3 - v) / 6) * (H - T - B);
  const step = (k: "ETH" | "BTC") => h.map((p, i) => `${i ? `L${x(i).toFixed(1)} ${y(h[i - 1][k]).toFixed(1)} ` : "M"}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(" ");
  const series = [
    { k: "ETH" as const, color: "var(--accent-primary)", dash: undefined },
    { k: "BTC" as const, color: "var(--accent-warning)", dash: "5 3" },
  ];
  const hv = hover ?? n - 1;
  // month labels at each month start; drop one that would sit within 60 units of the previous label
  const months = h.map((p, i) => ({ d: p.date.slice(0, 7), i })).filter((p, k, a) => k === 0 || p.d !== a[k - 1].d)
    .filter((p, k, a) => k === a.length - 1 || x(a[k + 1].i) - x(p.i) >= 60);
  return (
    <div className="space-y-3 rounded-[4px] border border-line-strong bg-surface p-4">
      <div className="num flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="font-bold">RIVAL SCORES · LAST {n} SESSIONS</span>
        <span className="flex gap-4">
          {series.map((s) => (
            <span key={s.k} className="inline-flex items-center gap-2">
              <svg width="14" height="4" aria-hidden="true"><line x1="0" y1="2" x2="14" y2="2" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} /></svg>
              {s.k} {signed(h[hv][s.k])}
            </span>
          ))}
          <span className="text-muted">USDC 0</span>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-none" role="img"
        aria-label={`ETH and BTC rival scores from ${h[0].date} to ${h[n - 1].date}: ETH now ${signed(h[n - 1].ETH)}, BTC now ${signed(h[n - 1].BTC)}`}
        onPointerMove={(e) => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; setHover(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1))))); }}
        onPointerLeave={() => setHover(null)}>
        {[-3, -1, 0, 1, 3].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--border-subtle)" strokeDasharray={v === 0 ? undefined : "2 3"} />
            <text x={L - 6} y={y(v) + 3} textAnchor="end" fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">{signed(v)}</text>
          </g>
        ))}
        {months.map((p) => <text key={p.i} x={x(p.i)} y={H - 5} textAnchor={p.i === 0 ? "start" : "middle"} fill="var(--text-muted)" fontSize="10" fontFamily="var(--font-mono)">{p.d}</text>)}
        {series.map((s) => <path key={s.k} d={step(s.k)} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dash} />)}
        {hover !== null && <line x1={x(hv)} x2={x(hv)} y1={T} y2={H - B} stroke="var(--text-muted)" />}
      </svg>
      <p className="num text-[10px] text-muted">{hover !== null ? h[hv].date : `Votes of ETH and BTC against USD on the Flagship horizons; USDC always scores 0.`}</p>
    </div>
  );
}

export function RivalsSurface() {
  const { data, error } = useProtocolState();
  return (
    <div className="mx-auto max-w-page space-y-8 px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="t-eyebrow">RIVALS · VIRAR FLAGSHIP</div>
          <h1 className="t-section mt-1">Which rival each stock faces today</h1>
        </div>
        {data && <span className="num text-xs text-muted">Engine data through {data.engineDate}</span>}
      </div>
      {!data ? (
        <p className="num text-sm text-muted">{error ? `Live state unavailable: ${(error as Error).message}` : "Syncing oracle rounds…"}</p>
      ) : (
        <>
          <Cards data={data} />
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Pairings data={data} />
            <ScoreChart data={data} />
          </div>
          <SwitchLog data={data} />
        </>
      )}
    </div>
  );
}
