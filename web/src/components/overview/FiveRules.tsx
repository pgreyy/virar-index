const RULES = [
  { n: "01 / RIVAL SELECTION", title: "ETH, cbBTC or USDC", body: "Flagship scores ETH and BTC daily (-3 to +3) against USDC (0). Each stock pairs with the highest-scoring rival after a 10-day lead." },
  { n: "02 / 3-HORIZON VOTE", title: "21 / 63 / 252 days", body: "Three lookbacks vote +1 or -1 on the stock/rival ratio, shifting exposure in 100%, 67%, 33% or 0% steps." },
  { n: "03 / MAJORITY-FIRST", title: "Winner written first", body: "When TSLA leads, the ticker reads TSLA/USDC. When USDC holds 67% or more, it flips to USDC/NVDA." },
  { n: "04 / ERC & VOL CAP", title: "20% or 40% ceiling", body: "Equal risk contribution sizes slots between 5% and 30%. Excess portfolio volatility scales smoothly into USDC." },
  { n: "05 / SHARED VAULT", title: "Netted + Aave yield", body: "Opposite trades across all 6 indexes cancel inside one vault before routing. Idle USDC earns Aave V3 yield, 100% to holders." },
];

export function FiveRules() {
  return (
    <section className="border-b border-line-subtle bg-surface py-14">
      <div className="mx-auto max-w-page space-y-10 px-4 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="t-eyebrow">DETERMINISTIC ENGINE · ZERO DISCRETION</div>
            <h2 className="t-section mt-1">Five rules governing every tack on Base</h2>
          </div>
          <div className="num text-xs text-muted">Oracle: Chainlink 24/5 total-return · Execution: KyberSwap / Velora, netted</div>
        </div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-5">
          {RULES.map((r) => (
            <div key={r.n} className="space-y-2.5 rounded-[4px] border border-line-subtle bg-canvas p-5">
              <div className="num text-xs font-bold text-accent">{r.n}</div>
              <h3 className="t-panel">{r.title}</h3>
              <p className="text-xs leading-relaxed text-ink2">{r.body}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
