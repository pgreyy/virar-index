"use client";
import Link from "next/link";
import { useRef } from "react";
import { FooterWordmark } from "@/components/Logo";
import { STATE_LABEL, useLiveState, useTheme } from "@/components/providers";
import { replayIntro } from "./IntroCurtain";
import { Sculpture } from "./Sculpture";
import { Dot } from "./Ticker";

export const DISCLOSURE =
  "Tokenized stocks are tracking certificates, not shares. Backtests are not a promise. Not available to US persons. Contracts are unaudited.";

const COLS: { title: string; links: { href: string; label: string }[] }[] = [
  { title: "Product", links: [{ href: "/", label: "Overview" }, { href: "/indexes", label: "Indexes" }, { href: "/rivals", label: "Rivals" }, { href: "/deposit", label: "Deposit" }] },
  { title: "Protocol", links: [{ href: "/docs/paper", label: "Technical paper" }, { href: "/docs/glossary", label: "Glossary" }, { href: "/docs/contracts", label: "Contracts" }, { href: "/docs/risks", label: "Risks" }] },
];

/** Colors come from --ft-* (globals.css): dark is the studio look, light the "gallery" version. */
export function Footer() {
  const { state } = useLiveState();
  const { theme, setTheme } = useTheme();
  const band = useRef<HTMLDivElement>(null);
  const control = "num rounded-[3px] px-3 py-1.5 text-[11px]";
  return (
    <footer className="site-footer relative mt-16 flex h-[70vh] min-h-[560px] flex-col overflow-hidden md:h-screen md:min-h-[680px]"
      style={{ background: "var(--ft-bg)", color: "var(--ft-link)", transition: "background-color var(--dur-polarity) var(--ease-standard)" }}>
      {/* the sculpture is drawn behind everything; the top band's solid background keeps the art below it */}
      <Sculpture bandRef={band} />
      <div className="ft-vignette-light pointer-events-none absolute inset-0" aria-hidden="true" />
      <div ref={band} className="relative z-10" style={{ background: "var(--ft-bg)" }}>
        <div className="mx-auto w-full max-w-page px-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-10 pt-10" style={{ borderTop: "1px solid var(--ft-hair)" }}>
            <div className="flex flex-wrap gap-12 sm:gap-20">
              {COLS.map((c) => (
                <div key={c.title}>
                  <div className="num mb-3 text-[10px] uppercase tracking-[0.08em]" style={{ color: "var(--ft-title)" }}>{c.title}</div>
                  <ul className="space-y-2">
                    {c.links.map((l) => (
                      <li key={l.label}>
                        <Link href={l.href} className="text-[13px] underline-offset-4 hover:underline" style={{ color: "var(--ft-link)" }}>{l.label}</Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="num flex flex-col items-start gap-3 text-[11px] sm:items-end" style={{ color: "var(--ft-muted)" }}>
              <span className="inline-flex items-center gap-2" style={{ color: "var(--ft-link)" }}><Dot state={state} />{STATE_LABEL[state]}</span>
              <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")} className={control}
                style={{ border: "1px solid var(--ft-control)", color: "var(--ft-link)" }}
                aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
                {theme === "dark" ? "☀ Light mode" : "☾ Dark mode"}
              </button>
              <button onClick={replayIntro} className="num text-[11px] underline-offset-4 hover:underline" style={{ color: "var(--ft-muted)" }}>↺ Replay intro</button>
              <span>© 2026 Virar Index</span>
            </div>
          </div>
          <p className="num pb-8 pt-8 text-[11px]" style={{ color: "var(--ft-muted)" }}>{DISCLOSURE}</p>
        </div>
      </div>
      <div className="relative flex-1">
        {/* dark: left vignette keeps the wordmark's first letters crisp against the art */}
        <div className="ft-vignette-dark pointer-events-none absolute inset-y-0 left-0 w-1/2" aria-hidden="true" />
        <div className="absolute inset-x-0 bottom-0 z-10">
          <div className="mx-auto max-w-page px-4 sm:px-6">
            <FooterWordmark />
          </div>
        </div>
      </div>
    </footer>
  );
}
