"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { useProtocolState, useUi } from "@/components/providers";
import { REGIME_WORD, SCORE_PCT, pairName, pct, signed, signedPct, usd } from "@/lib/format";
import type { Backtest } from "@/lib/server/backtest";
import type { IndexState, ProtocolState, SlotState } from "@/lib/types";

const TensionWeb = dynamic(() => import("./TensionWeb"), { ssr: false, loading: () => <div className="h-[380px] sm:h-[430px]" /> });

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
    <div className="space-y-1.5 pt-2">
      <div className="grid grid-cols-3 gap-3">
        {tile("OOS CAGR (23-26)", pct(kpi.cagr), `ETH hold: ${pct(kpi.ethCagr)}`, "text-pos")}
        {tile("SHARPE RATIO", kpi.sharpe.toFixed(2), `Max DD: ${signedPct(kpi.maxDd)}`)}
        {tile("MGMT FEE", flagship ? pct(flagship.feeBps / 1e4, 2) : "–", "No token · 100% yield")}
      </div>
      <p className="num text-[10px] text-muted">{BACKTEST_NOTE} · Flagship Steady, out-of-sample, measured trading costs at ${kpi.fundSize / 1000}k.</p>
    </div>
  );
}

function Capsule({ slot, simScore, apy, onReset }: { slot?: SlotState; simScore: number | null; apy?: number; onReset: () => void }) {
  const score = simScore ?? slot?.score ?? -1;
  const stockPct = SCORE_PCT[score];
  const rivalPct = 100 - stockPct;
  const rival = slot?.rival ?? "USDC";
  const stock = slot?.stock ?? "–";
  const top = stockPct === 0 ? 6 : stockPct === 100 ? 94 : stockPct;
  const pair = pairName(stock, rival, stockPct);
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
      <div className="capsule flex h-[340px] w-56 flex-col items-center justify-between p-6 text-center"
        aria-label={slot ? `${pair}: ${stockPct}% ${stock}, ${rivalPct}% ${rival}, score ${signed(score)}${simScore !== null ? " (simulated)" : ""}` : "Loading slot"} role="img">
        <div className="capsule-wave" style={{ top: `${top}%` }} />
        <div className="num relative z-10 rounded-full border border-line-strong px-2.5 py-1 text-[11px] uppercase tracking-wider text-ink" style={{ background: "color-mix(in srgb, var(--bg-canvas) 75%, transparent)" }}>
          {slot ? pair : "–"}
        </div>
        <div className="relative z-10 my-auto space-y-1" style={{ color: stockPct <= 50 ? "var(--capsule-text)" : "var(--text-primary)" }}>
          <div className="font-display text-4xl font-extrabold leading-none">{slot ? `${stockPct}%` : "–"}</div>
          <div className="num text-[11px] uppercase tracking-wider opacity-90">STOCK WEIGHT</div>
          <div className="num text-[11px] opacity-80">
            {rivalPct}% {rival}
            {rival === "USDC" && apy != null ? ` (${pct(apy, 2)} APY)` : ""}
          </div>
        </div>
        <div className="num relative z-10 text-[10px] uppercase tracking-widest" style={{ color: "var(--capsule-text)" }}>
          SCORE {signed(score)} · {REGIME_WORD[score]}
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
    <div className="space-y-5 rounded-[4px] border border-line-strong bg-surface p-5 lg:col-span-4">
      <div className="flex items-center justify-between gap-3 border-b border-line-subtle pb-3">
        <div>
          <div className="t-label text-accent" style={{ color: "var(--accent-primary)" }}>INTERACTIVE TACK SIMULATOR</div>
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

function CapsuleHero({ kpi, data }: { kpi: Kpi; data?: ProtocolState }) {
  const flagship = data?.indexes.find((x) => x.dynamicPartners);
  const [sel, setSel] = useState(0);
  const [sim, setSim] = useState<number | null>(null);
  return (
    <section className="hero-grid relative border-b border-line-subtle">
      <div className="mx-auto max-w-page px-4 py-12 sm:px-6 lg:py-16">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-5">
            <div className="t-eyebrow inline-flex rounded-[2px] border border-line-strong bg-surface px-3 py-1">AUTO-ROTATING REGIME VAULTS · BASE</div>
            <h1 className="t-hero">Every stock picks its strongest rival.</h1>
            <p className="text-base leading-relaxed text-ink2 sm:text-lg">
              Virar pairs Coinbase tokenized stocks with ETH, cbBTC or USDC. When the stock leads, the slot holds the stock. When the rival leads, it rotates into the rival, and idle USDC earns Aave yield. The majority asset is always written first.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link href="/deposit" className={primaryCta}>Deposit USDC on Base →</Link>
              <Link href="/indexes" className={secondaryCta}>Inspect 8 live slots</Link>
            </div>
            <KpiStrip kpi={kpi} flagship={flagship} />
          </div>
          <Capsule slot={flagship?.slots[sel]} simScore={sim} apy={data?.aaveUsdcApy} onReset={() => setSim(null)} />
          <Simulator flagship={flagship} sel={sel} setSel={setSel} simScore={sim} setSim={setSim} />
        </div>
      </div>
    </section>
  );
}

function WebHero({ data }: { data?: ProtocolState }) {
  const flagship = data?.indexes.find((x) => x.dynamicPartners);
  return (
    <section className="relative overflow-hidden border-b border-line-subtle">
      <div className="mx-auto grid max-w-page grid-cols-1 items-center gap-8 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:py-16">
        <div className="z-10 space-y-5 lg:col-span-5">
          <div className="t-eyebrow">EQUITIES ↔ CRYPTO · ONE SHARED VAULT</div>
          <h1 className="t-hero">Two asset classes, held in balance by rules.</h1>
          <p className="text-base leading-relaxed text-ink2">
            Each Flagship slot sits between its stock and its rival. Equal risk contribution sizes the slots so each adds the same risk, and the whole index scales into USDC when forecast volatility runs above target.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link href="/indexes" className={primaryCta}>Explore Partner Board</Link>
            <Link href="/deposit" className={secondaryCta}>Deposit</Link>
          </div>
        </div>
        <div className="relative overflow-hidden rounded-[4px] border border-line-strong bg-surface lg:col-span-7">
          <TensionWeb slots={flagship?.slots ?? []} />
          <div className="num absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-line-strong px-3.5 py-2 text-[11px] backdrop-blur-md" style={{ background: "color-mix(in srgb, var(--bg-canvas) 82%, transparent)" }}>
            <span>DRAG TO ROTATE · {flagship?.slots.length ?? 8} SLOTS</span>
            <span className="text-accent">VOL TARGET: {flagship ? pct(flagship.volTarget, 0) : "–"} ANN.</span>
          </div>
        </div>
      </div>
    </section>
  );
}

function WakeHero({ data }: { data?: ProtocolState }) {
  const flagship = data?.indexes.find((x) => x.dynamicPartners);
  return (
    <section className="relative border-b border-line-subtle">
      <div className="mx-auto max-w-page px-4 py-12 sm:px-6 lg:py-16">
        <div className="mx-auto mb-10 max-w-3xl space-y-4 text-center">
          <div className="t-eyebrow">LONGITUDINAL REGIME AXIS · RIVAL VS STOCK</div>
          <h1 className="t-hero">Every slot, placed between its stock and its rival.</h1>
          <p className="text-sm text-ink2 sm:text-base">Each line plots a Flagship slot&apos;s live position between 100% rival (left) and 100% stock (right).</p>
        </div>
        <div className="relative mx-auto max-w-4xl rounded-[4px] border border-line-strong bg-surface p-6 sm:p-8">
          <div className="num mb-4 flex justify-between border-b border-line-subtle pb-4 text-xs font-bold">
            <span className="text-warn">← 100% RIVAL (ETH / cbBTC / USDC)</span>
            <span className="hidden text-muted sm:inline">50 / 50</span>
            <span className="text-pos">100% STOCK →</span>
          </div>
          <div className="space-y-4">
            {(flagship?.slots ?? []).map((s) => (
              <div key={s.stock} className="num space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="font-bold">{pairName(s.stock, s.rival, s.stockPct)}</span>
                  <span className="text-ink2">{s.stockPct}% {s.stock} · {100 - s.stockPct}% {s.rival}</span>
                </div>
                <div className="relative flex h-3 items-center overflow-hidden rounded-[2px] border border-line-subtle bg-canvas"
                  role="img" aria-label={`${s.stock}: ${s.stockPct}% stock`}>
                  <div className="h-full transition-all duration-500" style={{ width: `${s.stockPct}%`, background: "linear-gradient(90deg, var(--accent-secondary), var(--accent-primary))" }} />
                  <div className="absolute inset-y-0 left-1/2 w-px bg-[var(--text-muted)]" />
                </div>
              </div>
            ))}
            {!flagship && <div className="t-data text-muted">Syncing oracle rounds…</div>}
          </div>
        </div>
      </div>
    </section>
  );
}

function SwissHero({ kpi, data }: { kpi: Kpi; data?: ProtocolState }) {
  const f = data?.indexes.find((x) => x.dynamicPartners);
  const stocks = f ? f.slots.reduce((a, s) => a + s.weight * (s.stockPct / 100), 0) : null;
  const crypto = f ? f.slots.reduce((a, s) => a + (s.rival === "USDC" ? 0 : s.weight * (1 - s.stockPct / 100)), 0) : null;
  const leaders = f ? f.slots.filter((s) => s.stockPct >= 50).map((s) => s.stock) : [];
  return (
    <section className="relative border-b border-line-subtle">
      <div className="mx-auto grid max-w-page grid-cols-1 lg:grid-cols-12">
        <div className="flex flex-col justify-between border-b border-line-subtle p-8 sm:p-12 lg:col-span-6 lg:border-b-0 lg:border-r lg:p-16">
          <div className="space-y-6">
            <div className="num text-xs uppercase tracking-widest text-muted">SYSTEMATIC REGIME ROTATION ON BASE</div>
            <h1 className="font-display text-4xl font-bold leading-[1.03] tracking-tight sm:text-6xl">Clarity, across every stock-vs-crypto pair.</h1>
            <p className="max-w-lg text-base leading-relaxed text-ink2">
              Virar replaces discretionary timing with a rules-based 21/63/252-day trend engine. Opposite trades across all six indexes net inside one shared vault before touching DEX liquidity.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 pt-8">
            <Link href="/deposit" className="num rounded-[3px] bg-[var(--text-primary)] px-5 py-3 text-xs font-semibold text-canvas">Deposit</Link>
            <Link href="/indexes" className="num rounded-[3px] border border-line-strong px-5 py-3 text-xs font-semibold">Inspect live telemetry</Link>
          </div>
        </div>
        <div className="hero-grid flex flex-col justify-center bg-surface p-8 sm:p-12 lg:col-span-6 lg:p-16">
          <div className="mx-auto w-full max-w-md space-y-5 rounded-[6px] border border-line-strong bg-canvas p-6" style={{ boxShadow: "var(--shadow-popover)" }}>
            <div className="num flex items-center justify-between text-xs">
              <span className="text-muted">LIVE FLAGSHIP SPLIT</span>
              <span className="rounded-[2px] bg-accent px-2 py-0.5 text-on-accent">STEADY {f ? pct(f.volTarget, 0) : "–"} VOL</span>
            </div>
            <div className="num grid grid-cols-2 gap-4">
              <div>
                <div className="text-3xl font-bold">{pct(stocks)}</div>
                <div className="text-[11px] text-muted">STOCKS{leaders.length ? ` (${leaders.slice(0, 3).join(", ")}${leaders.length > 3 ? "…" : ""})` : ""}</div>
              </div>
              <div>
                <div className="text-3xl font-bold text-accent">{pct(f?.usdcWeight)}</div>
                <div className="text-[11px] text-muted">USDC (AAVE V3 YIELD)</div>
              </div>
            </div>
            {crypto != null && crypto > 0.0005 && <div className="num text-[11px] text-muted">ETH and cbBTC legs: {pct(crypto)}</div>}
            <div className="num space-y-1 border-t border-line-subtle pt-4 text-xs">
              <div className="text-[10px] text-muted">FLAGSHIP NAV / SHARE</div>
              <div className="text-2xl font-bold">{f ? usd(f.navPerShare, 4) : "–"}</div>
              <div className="text-[10px] text-muted">Backtested OOS CAGR {pct(kpi.cagr)} · {BACKTEST_NOTE}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Hero({ kpi }: { kpi: Kpi }) {
  const { archetype } = useUi();
  const { data } = useProtocolState();
  if (archetype === "MONOLITH") return <WebHero data={data} />;
  if (archetype === "WAKE") return <WakeHero data={data} />;
  if (archetype === "EDITORIAL") return <SwissHero kpi={kpi} data={data} />;
  return <CapsuleHero kpi={kpi} data={data} />;
}
