"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Lockup } from "@/components/Logo";
import { STATE_LABEL, useLiveState, useTheme } from "@/components/providers";
import { Dot } from "./Ticker";
import { WalletButton } from "./WalletButton";

export const NAV = [
  { href: "/", label: "Overview" },
  { href: "/indexes", label: "Indexes" },
  { href: "/rivals", label: "Rivals" },
  { href: "/portfolio", label: "Portfolio" },
  { href: "/deposit", label: "Deposit" },
  { href: "/docs", label: "Docs" },
];

/** Below 768px: a full-height sheet that slides down (250 ms). Closes on item tap, Esc or a tap outside the items;
 *  focus is trapped while it is open and returns to the menu button after. */
function MenuSheet({ open, onClose, active }: { open: boolean; onClose: () => void; active: (h: string) => boolean }) {
  const panel = useRef<HTMLDivElement>(null);
  const { state } = useLiveState();
  const { theme, setTheme } = useTheme();
  useEffect(() => {
    if (!open) return;
    const root = panel.current!;
    const focusables = () => [...root.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")];
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);

  return (
    <div id="mobile-menu" role="dialog" aria-modal="true" aria-label="Menu" aria-hidden={!open} ref={panel}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className={`fixed inset-0 z-40 flex flex-col bg-canvas px-6 pb-10 pt-24 md:hidden ${open ? "translate-y-0" : "pointer-events-none -translate-y-full"}`}
      style={{ transition: "transform 250ms var(--ease-standard)", visibility: open ? "visible" : "hidden" }}>
      <nav aria-label="Main" className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} onClick={onClose} aria-current={active(n.href) ? "page" : undefined}
            className={`font-display text-3xl font-bold leading-tight ${active(n.href) ? "text-accent" : "text-ink"} py-2`}>
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="flex-1" onClick={onClose} aria-hidden="true" />
      <div className="num space-y-4 border-t border-line-subtle pt-6 text-xs" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-ink"><Dot state={state} />{STATE_LABEL[state]}</div>
        <button onClick={() => setTheme(theme === "dark" ? "light" : "dark")} className="rounded-[3px] border border-line-strong px-3 py-2 text-ink">
          {theme === "dark" ? "☀ Light mode" : "☾ Dark mode"}
        </button>
      </div>
    </div>
  );
}

export function Header() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  useEffect(() => { setOpen(false); }, [path]);
  const close = () => { setOpen(false); button.current?.focus(); };
  return (
    <>
      <header className="relative z-50 border-b border-line-subtle backdrop-blur-md" style={{ background: "color-mix(in srgb, var(--bg-surface) 90%, transparent)" }}>
        <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex shrink-0 items-center" aria-label="Virar Index home">
            <Lockup height={32} className="h-7 w-auto md:h-8" />
          </Link>
          <nav className="num hidden min-w-0 items-center gap-1 text-xs md:flex" aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined}
                className={`shrink-0 whitespace-nowrap rounded-[3px] px-3 py-1.5 ${active(n.href) ? "bg-subtle font-semibold text-ink" : "text-ink2 hover:text-ink"}`}>
                {n.label}
              </Link>
            ))}
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <WalletButton />
            <button ref={button} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}
              className="num flex h-9 w-9 items-center justify-center rounded-[4px] border border-line-strong text-ink md:hidden">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                {open
                  ? <path d="M3 3L13 13M13 3L3 13" stroke="currentColor" strokeWidth="1.6" />
                  : <path d="M2 4H14M2 8H14M2 12H14" stroke="currentColor" strokeWidth="1.6" />}
              </svg>
            </button>
          </div>
        </div>
      </header>
      <MenuSheet open={open} onClose={close} active={active} />
    </>
  );
}
