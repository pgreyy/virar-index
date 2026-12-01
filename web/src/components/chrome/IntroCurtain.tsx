"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LogoMark } from "@/components/Logo";
import { SHOW_INTRO, useUi } from "@/components/providers";

const TOTAL_MS = 1800;

/** First-visit intro (the head script sets html[data-intro]); replayable from the nav; skipped under reduced motion. */
export function IntroCurtain() {
  const { introKey } = useUi();
  const [progress, setProgress] = useState(0);
  const [gone, setGone] = useState(false);
  const raf = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const dismiss = useCallback(() => {
    setGone(true);
    try { localStorage.setItem("virar-intro-seen", "1"); } catch { /* private mode */ }
    if (timer.current) clearTimeout(timer.current);
    if (raf.current) cancelAnimationFrame(raf.current);
    setTimeout(() => { delete document.documentElement.dataset.intro; }, 850);
  }, []);

  const run = useCallback(() => {
    setGone(false);
    setProgress(0);
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / TOTAL_MS);
      setProgress(p);
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    timer.current = setTimeout(dismiss, TOTAL_MS);
  }, [dismiss]);

  useEffect(() => {
    if (document.documentElement.dataset.intro === "1") run();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && document.documentElement.dataset.intro === "1") dismiss(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, dismiss]);

  useEffect(() => {
    if (introKey === 0 || !SHOW_INTRO) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.documentElement.dataset.intro = "1";
    run();
  }, [introKey, run]);

  if (!SHOW_INTRO) return null;
  const angle = -33 * (1 - progress) + 3 * Math.sin(progress * Math.PI);
  const status = progress < 0.45 ? "MEASURING RELATIVE MOMENTUM ACROSS 3 HORIZONS" : progress < 0.85 ? "VIRAR DE BORDO · EXECUTING CLEAN TACK" : "HEADING LOCKED · BASE VAULTS READY";
  const lines = [-3, -2, -1, 0, 1, 2, 3].map((i) => {
    const pts: string[] = [];
    for (let x = 20; x <= 400; x += 10) {
      const dx = (x - 210) / 140;
      const y = 130 + i * 16 - Math.abs(dx) * 38 * progress + Math.sin(x * 0.03 + progress * 9 + i) * 5 * (1 - progress * 0.6);
      pts.push(`${x},${y.toFixed(1)}`);
    }
    return { i, d: `M${pts.join(" L")}` };
  });

  return (
    <div id="intro" className={`intro fixed inset-0 z-50 flex-col items-center justify-between bg-canvas p-6 sm:p-10 ${gone ? "gone" : ""}`} role="dialog" aria-label="Intro">
      <div className="num flex w-full max-w-page items-center justify-between text-xs text-muted">
        <span>BASE MAINNET</span>
        <button onClick={dismiss} className="rounded-[2px] border border-line-strong px-3 py-1.5 text-ink">Skip intro [Esc]</button>
      </div>
      <div className="relative my-auto flex max-w-2xl flex-col items-center text-center">
        <div className="relative h-[180px] w-[300px] sm:h-[240px] sm:w-[420px]">
          <svg viewBox="0 0 420 240" className="absolute inset-0 h-full w-full" aria-hidden="true">
            <line x1="210" y1="16" x2="210" y2="224" stroke="var(--border-strong)" strokeDasharray="4 4" />
            {lines.map((l) => (
              <path key={l.i} d={l.d} fill="none" stroke={l.i === 0 ? "var(--accent-primary)" : "var(--border-strong)"} strokeOpacity={l.i === 0 ? 0.55 : 0.4} strokeWidth={l.i === 0 ? 1.5 : 1} />
            ))}
          </svg>
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" style={{ transform: `translate(-50%, -50%) rotate(${angle}deg)` }}>
            <LogoMark size={104} />
          </div>
        </div>
        <div className="mt-4 space-y-2">
          <div className="t-eyebrow">VIRAR DE BORDO · TACKING ACROSS REGIMES</div>
          <h2 className="font-display text-2xl font-bold tracking-tight sm:text-4xl">
            Hold the stock while it leads.<br />Rotate into its rival when it does not.
          </h2>
        </div>
      </div>
      <div className="num flex w-full max-w-page items-center justify-between text-[11px] text-muted">
        <span>{status}</span>
        <div className="h-1 w-32 overflow-hidden rounded-full bg-[var(--border-subtle)]">
          <div className="h-full bg-accent" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      </div>
    </div>
  );
}
