import Link from "next/link";
import { Button } from "@/components/ui/button";
// Batch 5 wires these panels. Until then they show the layout with a disabled input and no output.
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
      <div className="num space-y-3 rounded-[4px] border border-line-strong bg-surface p-6 text-xs">
        <div className="flex items-center justify-between gap-3">
          <span className="font-bold">BANKR AGENT SKILL · ONCHAIN EXECUTION INTERFACE</span>
          <span className="whitespace-nowrap text-muted">○ COMING IN THE NEXT RELEASE</span>
        </div>
        <div className="rounded-[3px] border border-dashed border-line-subtle bg-canvas p-3.5 text-muted">
          Bankr users and agents will be able to deposit, query an index and get explanations by chat. Commands will appear here once the skill is live.
        </div>
      </div>
    </div>
  );
}
