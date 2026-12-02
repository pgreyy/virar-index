import Link from "next/link";
import { Button } from "@/components/ui/button";
import { BankrSkillCard } from "@/components/deposit/BankrSkillCard";
// The Composer panel is a preview (disabled input); the Bankr skill card is live.
export function ComposerPanels() {
  return (
    <div className="space-y-6">
      <div className="space-y-4 rounded-[4px] border border-line-strong bg-surface p-6" aria-disabled="true">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="t-eyebrow text-[10px]">GUARDRAILED AI COMPOSER</div>
            <h2 className="font-display text-xl font-bold">Compile a natural-language strategy spec</h2>
          </div>
          <span className="num whitespace-nowrap rounded-[2px] border border-line-strong px-2 py-0.5 text-[10px] text-muted">COMING IN THE NEXT RELEASE</span>
        </div>
        <div className="num flex flex-col gap-2 text-xs sm:flex-row">
          <label className="sr-only" htmlFor="composer">Strategy request</label>
          <input id="composer" disabled placeholder="Describe an index, for example: AI stocks vs ETH, Steady settings"
            className="flex-1 cursor-not-allowed rounded-[3px] border border-line-strong bg-canvas px-3 py-2.5 text-ink2 opacity-70" />
          <Button variant="primary" disabled>Compile spec</Button>
        </div>
        <div className="num rounded-[3px] border border-dashed border-line-subtle bg-canvas p-4 text-xs text-muted">
          Coming in the next release. Specs will be checked against the same guardrails as the live indexes before any backtest runs.{" "}
          <Link href="/docs/roadmap#composer" className="text-accent underline underline-offset-2 hover:no-underline">Read about Composer on the roadmap →</Link>
        </div>
      </div>
      <BankrSkillCard />
    </div>
  );
}
