"use client";
import Link from "next/link";
import { STATE_LABEL, useLiveState, useTheme } from "@/components/providers";
import { FooterWordmark } from "@/components/Logo";
import { Dot } from "./Ticker";
import { Sail } from "./Sail";

export const DISCLOSURE =
  "Tokenized stocks are tracking certificates, not shares. Backtests are not a promise. Not available to US persons. Contracts are unaudited.";

// Always dark in both themes.
const BG = "#0B0F14", INK = "#F2F4F7", MUTED = "#9AA3AF";

const COLS: { title: string; links: { href: string; label: string; ext?: boolean }[] }[] = [
  { title: "Product", links: [{ href: "/", label: "Overview" }, { href: "/indexes", label: "Indexes" }, { href: "/indexes#partner-board", label: "Partner Board" }, { href: "/deposit", label: "Deposit" }] },
  { title: "Protocol", links: [{ href: "/docs/paper", label: "Technical paper" }, { href: "/docs/glossary", label: "Glossary" }, { href: "/docs/contracts", label: "Contracts" }, { href: "/docs/risks", label: "Risks" }] },
];

export function Footer() {
  const { state } = useLiveState();
  const { theme, setTheme } = useTheme();
  return (
    <footer className="relative mt-16 flex h-[70vh] min-h-[560px] flex-col overflow-hidden md:h-screen md:min-h-[680px]" style={{ background: BG, color: INK }}>
      <Sail />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[22rem]" style={{ background: `linear-gradient(${BG} 0%, ${BG} 45%, ${BG}aa 70%, transparent)` }} aria-hidden="true" />
      <div className="relative mx-auto w-full max-w-page px-4 sm:px-6">
        <div className="flex flex-wrap items-start justify-between gap-10 pt-10" style={{ borderTop: "1px solid rgba(255,255,255,0.12)" }}>
          <div className="flex flex-wrap gap-12 sm:gap-20">
            {COLS.map((c) => (
              <div key={c.title}>
                <div className="num mb-3 text-[10px] uppercase tracking-[0.08em]" style={{ color: MUTED }}>{c.title}</div>
                <ul className="space-y-2">
                  {c.links.map((l) => (
                    <li key={l.label}>
                      {l.ext ? (
                        <a href={l.href} target="_blank" rel="noreferrer" className="text-[13px] underline-offset-4 hover:underline" style={{ color: INK }}>{l.label}</a>
                      ) : (
                        <Link href={l.href} className="text-[13px] underline-offset-4 hover:underline" style={{ color: INK }}>{l.label}</Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="num flex flex-col items-start gap-3 text-[11px] sm:items-end" style={{ color: MUTED }}>
            <span>© 2026 Virar Index</span>
            <span className="inline-flex items-center gap-2" style={{ color: INK }}><Dot state={state} />{STATE_LABEL[state]}</span>
            <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="rounded-[3px] px-3 py-1.5 text-[11px]" style={{ border: "1px solid rgba(255,255,255,0.2)", color: INK }}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
              {theme === "dark" ? "☀ Light mode" : "☾ Dark mode"}
            </button>
          </div>
        </div>
        <p className="num mt-8 text-[11px]" style={{ color: MUTED }}>{DISCLOSURE}</p>
      </div>
      <div className="relative mt-auto w-full overflow-hidden">
        <div className="mx-auto max-w-page px-4 sm:px-6">
          <FooterWordmark />
        </div>
      </div>
    </footer>
  );
}
