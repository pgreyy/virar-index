"use client";
import { useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { base } from "wagmi/chains";
import { short } from "@/lib/format";

export function WalletButton() {
  const { address, isConnected, chainId } = useAccount();
  const { connectors, connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const btn = "num rounded-[4px] px-2.5 py-1.5 text-[11px] font-semibold transition-transform active:scale-95 whitespace-nowrap md:px-3.5 md:py-2 md:text-xs";
  if (!mounted) return <button className={`${btn} bg-accent text-on-accent`}>Connect Base</button>;

  if (isConnected && chainId !== base.id) {
    return (
      <button onClick={() => switchChain({ chainId: base.id })} className={`${btn} border border-warn text-warn`}>
        Switch to Base
      </button>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((o) => !o)} className={`${btn} bg-accent text-on-accent`} aria-haspopup="menu" aria-expanded={open}>
        {isConnected && address ? short(address) : isPending ? "Connecting…" : "Connect Base"}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-56 rounded-[4px] border border-line-strong bg-elevated p-1.5 text-xs num" style={{ boxShadow: "var(--shadow-popover)" }}>
          {isConnected ? (
            <button role="menuitem" onClick={() => { disconnect(); setOpen(false); }} className="w-full rounded-[3px] px-3 py-2 text-left text-ink hover:bg-subtle">
              Disconnect
            </button>
          ) : (
            connectors
              .filter((c, i, all) => all.findIndex((x) => x.name === c.name) === i)
              .map((c) => (
                <button key={c.uid} role="menuitem" onClick={() => { connect({ connector: c, chainId: base.id }); setOpen(false); }} className="w-full rounded-[3px] px-3 py-2 text-left text-ink hover:bg-subtle">
                  {c.name === "Injected" ? "Browser wallet (MetaMask, Rabby)" : c.name}
                </button>
              ))
          )}
        </div>
      )}
    </div>
  );
}
