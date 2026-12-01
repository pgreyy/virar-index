"use client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import type { ProtocolState, RebalanceEntry } from "@/lib/types";
import { wagmiConfig } from "@/lib/wagmi";

export const SHOW_INTRO = process.env.NEXT_PUBLIC_SHOW_INTRO !== "false";

export type LiveState = "LIVE" | "QUEUED" | "STALE" | "GUARD" | "LOADING";
type Theme = "dark" | "light";

const ThemeContext = createContext<{ theme: Theme; setTheme: (t: Theme) => void }>({ theme: "dark", setTheme: () => {} });
export const useTheme = () => useContext(ThemeContext);

function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");
  // the inline head script already set data-theme before the first paint; read it back and follow the system
  // setting live while no manual choice is saved
  useEffect(() => {
    setThemeState(document.documentElement.dataset.theme === "light" ? "light" : "dark");
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const follow = () => {
      try { if (localStorage.getItem("virar-theme")) return; } catch { /* private mode */ }
      const t = mq.matches ? "light" : "dark";
      document.documentElement.dataset.theme = t;
      setThemeState(t);
    };
    mq.addEventListener("change", follow);
    return () => mq.removeEventListener("change", follow);
  }, []);
  const setTheme = useCallback((t: Theme) => {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem("virar-theme", t); } catch { /* private mode */ }
    setThemeState(t);
  }, []);
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }));
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={qc}>
        {/* reduced motion: sliding indicators and menus change instantly */}
        <MotionConfig reducedMotion="user">
          <ThemeProvider>{children}</ThemeProvider>
        </MotionConfig>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

/** Live protocol state from /api/state, refreshed every minute. */
export function useProtocolState() {
  return useQuery<ProtocolState>({
    queryKey: ["state"],
    queryFn: async () => {
      const r = await fetch("/api/state");
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      return j;
    },
    refetchInterval: 60_000,
    retry: 2,
  });
}

export function useRebalances() {
  return useQuery<{ entries: RebalanceEntry[]; error?: string }>({
    queryKey: ["rebalances"],
    queryFn: async () => (await fetch("/api/rebalances")).json(),
    refetchInterval: 300_000,
  });
}

/** Protocol state for the ticker and the footer status. */
export function useLiveState(): { state: LiveState; data?: ProtocolState } {
  const { data } = useProtocolState();
  if (!data) return { state: "LOADING" };
  if (!data.feedsFresh) return { state: "STALE", data };
  if (data.basisGuard) return { state: "GUARD", data };
  return { state: data.windowOpen ? "LIVE" : "QUEUED", data };
}

export const STATE_LABEL: Record<LiveState, string> = {
  LIVE: "LIVE IN-SESSION",
  QUEUED: "OFF-HOURS QUEUE",
  STALE: "MARKET CLOSED",
  GUARD: "BASIS GUARD ACTIVE",
  LOADING: "SYNCING ORACLE ROUNDS",
};
