import { ComposerPanels } from "@/components/deposit/ComposerPanels";
import { DepositCard } from "@/components/deposit/DepositCard";

export const metadata = { title: "Deposit & Composer · Virar Index" };

export default function DepositPage() {
  return (
    <div className="mx-auto max-w-page px-4 py-10 sm:px-6">
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        <div className="lg:col-span-5"><DepositCard /></div>
        <div className="lg:col-span-7"><ComposerPanels /></div>
      </div>
    </div>
  );
}
