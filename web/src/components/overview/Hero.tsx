"use client";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { useProtocolState } from "@/components/providers";
import { REGIME_WORD, SCORE_PCT, pairName, pct, signed, signedPct } from "@/lib/format";
import type { Backtest } from "@/lib/server/backtest";
import type { IndexState, SlotState } from "@/lib/types";

type Kpi = Backtest["kpi"];
const SCORES = [-3, -1, 1, 3] as const;
export const BACKTEST_NOTE = "Backtested, not a promise";

const primaryCta = "num inline-flex items-center rounded-[4px] bg-accent px-5 py-3 text-xs font-semibold uppercase tracking-wider text-on-accent transition-transform hover:-translate-y-0.5";
const secondaryCta = "num inline-flex items-center rounded-[4px] border border-line-strong bg-surface px-5 py-3 text-xs font-semibold uppercase tracking-wider text-ink";

function KpiStrip({ kpi, flagship }: { kpi: Kpi; flagship?: IndexState }) {
  const tile = (label: string, value: string, sub: string, tone = "text-ink") => (
    <div className="rounded-[4px] border border-line-subtle bg-surface p-3.5">
      <div className="t-label">{label}</div>
      <div className={`t-kpi mt-0.5 ${tone}`}>{value}</div>
      <div className="num text-[10px] text-muted">{sub}</div>
    </div>
  );
  return (
    <div className="space-y-1.5 pt-6">
      <div className="grid grid-cols-3 gap-3">
        {tile("OOS CAGR (23-26)", pct(kpi.cagr), `ETH hold: ${pct(kpi.ethCagr)}`, "text-pos")}
        {tile("SHARPE RATIO", kpi.sharpe.toFixed(2), `Max DD: ${signedPct(kpi.maxDd)}`)}
        {tile("MGMT FEE", flagship ? pct(flagship.feeBps / 1e4, 2) : "–", "No token · 100% yield")}
      </div>
      <p className="num text-[10px] text-muted">{BACKTEST_NOTE} · Flagship Steady, out-of-sample, measured trading costs at ${kpi.fundSize / 1000}k.</p>
    </div>
  );
}

/** The fill's top edge as a fraction of the capsule height (the wave is square, so the edge stays level as it spins). */
const fillTop = (stockPct: number) => (stockPct === 0 ? 0.06 : stockPct === 100 ? 0.94 : stockPct / 100);

