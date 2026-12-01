import { Comparator } from "@/components/overview/Comparator";
import { FiveRules } from "@/components/overview/FiveRules";
import { Hero } from "@/components/overview/Hero";
import { backtest } from "@/lib/server/backtest";

export default function OverviewPage() {
  const bt = backtest();
  return (
    <>
      <Hero kpi={bt.kpi} />
      <FiveRules />
      <Comparator curves={bt.curves} from={bt.oosFrom} to={bt.oosTo} fundSize={bt.kpi.fundSize} />
    </>
  );
}
