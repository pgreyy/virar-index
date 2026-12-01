import type { Metadata } from "next";
import { Cormorant_Garamond, IBM_Plex_Mono, Inter, JetBrains_Mono, Plus_Jakarta_Sans, Space_Grotesk, Space_Mono, Syne } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";
import { ArchetypeRibbon } from "@/components/chrome/ArchetypeRibbon";
import { Footer } from "@/components/chrome/Footer";
import { Header } from "@/components/chrome/Header";
import { IntroCurtain } from "@/components/chrome/IntroCurtain";
import { StatusStrip } from "@/components/chrome/StatusStrip";
import { StudioDrawer } from "@/components/chrome/StudioDrawer";
import { Providers } from "@/components/providers";
import { tokenCss } from "@/lib/tokens";

const syne = Syne({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--f-syne", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--f-jakarta", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--f-jetbrains", display: "swap" });
const spaceMono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--f-spacemono", display: "swap" });
// Studio-only pairings: not preloaded
const cormorant = Cormorant_Garamond({ subsets: ["latin"], weight: ["600", "700"], variable: "--f-cormorant", display: "swap", preload: false });
const inter = Inter({ subsets: ["latin"], variable: "--f-inter", display: "swap", preload: false });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500", "700"], variable: "--f-plex", display: "swap", preload: false });
const grotesk = Space_Grotesk({ subsets: ["latin"], weight: ["500", "700"], variable: "--f-grotesk", display: "swap", preload: false });

const SITE = "https://virar.greyy.cc";
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "Virar Index · Stock-vs-crypto pair indexes on Base",
  description: "Pair indexes of Coinbase tokenized stocks against ETH, cbBTC or USDC on Base. Each slot holds the stock while it leads its rival and rotates into the rival when it does not.",
  openGraph: { title: "Virar Index", description: "Stock-vs-crypto pair indexes on Base", url: SITE, siteName: "Virar Index" },
};

const SHOW_INTRO = process.env.NEXT_PUBLIC_SHOW_INTRO !== "false";

// Runs before first paint: theme (saved choice, else system), and whether to show the first-visit intro.
const headScript = `(function(){var d=document.documentElement;try{var t=localStorage.getItem('virar-theme');if(!t){t=matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'}d.dataset.theme=t;${
  SHOW_INTRO ? "if(!localStorage.getItem('virar-intro-seen')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){d.dataset.intro='1'}" : ""
}}catch(e){d.dataset.theme='dark'}})();`;

const fontVars = [syne, jakarta, jetbrains, spaceMono, cormorant, inter, plex, grotesk].map((f) => f.variable).join(" ");

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={fontVars} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: headScript }} />
        <style
          dangerouslySetInnerHTML={{
            __html: `${tokenCss}:root{--font-display:var(--f-syne),sans-serif;--font-body:var(--f-jakarta),sans-serif;--font-mono:var(--f-jetbrains),monospace;--font-placard:var(--f-spacemono),monospace}#intro{display:none}html[data-intro="1"] #intro{display:flex}`,
          }}
        />
      </head>
      <body>
        <Providers>
          <div className="film-grain" aria-hidden="true" />
          <IntroCurtain />
          <StatusStrip />
          <Header />
          <ArchetypeRibbon />
          <main id="top">{children}</main>
          <Footer />
          <StudioDrawer />
        </Providers>
      </body>
    </html>
  );
}
