"use client";
import Link from "next/link";
import { useRef } from "react";
import { FooterWordmark } from "@/components/Logo";
import { STATE_LABEL, useLiveState, useTheme } from "@/components/providers";
import { Sculpture } from "./Sculpture";
import { Dot } from "./Ticker";

export const DISCLOSURE =
  "Tokenized stocks are tracking certificates, not shares. Backtests are not a promise. Not available to US persons. Contracts are unaudited.";

// Always dark in both themes.
const BG = "#0B0F14", INK = "#F2F4F7", MUTED = "#9AA3AF";

const COLS: { title: string; links: { href: string; label: string }[] }[] = [
  { title: "Product", links: [{ href: "/", label: "Overview" }, { href: "/indexes", label: "Indexes" }, { href: "/indexes#partner-board", label: "Partner Board" }, { href: "/deposit", label: "Deposit" }] },
  { title: "Protocol", links: [{ href: "/docs/paper", label: "Technical paper" }, { href: "/docs/glossary", label: "Glossary" }, { href: "/docs/contracts", label: "Contracts" }, { href: "/docs/risks", label: "Risks" }] },
];

export function Footer() {
  const { state } = useLiveState();
  const { theme, setTheme } = useTheme();
  const band = useRef<HTMLDivElement>(null);
  return (
    <footer className="relative mt-16 flex h-[70vh] min-h-[560px] flex-col overflow-hidden md:h-screen md:min-h-[680px]" style={{ background: BG, color: INK }}>
      {/* the sculpture is drawn behind everything; the top band's solid background keeps the art below it */}
      <Sculpture bandRef={band} />
      <div ref={band} className="relative z-10" style={{ background: BG }}>
        <div className="mx-auto w-full max-w-page px-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-10 pt-10" style={{ borderTop: "1px solid rgba(255,255,255,0.12)" }}>
            <div className="flex flex-wrap gap-12 sm:gap-20">
              {COLS.map((c) => (
                <div key={c.title}>
                  <div className="num mb-3 text-[10px] uppercase tracking-[0.08em]" style={{ color: MUTED }}>{c.title}</div>
                  <ul className="space-y-2">
                    {c.links.map((l) => (
                      <li key={l.label}>
                        <Link href={l.href} className="text-[13px] underline-offset-4 hover:underline" style={{ color: INK }}>{l.label}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="num flex flex-col items-start gap-3 text-[11px] sm:items-end" style={{ color: MUTED }}>
              <span className="inline-flex items-center gap-2" style={{ color: INK }}><Dot state={state} />{STATE_LABEL[state]}</span>
              <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                className="rounded-[3px] px-3 py-1.5 text-[11px]" style={{ border: "1px solid rgba(255,255,255,0.2)", color: INK }}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
                {theme === "dark" ? "☀ Light mode" : "☾ Dark mode"}
              </button>
              <span>© 2026 Virar Index</span>
            </div>
          </div>
          <p className="num pb-8 pt-8 text-[11px]" style={{ color: MUTED }}>{DISCLOSURE}</p>
        </div>
      </div>
      <div className="relative flex-1">
        {/* left vignette keeps the wordmark's first letters crisp against the art */}
        <div className="pointer-events-none absolute inset-y-0 left-0 w-1/2" style={{ background: `linear-gradient(90deg, ${BG} 0%, ${BG}d9 30%, transparent 100%)` }} aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 z-10">
          <div className="mx-auto max-w-page px-4 sm:px-6">
            <FooterWordmark />
          </div>
        </div>
      </div>
    </footer>
  );
}