function Capsule({ slot, simScore, apy, onReset }: { slot?: SlotState; simScore: number | null; apy?: number; onReset: () => void }) {
  const score = simScore ?? slot?.score ?? -1;
  const stockPct = SCORE_PCT[score];
  const rivalPct = 100 - stockPct;
  const rival = slot?.rival ?? "USDC";
  const stock = slot?.stock ?? "–";
  const top = fillTop(stockPct);
  const pair = pairName(stock, rival, stockPct);

  // each text line takes the capsule text color over the fill and text-primary over the empty part
  const shell = useRef<HTMLDivElement>(null);
  const lines = useRef<(HTMLElement | null)[]>([]);
  const [overFill, setOverFill] = useState<boolean[]>([]);
  useLayoutEffect(() => {
    const s = shell.current;
    if (!s) return;
    const box = s.getBoundingClientRect();
    setOverFill(lines.current.map((el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return (r.top + r.height / 2 - box.top) / box.height > top;
    }));
  }, [top, slot, score, apy]);
  const color = (i: number) => (overFill[i] ? "var(--capsule-text)" : "var(--text-primary)");

  return (
    <div className="flex flex-col items-center justify-center lg:col-span-3">
      <div className="num mb-3 flex items-center gap-2 text-[10px] uppercase tracking-widest">
        {simScore === null ? (
          <span className="text-muted">LIVE SLOT EQUILIBRIUM</span>
        ) : (
          <>
            <span className="font-semibold text-warn">SIMULATED</span>
            <button onClick={onReset} className="text-accent underline underline-offset-4">Reset to live</button>
          </>
        )}
      </div>
      <div ref={shell} className="capsule h-[408px] w-[269px]" role="img"
        aria-label={slot ? `${pair}: ${stockPct}% ${stock}, ${rivalPct}% ${rival}, score ${signed(score)}${simScore !== null ? " (simulated)" : ""}` : "Loading slot"}>
        <div className="capsule-wave" style={{ top: `${top * 100}%` }} />
        {/* safe inner box: 20% clear of the curved top and bottom */}
        <div className="absolute inset-x-[10%] bottom-[20%] top-[20%] z-10 flex flex-col items-center justify-between text-center">
          <div className="num rounded-full border border-line-strong px-2.5 py-1 text-[11px] uppercase tracking-wider text-ink" style={{ background: "color-mix(in srgb, var(--bg-canvas) 75%, transparent)" }}>
            {slot ? pair : "–"}
          </div>
          <div className="space-y-1">
            <div ref={(e) => { lines.current[0] = e; }} className="font-display text-4xl font-extrabold leading-none" style={{ color: color(0) }}>{slot ? `${stockPct}%` : "–"}</div>
            <div ref={(e) => { lines.current[1] = e; }} className="num text-[10px] uppercase tracking-wider" style={{ color: color(1) }}>STOCK WEIGHT</div>
            <div ref={(e) => { lines.current[2] = e; }} className="num text-[10px] leading-snug" style={{ color: color(2) }}>
              {rivalPct}% {rival}
              {rival === "USDC" && apy != null ? ` (${pct(apy, 2)} APY)` : ""}
            </div>
          </div>
          <div ref={(e) => { lines.current[3] = e; }} className="num max-w-full text-[10px] uppercase leading-snug tracking-widest" style={{ color: color(3) }}>
            SCORE {signed(score)} · {REGIME_WORD[score]}
          </div>
        </div>
      </div>
    </div>
  );
}

