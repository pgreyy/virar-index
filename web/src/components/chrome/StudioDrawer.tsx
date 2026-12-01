"use client";
import { useEffect, useState } from "react";
import { SHOW_STUDIO, useUi, type FontPair, type LiveState } from "@/components/providers";
import { PALETTES, fontPairings } from "@/lib/tokens";
import { ARCHETYPES } from "./ArchetypeRibbon";

const FONT_LABEL: Record<FontPair, { name: string; detail: string }> = {
  ARCHITECTURAL: { name: "Architectural Regatta", detail: "Syne + Plus Jakarta Sans + JetBrains Mono" },
  EDITORIAL: { name: "Nautical Editorial Serif", detail: "Cormorant Garamond + Inter + IBM Plex Mono" },
  SWISS_QUANT: { name: "Swiss Quantitative Terminal", detail: "Space Grotesk + Inter + Space Mono" },
};
const STATES: { id: LiveState; label: string }[] = [
  { id: "LIVE", label: "● Live in-session" },
  { id: "LOADING", label: "◌ Syncing rounds" },
  { id: "QUEUED", label: "◷ Off-hours queue" },
  { id: "GUARD", label: "⚠ Basis guard" },
  { id: "STALE", label: "■ Feeds paused" },
];

/** Presentation-only controls. They never change data; the state buttons only preview the status strip looks. */
export function StudioDrawer() {
  const ui = useUi();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") ui.setStudioOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ui]);
  if (!SHOW_STUDIO) return null;
  const card = (on: boolean) => `rounded-[3px] border bg-canvas p-2.5 text-left ${on ? "border-accent text-ink" : "border-line-subtle text-ink2"}`;
  const head = "num text-[11px] uppercase text-muted";

  return (
    <>
      <div onClick={() => ui.setStudioOpen(false)} aria-hidden="true"
        className={`fixed inset-0 z-40 transition-opacity duration-300 ${ui.studioOpen ? "opacity-100" : "pointer-events-none opacity-0"}`}
        style={{ background: "var(--overlay-backdrop)" }} />
      <aside role="dialog" aria-label="Design and State Studio" aria-hidden={!ui.studioOpen}
        className={`fixed bottom-0 right-0 top-0 z-50 w-full max-w-[448px] space-y-6 overflow-y-auto border-l border-line-strong bg-surface p-6 transition-transform duration-300 ${ui.studioOpen ? "translate-x-0" : "translate-x-full"}`}
        style={{ transitionTimingFunction: "var(--ease-standard)" }}>
        <div className="flex items-center justify-between border-b border-line-subtle pb-4">
          <div>
            <div className="t-eyebrow text-[10px]">CREATIVE DIRECTION SANDBOX</div>
            <h2 className="font-display text-lg font-bold">Design &amp; State Studio</h2>
          </div>
          <button onClick={() => ui.setStudioOpen(false)} className="num rounded-[2px] border border-line-strong px-2.5 py-1 text-xs" aria-label="Close Studio">✕</button>
        </div>

        <section className="space-y-2">
          <div className={head}>1. Surface polarity</div>
          <div className="num grid grid-cols-2 gap-2 text-xs">
            {(["dark", "light"] as const).map((t) => (
              <button key={t} onClick={() => ui.setTheme(t)} className={`rounded-[3px] py-2 ${ui.theme === t ? "bg-accent font-semibold text-on-accent" : "border border-line-strong text-ink2"}`}>
                {t === "dark" ? "Dark mode" : "Light mode"}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <div className={head}>2. Palettes</div>
          <div className="num grid gap-2 text-xs">
            {Object.entries(PALETTES).map(([id, p]) => (
              <button key={id} onClick={() => ui.setPalette(id)} className={card(ui.palette === id)}>
                <div className="font-bold text-ink">{p.label}</div>
                <div className="text-[10px] text-muted">
                  {id === "GLACIAL_WAKE" ? "Locked dark palette" : id === "MONOLITH_SILVER" ? "Locked light palette" : "Alternate"}
                </div>
              </button>
            ))}
            <button onClick={() => ui.setPalette("GLACIAL_WAKE")} className="text-left text-[11px] text-accent underline underline-offset-4">Reset to locked palettes</button>
          </div>
        </section>

        <section className="space-y-2">
          <div className={head}>3. Typography pairings</div>
          <div className="num grid gap-2 text-xs">
            {(Object.keys(fontPairings) as FontPair[]).map((f) => (
              <button key={f} onClick={() => ui.setFontPair(f)} className={card(ui.fontPair === f)}>
                <div className="font-bold text-ink">{FONT_LABEL[f].name}</div>
                <div className="text-[10px] text-muted">{FONT_LABEL[f].detail}</div>
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <div className={head}>4. Hero archetype</div>
          <div className="num grid grid-cols-2 gap-2 text-xs">
            {ARCHETYPES.map((a) => (
              <button key={a.id} onClick={() => ui.setArchetype(a.id)} className={card(ui.archetype === a.id)}>{a.button}</button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <div className={head}>5. Protocol state preview</div>
          <p className="text-[11px] text-muted">Previews the status strip looks only. Live data is unchanged.</p>
          <div className="num grid grid-cols-2 gap-2 text-xs">
            <button onClick={() => ui.setPreview(null)} className={card(ui.preview === null)}>Live data</button>
            {STATES.map((s) => (
              <button key={s.id} onClick={() => ui.setPreview(s.id)} className={card(ui.preview === s.id)}>{s.label}</button>
            ))}
          </div>
        </section>

        <div className="border-t border-line-subtle pt-2">
          <button
            onClick={() => {
              navigator.clipboard?.writeText(JSON.stringify({ polarity: ui.theme, palette: ui.palette, fontPair: ui.fontPair, archetype: ui.archetype }, null, 2));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="num w-full rounded-[4px] bg-accent py-3 text-xs font-bold uppercase tracking-wider text-on-accent">
            {copied ? "Copied" : "Copy active design spec (JSON)"}
          </button>
        </div>
      </aside>
    </>
  );
}
