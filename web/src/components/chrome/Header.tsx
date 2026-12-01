"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { BookOpen, Compass, FileCode2, FileText, Grid3x3, LayoutList, Library, Radar, ScrollText, ShieldAlert } from "lucide-react";
import { Lockup } from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { DropdownNavigation, type NavItem } from "@/components/ui/dropdown-navigation";
import { STATE_LABEL, useLiveState, useTheme } from "@/components/providers";
import { Dot } from "./Ticker";
import { WalletButton } from "./WalletButton";

export const NAV_ITEMS: NavItem[] = [
  { id: 1, label: "Overview", href: "/" },
  {
    id: 2, label: "Indexes", href: "/indexes",
    subMenus: [
      { title: "Indexes", items: [
        { label: "All indexes", description: "NAV, TVL and regime of all six", icon: LayoutList, href: "/indexes" },
        { label: "Slot matrix", description: "Votes, weights, distance to flip", icon: Grid3x3, href: "/indexes?tab=matrix" },
      ] },
      { title: "Signals", items: [
        { label: "Flip Radar", description: "Every slot's votes at a glance", icon: Radar, href: "/indexes?tab=radar" },
        { label: "Rebalance log", description: "Netted trades and cost vs Chainlink", icon: ScrollText, href: "/indexes?tab=log" },
      ] },
    ],
  },
  { id: 3, label: "Rivals", href: "/rivals" },
  { id: 4, label: "Portfolio", href: "/portfolio" },
  { id: 5, label: "Deposit", href: "/deposit" },
  {
    id: 6, label: "Docs", href: "/docs/paper", alignRight: true,
    subMenus: [
      { title: "Read", items: [
        { label: "Whitepaper (PDF)", description: "Virar in three pages", icon: FileText, href: "/whitepaper.pdf" },
        { label: "Technical paper", description: "Method, formulas, backtest", icon: BookOpen, href: "/docs/paper" },
        { label: "Glossary", description: "Every term in one line", icon: Library, href: "/docs/glossary" },
      ] },
      { title: "Protocol", items: [
        { label: "Contracts", description: "Addresses and verification", icon: FileCode2, href: "/docs/contracts" },
        { label: "Risks", description: "Read before depositing", icon: ShieldAlert, href: "/docs/risks" },
      ] },
      { title: "Coming soon", items: [
        { label: "What's next", description: "Composer, index of indexes, and more", icon: Compass, href: "/docs/roadmap" },
      ] },
    ],
  },
];
// the mobile sheet lists the top-level pages
/** The Docs menu's items (all columns), listed under "Docs" in the mobile menu. */
const DOCS_LINKS = (NAV_ITEMS.find((n) => n.label === "Docs")?.subMenus ?? []).flatMap((s) => s.items.map((i) => ({ href: i.href, label: i.label })));
export const NAV = NAV_ITEMS.map((n) => ({ href: n.href.startsWith("/docs") ? "/docs" : n.href, label: n.label }));

/** Below 1024px: a full-height sheet that slides down (250 ms). Closes on item tap, Esc or a tap outside the items;
 *  focus is trapped while it is open and returns to the menu button after. */
function MenuSheet({ open, onClose, active, path }: { open: boolean; onClose: () => void; active: (h: string) => boolean; path: string }) {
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
      className={`fixed inset-0 z-40 flex flex-col bg-canvas px-6 pb-10 pt-24 lg:hidden ${open ? "translate-y-0" : "pointer-events-none -translate-y-full"}`}
      style={{ transition: "transform 250ms var(--ease-standard)", visibility: open ? "visible" : "hidden" }}>
      <nav aria-label="Main" className="flex flex-col gap-1" onClick={(e) => e.stopPropagation()}>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} onClick={onClose} aria-current={active(n.href) ? "page" : undefined}
            className={`font-display text-3xl font-bold leading-tight ${active(n.href) ? "text-accent" : "text-ink"} py-2`}>
            {n.label}
          </Link>
        ))}
        <div className="mt-2 border-l border-line-subtle pl-4" aria-label="Docs">
          {DOCS_LINKS.map((d) => (
            <Link key={d.href} href={d.href} onClick={onClose} aria-current={path === d.href ? "page" : undefined}
              className={`block py-1.5 text-sm ${path === d.href ? "font-semibold text-accent" : "text-ink2"}`}>
              {d.label}
            </Link>
          ))}
        </div>
      </nav>
      <div className="flex-1" onClick={onClose} aria-hidden="true" />
      <div className="num space-y-4 border-t border-line-subtle pt-6 text-xs" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-ink"><Dot state={state} />{STATE_LABEL[state]}</div>
        <Button variant="outline" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? "☀ Light mode" : "☾ Dark mode"}
        </Button>
      </div>
    </div>
  );
}

export function Header() {
  // a regenerated (cached) root page renders on the server with the pathname "/index"; treat it as "/" so the
  // server and the browser pick the same active item
  const raw = usePathname();
  const path = raw === "/index" ? "/" : raw;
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
            <Lockup height={32} className="h-7 w-auto lg:h-8" />
          </Link>
          <DropdownNavigation navItems={NAV_ITEMS} className="hidden min-w-0 lg:block"
            activeId={NAV_ITEMS.find((n) => active(n.href.startsWith("/docs") ? "/docs" : n.href))?.id ?? null} />
          <div className="flex shrink-0 items-center gap-2">
            <WalletButton />
            <Button ref={button} variant="outline" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="mobile-menu" aria-label={open ? "Close menu" : "Open menu"}
              className="h-9 w-9 px-0 text-ink lg:hidden">
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                {open
                  ? <path d="M3 3L13 13M13 3L3 13" stroke="currentColor" strokeWidth="1.6" />
                  : <path d="M2 4H14M2 8H14M2 12H14" stroke="currentColor" strokeWidth="1.6" />}
              </svg>
            </Button>
          </div>
        </div>
      </header>
      <MenuSheet open={open} onClose={close} active={active} path={path} />
    </>
  );
}
