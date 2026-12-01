import { Suspense } from "react";
import { isAddress } from "viem";
import { Hydrate } from "@/components/hydrate";
import { PortfolioSurface } from "@/components/portfolio/PortfolioSurface";
import { portfolio } from "@/lib/server/portfolio";

export const metadata = { title: "Portfolio · Virar Index" };

export const maxDuration = 60;

// With ?address=, the portfolio is rendered into the first HTML (crawlers, agents); the client keeps refreshing.
export default async function PortfolioPage({ searchParams }: { searchParams: Promise<{ address?: string }> }) {
  const { address } = await searchParams;
  const queries = address && isAddress(address) ? [{ key: ["portfolio", address], load: () => portfolio(address) }] : [];
  return (
    <Hydrate queries={queries}>
      <Suspense fallback={null}>
        <PortfolioSurface />
      </Suspense>
    </Hydrate>
  );
}
