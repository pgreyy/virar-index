"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Lockup } from "@/components/Logo";
import { WalletButton } from "./WalletButton";

export const NAV = [
  { href: "/", label: "Overview" },
  { href: "/indexes", label: "Indexes & Partner Board" },
  { href: "/deposit", label: "Deposit" },
  { href: "/docs", label: "Docs" },
];

export function Header() {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const item = (href: string) =>
    `shrink-0 whitespace-nowrap rounded-[3px] px-3 py-1.5 ${active(href) ? "bg-subtle font-semibold text-ink" : "text-ink2 hover:text-ink"}`;
  return (
    <header className="border-b border-line-subtle backdrop-blur-md" style={{ background: "color-mix(in srgb, var(--bg-surface) 90%, transparent)" }}>
      <div className="mx-auto flex h-16 max-w-page items-center justify-between gap-6 px-4 sm:px-6">
        <Link href="/" className="group flex shrink-0 items-center gap-3" aria-label="Virar Index home">
          <Lockup height={32} />
        </Link>
        <nav className="num hidden min-w-0 items-center gap-1 text-xs lg:flex" aria-label="Main">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined} className={item(n.href)}>{n.label}</Link>
          ))}
        </nav>
        <div className="shrink-0"><WalletButton /></div>
      </div>
      <nav className="num no-scrollbar flex items-center gap-2 overflow-x-auto border-t border-line-subtle bg-canvas px-4 py-2 text-xs lg:hidden" aria-label="Main">
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={item(n.href)}>{n.label}</Link>
        ))}
      </nav>
    </header>
  );
}
