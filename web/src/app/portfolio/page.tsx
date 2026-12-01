import { Suspense } from "react";
import { PortfolioSurface } from "@/components/portfolio/PortfolioSurface";

export const metadata = { title: "Portfolio · Virar Index" };

export default function PortfolioPage() {
  return (
    <Suspense fallback={null}>
      <PortfolioSurface />
    </Suspense>
  );
}
