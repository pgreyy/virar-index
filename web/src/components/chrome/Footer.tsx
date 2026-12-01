"use client";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { LOGO_PATHS, LogoMark } from "@/components/Logo";
import { useLiveState } from "@/components/providers";
import { C, EXPLORER } from "@/lib/contracts";
import { localTime, pct, relTime, short, usd } from "@/lib/format";
import type { RebalanceEntry } from "@/lib/types";
import { Beacon, STATE_COPY } from "./StatusStrip";

export const DISCLOSURE =
  "Tokenized stocks are tracking certificates with no voting rights or cash dividends. Backtested figures are historical simulations, not a promise of future results. Not available to US persons.";

export function useRebalances() {
  return useQuery<{ entries: RebalanceEntry[]; error?: string }>({
    queryKey: ["rebalances"],
    queryFn: async () => (await fetch("/api/rebalances")).json(),
    refetchInterval: 300_000,
  });
}

/** Tiled logo marks: 40px on a `cell` grid, alternate rows offset half a cell, each rotated -12°. */
function MarkPattern({ id, cell }: { id: string; cell: number }) {
  const s = 40 / 44;
  const mark = (x: number, y: number) => (
    <g transform={`translate(${x} ${y}) rotate(-12 20 20) scale(${s})`}>
      {Object.values(LOGO_PATHS).map((d) => <path key={d} d={d} fill="var(--text-muted)" />)}
    </g>
  );
  return (
    <pattern id={id} width={cell} height={cell * 2} patternUnits="userSpaceOnUse">
      {mark((cell - 40) / 2, (cell - 40) / 2)}
      {mark((cell - 40) / 2 + cell / 2, (cell - 40) / 2 + cell)}
      {mark((cell - 40) / 2 - cell / 2, (cell - 40) / 2 + cell)}
    </pattern>
  );
}