function Simulator({ flagship, sel, setSel, simScore, setSim }: {
  flagship?: IndexState; sel: number; setSel: (i: number) => void; simScore: number | null; setSim: (s: number | null) => void;
}) {
  const slot = flagship?.slots[sel];
  const score = simScore ?? slot?.score ?? -1;
  const idx = SCORES.indexOf(score as (typeof SCORES)[number]);
  const h = slot?.horizons ?? [21, 63, 252];
  const deltas = slot ? [slot.ratioDelta.d21, slot.ratioDelta.d63, slot.ratioDelta.d252] : [];
  const stockPct = SCORE_PCT[score];
  const pair = slot ? pairName(slot.stock, slot.rival, stockPct) : "–";
  return (
    <div className="flex flex-col justify-between gap-5 rounded-[4px] border border-line-strong bg-surface p-5 lg:col-span-4 lg:min-h-[408px]">
      <div className="flex items-center justify-between gap-3 border-b border-line-subtle pb-3">
        <div>
          <div className="t-label" style={{ color: "var(--accent-primary)" }}>INTERACTIVE TACK SIMULATOR</div>
          <div className="t-panel">Scrub ratio R(t) across 3 horizons</div>
        </div>
        <span className="num whitespace-nowrap rounded-[2px] bg-subtle px-2 py-0.5 text-[11px] text-ink2">{h.join(" / ")}d</span>
      </div>
      <div className="num no-scrollbar flex gap-1.5 overflow-x-auto text-xs lg:grid lg:grid-cols-4" role="tablist" aria-label="Flagship slots">
        {(flagship?.slots ?? Array.from({ length: 8 }, () => null)).map((s, i) => (
          <button key={i} role="tab" aria-selected={i === sel} onClick={() => { setSel(i); setSim(null); }} disabled={!s}
            className={`shrink-0 rounded-[2px] px-3 py-1.5 lg:px-0 ${i === sel ? "bg-accent font-semibold text-on-accent" : "border border-line-subtle bg-canvas text-ink2"}`}>
            {s?.stock ?? "…"}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        <div className="num flex justify-between text-xs">
          <span className="text-ink2">Relative trend strength</span>
          <span className="font-semibold text-accent">Score {signed(score)} ({stockPct}% stock / {100 - stockPct}% rival)</span>
        </div>
        <input className="tack" type="range" min={0} max={3} step={1} value={idx < 0 ? 1 : idx}
          onChange={(e) => { const s = SCORES[Number(e.target.value)]; setSim(slot && s === slot.score ? null : s); }}
          role="slider" aria-label="Score" aria-valuemin={-3} aria-valuemax={3} aria-valuenow={score}
          aria-valuetext={`Score ${score < 0 ? "minus" : "plus"} ${Math.abs(score)}, ${stockPct} percent stock`} />
        <div className="num flex justify-between text-[10px] text-muted">
          <span>-3 (0% stk)</span><span>-1 (33% stk)</span><span>+1 (67% stk)</span><span>+3 (100% stk)</span>
        </div>
      </div>
      <div className="num grid grid-cols-3 gap-2 text-xs">
        {h.map((hz, i) => {
          const d = deltas[i];
          const up = d != null && d >= 0;
          return (
            <div key={hz} className="rounded-[3px] border border-line-subtle bg-canvas p-2.5">
              <div className="text-[10px] text-muted">{hz}D WINDOW</div>
              <div className={`mt-0.5 font-bold ${simScore !== null || d == null ? "text-muted" : up ? "text-pos" : "text-warn"}`}>
                {simScore !== null || d == null ? "–" : `${up ? "▲" : "▼"} ${signedPct(d)}`}
              </div>
            </div>
          );
        })}
      </div>
      <div className="num flex items-center justify-between gap-2 rounded-[3px] border border-line-subtle bg-canvas p-3 text-[11px] text-ink2">
        <span>Majority-first pair naming:</span>
        <strong className="text-ink">{pair}{slot ? ` (${stockPct >= 50 ? slot.stock : slot.rival} leads)` : ""}</strong>
      </div>
    </div>
  );
}

export function Hero({ kpi }: { kpi: Kpi }) {
  const { data } = useProtocolState();
  const flagship = data?.indexes.find((x) => x.dynamicPartners);
  const [sel, setSel] = useState(0);
  const [sim, setSim] = useState<number | null>(null);
  return (
    // fills the first screen below the header (64px) and ticker (32px) from md up; grows if the content is taller
    <section className="hero-grid relative flex flex-col justify-center border-b border-line-subtle md:min-h-[calc(100svh-96px)]">
      <div className="mx-auto w-full max-w-page px-4 py-12 sm:px-6 lg:py-16">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-5">
            <div className="t-eyebrow inline-flex rounded-[2px] border border-line-strong bg-surface px-3 py-1">AUTO-ROTATING REGIME VAULTS · BASE</div>
            <h1 className="t-hero">Every stock picks its strongest rival.</h1>
            <p className="text-base leading-relaxed text-ink2 sm:text-lg">
              Virar pairs Coinbase tokenized stocks with <strong className="font-bold text-ink">ETH, cbBTC or USDC</strong>. When the stock leads, the slot holds the stock. When the rival leads, it rotates into the rival, and idle USDC earns Aave yield. The majority asset is always written first.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/deposit" className={primaryCta}>Deposit USDC on Base →</Link>
              <Link href="/rivals" className={secondaryCta}>Inspect 8 live slots</Link>
            </div>
            <KpiStrip kpi={kpi} flagship={flagship} />
          </div>
          <Capsule slot={flagship?.slots[sel]} simScore={sim} apy={data?.aaveUsdcApy} onReset={() => setSim(null)} />
          <Simulator flagship={flagship} sel={sel} setSel={setSel} simScore={sim} setSim={setSim} />
        </div>
      </div>
      <div className="scroll-cue absolute bottom-6 left-1/2 hidden h-10 w-px -translate-x-1/2 md:block" aria-hidden="true" />
    </section>
  );
}
