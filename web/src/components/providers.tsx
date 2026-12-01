"use client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { PALETTES, fontPairings } from "@/lib/tokens";
import type { ProtocolState } from "@/lib/types";
import { wagmiConfig } from "@/lib/wagmi";

export const SHOW_STUDIO = process.env.NEXT_PUBLIC_SHOW_STUDIO !== "false";
export const SHOW_INTRO = process.env.NEXT_PUBLIC_SHOW_INTRO !== "false";

export type Archetype = "CAPSULE" | "MONOLITH" | "WAKE" | "EDITORIAL";
export type LiveState = "LIVE" | "QUEUED" | "STALE" | "GUARD" | "LOADING";
export type FontPair = keyof typeof fontPairings;

type Ui = {
  studioOpen: boolean;
  setStudioOpen: (b: boolean) => void;
  archetype: Archetype;
  setArchetype: (a: Archetype) => void;
  theme: "dark" | "light";
  setTheme: (t: "dark" | "light") => void;
  palette: string;
  setPalette: (p: string) => void;
  fontPair: FontPair;
  setFontPair: (f: FontPair) => void;
  preview: LiveState | null; // Studio preview of the status strip looks; never changes data
  setPreview: (s: LiveState | null) => void;
  introKey: number;
  replayIntro: () => void;
};

const UiContext = createContext<Ui | null>(null);
export const useUi = () => useContext(UiContext)!;

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

function applyPalette(palette: string, theme: "dark" | "light") {
  const root = document.documentElement;
  for (const p of Object.values(PALETTES)) for (const k of Object.keys(p.dark)) root.style.removeProperty(k);
  const vars = PALETTES[palette]?.[theme] ?? {};
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
}

function applyFonts(f: FontPair) {
  const map: Record<FontPair, [string, string, string, string]> = {
    ARCHITECTURAL: ["--f-syne", "--f-jakarta", "--f-jetbrains", "--f-spacemono"],
    EDITORIAL: ["--f-cormorant", "--f-inter", "--f-plex", "--f-plex"],
    SWISS_QUANT: ["--f-grotesk", "--f-inter", "--f-spacemono", "--f-spacemono"],
  };
  const [d, b, m, p] = map[f];
  const root = document.documentElement;
  root.style.setProperty("--font-display", `var(${d}), sans-serif`);
  root.style.setProperty("--font-body", `var(${b}), sans-serif`);
  root.style.setProperty("--font-mono", `var(${m}), monospace`);
  root.style.setProperty("--font-placard", `var(${p}), monospace`);
}

function UiProvider({ children }: { children: ReactNode }) {
  const [studioOpen, setStudioOpen] = useState(false);
  const [archetype, setArchetype] = useState<Archetype>("CAPSULE");
  const [theme, setThemeState] = useState<"dark" | "light">("dark");
  const [palette, setPalette] = useState("GLACIAL_WAKE");
  const [fontPair, setFontPair] = useState<FontPair>("ARCHITECTURAL");
  const [preview, setPreview] = useState<LiveState | null>(null);
  const [introKey, setIntroKey] = useState(0);

  // the inline head script already set data-theme before paint; read it back
  useEffect(() => {
    setThemeState(document.documentElement.dataset.theme === "light" ? "light" : "dark");
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const follow = () => {
      if (store.get("virar-theme")) return; // a manual choice wins
      const t = mq.matches ? "light" : "dark";
      document.documentElement.dataset.theme = t;
      setThemeState(t);
    };
    mq.addEventListener("change", follow);
    return () => mq.removeEventListener("change", follow);
  }, []);

  const setTheme = useCallback((t: "dark" | "light") => {
    document.documentElement.dataset.theme = t;
    store.set("virar-theme", t);
    setThemeState(t);
  }, []);

  // Studio presentation controls only apply while the Studio is enabled
  useEffect(() => {
    if (!SHOW_STUDIO) return;
    const locked = (theme === "dark" && palette === "GLACIAL_WAKE") || (theme === "light" && palette === "MONOLITH_SILVER");
    applyPalette(locked ? "" : palette, theme);
  }, [palette, theme]);
  useEffect(() => { if (SHOW_STUDIO) applyFonts(fontPair); }, [fontPair]);

  const value = useMemo<Ui>(
    () => ({
      studioOpen, setStudioOpen,
      archetype: SHOW_STUDIO ? archetype : "CAPSULE", setArchetype,
      theme, setTheme, palette, setPalette, fontPair, setFontPair,
      preview: SHOW_STUDIO ? preview : null, setPreview,
      introKey, replayIntro: () => setIntroKey((k) => k + 1),
    }),
    [studioOpen, archetype, theme, setTheme, palette, fontPair, preview, introKey],
  );
  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } }));
  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={qc}>
        <UiProvider>{children}</UiProvider>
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

/** Status strip state from live data (or the Studio's preview). */
export function useLiveState(): { state: LiveState; data?: ProtocolState } {
  const { data } = useProtocolState();
  const { preview } = useUi();
  if (preview) return { state: preview, data };
  if (!data) return { state: "LOADING" };
  if (!data.feedsFresh) return { state: "STALE", data };
  if (data.basisGuard) return { state: "GUARD", data };
  return { state: data.windowOpen ? "LIVE" : "QUEUED", data };
}
