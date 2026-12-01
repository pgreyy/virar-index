import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans, Space_Mono, Syne } from "next/font/google";
import "katex/dist/katex.min.css";
import "./globals.css";
import { Footer } from "@/components/chrome/Footer";
import { Header } from "@/components/chrome/Header";
import { IntroCurtain } from "@/components/chrome/IntroCurtain";
import { Ticker } from "@/components/chrome/Ticker";
import { Providers } from "@/components/providers";
import { tokenCss } from "@/lib/tokens";

const syne = Syne({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--f-syne", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--f-jakarta", display: "swap" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--f-jetbrains", display: "swap" });
const spaceMono = Space_Mono({ subsets: ["latin"], weight: ["400", "700"], variable: "--f-spacemono", display: "swap" });

const SITE = "https://virar.greyy.cc";
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: "Virar Index · Stock-vs-crypto pair indexes on Base",
  description: "Pair indexes of Coinbase tokenized stocks against ETH, cbBTC or USDC on Base. Each slot holds the stock while it leads its rival and rotates into the rival when it does not.",
  openGraph: { title: "Virar Index", description: "Stock-vs-crypto pair indexes on Base", url: SITE, siteName: "Virar Index" },
};

const SHOW_INTRO = process.env.NEXT_PUBLIC_SHOW_INTRO !== "false";

// Runs before the first paint: theme (saved choice, else system) and the intro decision.
// Intro: first visit only (a reduced-motion visitor gets the static version); ?intro=1 forces it for testing.
const headScript = `(function(){var d=document.documentElement;var t='dark';try{t=localStorage.getItem('virar-theme')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark')}catch(e){}d.dataset.theme=t;${
  SHOW_INTRO
    ? "try{var f=new URLSearchParams(location.search).get('intro')==='1';var seen=null;try{seen=localStorage.getItem('virar-intro-seen')}catch(e){}if(f||!seen){d.dataset.intro=f?'force':'1'}}catch(e){}"
    : ""
}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={[syne, jakarta, jetbrains, spaceMono].map((f) => f.variable).join(" ")} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: headScript }} />
        <style
          dangerouslySetInnerHTML={{
            __html: `${tokenCss}:root{--font-display:var(--f-syne),sans-serif;--font-body:var(--f-jakarta),sans-serif;--font-mono:var(--f-jetbrains),monospace;--font-placard:var(--f-spacemono),monospace}#intro{display:none}html[data-intro] #intro{display:flex}html[data-intro] body{overflow:hidden}.intro-curtain{background:radial-gradient(70% 18% at 50% 50%,rgba(91,141,239,0.10),transparent 70%),linear-gradient(#0B0F14,#101a2e)}html[data-theme="light"] .intro-curtain{background:linear-gradient(#F5F7FA,#E6ECF5)}`,
          }}
        />
      </head>
      <body>
        <Providers>
          <div className="film-grain" aria-hidden="true" />
          <IntroCurtain />
          {/* header and ticker stick together as one unit; the header's bottom border is the hairline between them */}
          <div className="sticky top-0 z-30">
            <Header />
            <Ticker />
          </div>
          <main id="top">{children}</main>
          <Footer />
        </Providers>
      </body>
    </html>
  );
}
