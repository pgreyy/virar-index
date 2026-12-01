"use client";
import { LogOut, Smartphone, Wallet } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi";
import { base } from "wagmi/chains";
import { Button } from "@/components/ui/button";
import { IconTile, MenuPanel, menuRow } from "@/components/ui/menu";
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
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, []);

  const size = "sm" as const;
  if (!mounted) return <Button variant="primary" size={size} className="md:h-9 md:px-4 md:text-xs">Connect Base</Button>;

  if (isConnected && chainId !== base.id) {
    return <Button variant="warn" size={size} className="md:h-9 md:px-4 md:text-xs" onClick={() => switchChain({ chainId: base.id })}>Switch to Base</Button>;
  }

  return (
    <div className="relative" ref={ref}>
      <Button variant="primary" size={size} className="md:h-9 md:px-4 md:text-xs" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}>
        {isConnected && address ? short(address) : isPending ? "Connecting…" : "Connect Base"}
      </Button>
      <MenuPanel open={open} align="right" className="w-64">
        {isConnected ? (
          <button role="menuitem" onClick={() => { disconnect(); setOpen(false); }} className={menuRow()}>
            <IconTile icon={LogOut} /> Disconnect
          </button>
        ) : (
          connectors
            .filter((c, i, all) => all.findIndex((x) => x.name === c.name) === i)
            .map((c) => (
              <button key={c.uid} role="menuitem" onClick={() => { connect({ connector: c, chainId: base.id }); setOpen(false); }} className={menuRow()}>
                <IconTile icon={c.name === "Injected" ? Wallet : Smartphone} />
                <span className="flex-1">
                  <span className="block">{c.name === "Injected" ? "Browser wallet" : c.name}</span>
                  <span className="block text-xs text-muted-foreground">{c.name === "Injected" ? "MetaMask, Rabby and others" : "Extension or mobile app"}</span>
                </span>
              </button>
            ))
        )}
      </MenuPanel>
    </div>
  );
}
