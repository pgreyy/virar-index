"use client";
import { Fragment, type ReactNode } from "react";
import { STATE_LABEL, useLiveState, useRebalances, type LiveState } from "@/components/providers";
import { pct, signed, usd } from "@/lib/format";
import { Ago, LocalTime } from "@/components/ui/time";
import { stateColors } from "@/lib/tokens";

export function Dot({ state }: { state: LiveState }) {
  const color = `var(${stateColors[state]})`;
  return (
    <span className="relative inline-flex h-2 w-2 shrink-0 align-middle" aria-hidden="true">
      {state === "LIVE" && <span className="beacon-ring absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: color }} />}
      <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: color }} />
    </span>
  );
}

const tok = (s: string) => (s === "USDC" || s === "ETH" ? s : s === "BTC" ? "cbBTC" : `${s}c`);

/** Single-line live ticker (replaces the status strip). Seamless 45s loop, pauses on hover, static under reduced motion. */
export function Ticker() {
  const { state, data } = useLiveState();
  const reb = useRebalances();
  const flagship = data?.indexes.find((x) => x.dynamicPartners);
  const last = reb.data?.entries?.[0];

  const items: ReactNode[] = [
    <span key="state" className="inline-flex items-center gap-2 font-semibold text-ink"><Dot state={state} />{STATE_LABEL[state]}</span>,
  ];
  if (data) {
    for (const s of flagship?.slots ?? []) {
      const stockLed = s.stockPct >= 50;
      const stock = tok(s.stock), rival = tok(s.rival);
      const pair = stockLed ? `${stock}/${rival}` : `${rival}/${stock}`;
      items.push(
        <span key={s.stock}>
          <strong className="text-ink">{pair}</strong>:{" "}
          <span className={stockLed ? "text-pos" : "text-warn"}>
            {signed(s.score)} ({stockLed ? `${s.stockPct}% ${stock}` : `${100 - s.stockPct}% ${rival}`})
          </span>
        </span>,
      );
    }
    for (const a of ["ETH", "BTC"] as const) {
      const v = data.partnerScores[a];
      items.push(<span key={a}><strong className="text-ink">{a} rival score</strong>: <span className={v > 0 ? "text-pos" : "text-warn"}>{signed(v)}</span></span>);
    }
    items.push(<span key="apy"><strong className="text-ink">Aave USDC APY</strong>: {pct(data.aaveUsdcApy, 2)}</span>);
    items.push(<span key="tvl"><strong className="text-ink">Total TVL</strong>: {usd(data.vault.totalTvl)}</span>);
    // time values: UTC (or relative to the snapshot time) on the server and first render, local after mount
    items.push(<span key="sig"><strong className="text-ink">Next signal check</strong>: <LocalTime iso={data.nextSignalUtc} /></span>);
    items.push(<span key="reb"><strong className="text-ink">Last rebalance</strong>: {last ? <Ago unixS={last.time} asOf={data.asOf} /> : reb.isLoading ? "n/a" : "none yet"}</span>);
  }
  const row = (hidden: boolean) => (
    <div className="ticker-row flex shrink-0 items-center gap-16 pr-16" aria-hidden={hidden || undefined}>
      {items.map((it, i) => <Fragment key={i}>{it}</Fragment>)}
    </div>
  );
  return (
    <div className="ticker num h-8 overflow-hidden border-b border-line-subtle bg-subtle text-[12px] text-ink2" role="region" aria-label="Live protocol ticker">
      <div className="ticker-track flex h-full w-max items-center whitespace-nowrap">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
