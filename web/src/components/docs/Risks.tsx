const RISKS: [string, string][] = [
  ["Tracking certificates", "Coinbase tokenized stocks track a share price. They carry no voting rights and pay no cash dividends; splits and dividends reach holders through the token's multiplier. Not available to US persons."],
  ["Backtests are not results", "Every performance figure on this site comes from a simulation on past prices with measured trading costs. Live results will differ, and the rules can lose money for long stretches."],
  ["Oracle and session limits", "NAV, minimum outputs and the basis gate use Chainlink prices. Stock feeds update 24/5 and pause on weekends and US holidays; while a feed is stale, instant deposits and redemptions stop and requests queue until feeds resume."],
  ["Liquidity and caps", "Tokenized stock pools on Base are small. Each index has a deposit cap set from measured liquidity, and trades are split into chunks of at most $10k. Large flips can cost more than the measured curve."],
  ["Instant redemption limit", "Instant redemptions are paid from idle USDC in the vault, which is a buffer of the total. Larger redemptions queue for free and settle once the keeper has freed enough USDC and the index holds enough cash."],
  ["Aave", "Idle USDC above the buffer is lent on Aave V3 on Base. Aave's own smart contract, oracle and liquidity risks apply to that part."],
  ["Smart contracts", "The vault, rebalancer, oracle and adapters are new code. A bug could lose funds. The contracts are verified on Sourcify so anyone can read them."],
  ["Operator keys", "One admin wallet owns every contract and can change caps, fees within their limits, routers and windows. One keeper wallet posts the daily targets and runs rebalances; if it stops, positions stay as they are."],
  ["Execution", "Swaps route through KyberSwap or Velora. The basis gate and minimum output limit how far a fill can stray from Chainlink, but they cannot remove slippage or a bad route entirely."],
];

export function Risks() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Risks</h1>
        <p className="mt-2 text-sm text-ink2">Read these before depositing. The technical paper has the full rules.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {RISKS.map(([t, b]) => (
          <div key={t} className="space-y-2 rounded-[4px] border border-line-subtle bg-surface p-5">
            <h2 className="t-panel">{t}</h2>
            <p className="text-sm leading-relaxed text-ink2">{b}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