function PatternLayer({ cell, opacityVar, maskStyle }: { cell: number; opacityVar: string; maskStyle?: React.CSSProperties }) {
  const id = `virar-marks-${cell}-${opacityVar.replace(/\W/g, "")}`;
  return (
    <svg className="pattern-drift absolute" style={{ inset: -cell * 2, width: `calc(100% + ${cell * 4}px)`, height: `calc(100% + ${cell * 4}px)`, opacity: `var(${opacityVar})`, ...maskStyle }} aria-hidden="true">
      <defs><MarkPattern id={id} cell={cell} /></defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

export function Footer() {
  const { state, data } = useLiveState();
  const reb = useRebalances();
  const last = reb.data?.entries?.[0];
  const band = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const [spotOk, setSpotOk] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setSpotOk(window.matchMedia("(hover: hover) and (pointer: fine)").matches && !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  const col = "t-label mb-4";
  const link = "text-sm text-ink2 hover:text-ink hover:underline underline-offset-4 decoration-1";
  const row = (k: string, v: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-4 border-b border-line-subtle py-2 t-data">
      <span className="text-muted">{k}</span>
      <span className="text-ink">{v}</span>
    </div>
  );
  const mask = { WebkitMaskImage: "radial-gradient(120% 90% at 50% 100%, #000 30%, transparent 75%)", maskImage: "radial-gradient(120% 90% at 50% 100%, #000 30%, transparent 75%)" };

  return (
    <footer className="relative mt-16 overflow-hidden border-t border-line-subtle bg-canvas">
      <div className="mx-auto grid max-w-page grid-cols-2 gap-10 px-4 pb-12 pt-16 sm:px-6 lg:grid-cols-12">
        <div className="col-span-2 space-y-4 lg:col-span-4">
          <div className="flex items-center gap-3">
            <LogoMark size={36} />
            <span className="font-display text-lg font-bold">VIRAR INDEX</span>
          </div>
          <p className="text-sm text-ink2">Stock-vs-crypto pair indexes on Base.</p>
          <div className="num inline-flex items-center gap-2 rounded-full border border-line-strong px-3 py-1 text-[11px]">
            <Beacon state={state} />
            <span className="font-semibold">{STATE_COPY[state].short}</span>
            <span className="text-muted">· next signal {data ? localTime(data.nextSignalUtc) : "23:30 UTC"}</span>
          </div>
        </div>
        <div className="lg:col-span-2">
          <div className={col}>Product</div>
          <ul className="space-y-2.5">
            <li><Link className={link} href="/">Overview</Link></li>
            <li><Link className={link} href="/indexes">Indexes</Link></li>
            <li><Link className={link} href="/indexes#partner-board">Partner Board</Link></li>
            <li><Link className={link} href="/deposit">Deposit</Link></li>
          </ul>
        </div>
        <div className="lg:col-span-2">
          <div className={col}>Protocol</div>
          <ul className="space-y-2.5">
            <li><Link className={link} href="/docs/paper">Technical paper</Link></li>
            <li><Link className={link} href="/docs/glossary">Glossary</Link></li>
            <li><Link className={link} href="/docs/contracts">Contracts</Link></li>
            <li><Link className={link} href="/docs/risks">Risks</Link></li>
          </ul>
        </div>
        <div className="col-span-2 lg:col-span-4">
          <div className={col}>Live</div>
          {row("Total TVL", data ? usd(data.vault.totalTvl) : "–")}
          {row("Indexes", data ? data.indexes.length : "–")}
          {row("Aave USDC APY", data ? pct(data.aaveUsdcApy, 2) : "–")}
          {row(
            "Last rebalance",
            last ? (
              <a className="hover:underline" href={`${EXPLORER}/tx/${last.tx}`} target="_blank" rel="noreferrer">{relTime(last.time)} ↗</a>
            ) : reb.isLoading ? "–" : "none yet",
          )}
          <div className="t-data mt-4 flex items-center gap-2 text-muted">
            <span>VirarVault {short(C.VirarVault)}</span>
            <button className="rounded-[2px] border border-line-strong px-1.5 text-[10px] text-ink2"
              onClick={() => { navigator.clipboard?.writeText(C.VirarVault); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
              {copied ? "COPIED" : "COPY"}
            </button>
            <a className="text-ink2 hover:text-ink hover:underline" href={`${EXPLORER}/address/${C.VirarVault}`} target="_blank" rel="noreferrer">Blockscout ↗</a>
          </div>
        </div>
      </div>

      <div className="relative">
        <div className="pointer-events-none absolute inset-0 overflow-hidden" style={mask} aria-hidden="true">
          <div className="hidden sm:block"><PatternLayer cell={112} opacityVar="--pattern-opacity" /></div>
          <div className="sm:hidden"><PatternLayer cell={84} opacityVar="--pattern-opacity" /></div>
          {spotOk && spot && (
            <div className="hidden sm:block">
              <PatternLayer cell={112} opacityVar="--spot-opacity" maskStyle={{
                ["--spot-opacity" as string]: 0.14,
                WebkitMaskImage: `radial-gradient(160px at ${spot.x + 224}px ${spot.y + 224}px, #000 0%, #000 60%, transparent 100%)`,
                maskImage: `radial-gradient(160px at ${spot.x + 224}px ${spot.y + 224}px, #000 0%, #000 60%, transparent 100%)`,
              }} />
            </div>
          )}
        </div>
        <div className="num relative mx-auto flex max-w-page flex-col justify-between gap-4 px-4 py-6 text-[11px] text-muted sm:flex-row sm:px-6">
          <p className="max-w-[880px] leading-relaxed">{DISCLOSURE}</p>
          <p className="shrink-0">© 2026 Virar Index · Built on Base · @pgreyy</p>
        </div>
        <div
          ref={band}
          className="relative overflow-hidden"
          onPointerMove={(e) => { if (!spotOk || !band.current) return; const r = band.current.getBoundingClientRect(); setSpot({ x: e.clientX - r.left, y: e.clientY - r.top + 80 }); }}
          onPointerLeave={() => setSpot(null)}
        >
          <svg className="pointer-events-none mx-auto block w-full" height="12" viewBox="9.6 32.6 25.1 7.4" preserveAspectRatio="none" aria-hidden="true">
            <path d={LOGO_PATHS.hull} fill="none" stroke="var(--border-strong)" strokeOpacity="0.4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
          </svg>
          <div aria-hidden="true" className="select-none whitespace-nowrap text-center font-display font-extrabold"
            style={{ fontSize: "clamp(120px, 24vw, 380px)", letterSpacing: "-0.04em", lineHeight: 0.8, marginBottom: "-0.12em", color: "var(--text-primary)", opacity: "var(--wordmark-opacity)" }}>
            VIRAR
          </div>
        </div>
      </div>
    </footer>
  );
}
