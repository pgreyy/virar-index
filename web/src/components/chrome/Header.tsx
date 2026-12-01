"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogoTile } from "@/components/Logo";
import { SHOW_STUDIO, useUi } from "@/components/providers";
import { ARCHETYPES } from "./ArchetypeRibbon";
import { WalletButton } from "./WalletButton";

export const NAV = [
  { href: "/", label: "01 / Overview", short: "Overview" },
  { href: "/indexes", label: "02 / Indexes & Partner Board", short: "Indexes & Partners" },
  { href: "/deposit", label: "03 / Deposit & Composer", short: "Deposit & Composer" },
  { href: "/docs", label: "04 / Docs", short: "Docs" },
];

export function Header() {
  const path = usePathname();
  const { theme, setTheme, setStudioOpen, replayIntro, archetype, setArchetype } = useUi();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <header className="sticky top-0 z-30 border-b border-line-subtle backdrop-blur-md" style={{ background: "color-mix(in srgb, var(--bg-surface) 90%, transparent)" }}>
      <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-6">
          <Link href="/" className="group flex items-center gap-3" aria-label="Virar Index home">
            <span className="transition-transform duration-300 group-hover:scale-105"><LogoTile /></span>
            <span>
              <span className="flex items-center gap-2">
                <span className="font-display text-[18px] font-bold" style={{ letterSpacing: "-0.01em" }}>VIRAR</span>
                <span className="num rounded-[2px] border border-line-strong px-1.5 py-0.5 text-[10px] text-muted">BASE</span>
              </span>
              <span className="num hidden text-[10px] uppercase tracking-wider text-muted sm:block">Stock-vs-crypto regime vaults</span>
            </span>
          </Link>
          <nav className="num hidden items-center gap-1 text-xs lg:flex" aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined}
                className={`whitespace-nowrap rounded-[3px] px-3 py-1.5 ${active(n.href) ? "bg-subtle font-semibold text-ink" : "text-ink2 hover:text-ink"}`}>
                {n.label}
              </Link>
            ))}
            <button onClick={replayIntro} className="whitespace-nowrap rounded-[3px] px-3 py-1.5 text-muted hover:text-ink">↺ Replay Tack Intro</button>
          </nav>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {SHOW_STUDIO && (
            <div className="num hidden items-center gap-1 rounded-[4px] border border-line-subtle bg-canvas p-1 text-[11px] 2xl:flex">
              <span className="px-2 text-muted">HERO:</span>
              {ARCHETYPES.map((a) => (
                <button key={a.id} onClick={() => setArchetype(a.id)}
                  className={`whitespace-nowrap rounded-[2px] px-2 py-1 ${archetype === a.id ? "bg-accent font-semibold text-on-accent" : "text-ink2"}`}>
                  {a.short}
                </button>
              ))}
            </div>
          )}
          <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            className="num rounded-[4px] border border-line-strong bg-canvas p-2 text-xs text-ink">
            {theme === "dark" ? "☀" : "☾"}
          </button>
          {SHOW_STUDIO && (
            <button onClick={() => setStudioOpen(true)} className="num hidden items-center gap-1.5 rounded-[4px] border border-line-strong bg-canvas px-3 py-2 text-xs font-medium text-ink sm:inline-flex">
              Studio <span className="rounded-[2px] bg-accent px-1.5 text-[10px] text-on-accent">4</span>
            </button>
          )}
          <WalletButton />
        </div>
      </div>
      <div className="num no-scrollbar flex items-center gap-2 overflow-x-auto border-t border-line-subtle bg-canvas px-4 py-2 text-xs lg:hidden">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={`shrink-0 whitespace-nowrap rounded-[2px] px-2.5 py-1 ${active(n.href) ? "bg-subtle text-ink" : "text-ink2"}`}>
            {n.short}
          </Link>
        ))}
        <button onClick={replayIntro} className="shrink-0 whitespace-nowrap px-2.5 py-1 text-muted">↺ Intro</button>
        {SHOW_STUDIO && (
          <button onClick={() => setStudioOpen(true)} className="shrink-0 whitespace-nowrap rounded-[2px] border border-accent px-2.5 py-1 text-accent">Studio</button>
        )}
      </div>
    </header>
  );
}
