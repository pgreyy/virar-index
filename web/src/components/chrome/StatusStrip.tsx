"use client";
import { SHOW_STUDIO, useLiveState, useUi, type LiveState } from "@/components/providers";
import { localTime, pct } from "@/lib/format";
import { stateColors } from "@/lib/tokens";

export const STATE_COPY: Record<LiveState, { title: string; desc: (next: string) => string | null; short: string }> = {
  LIVE: { title: "LIVE IN-SESSION · CHAINLINK 24/5 EQUITIES ACTIVE", desc: (n) => `Instant deposit and redeem open. Next signal check ${n}.`, short: "LIVE" },
  QUEUED: { title: "OFF-HOURS · QUEUE MODE", desc: () => "Deposits and redemptions queue for free and settle at the next price round.", short: "QUEUE" },
  STALE: { title: "MARKET CLOSED · FEEDS PAUSED", desc: () => "Queue only until feeds resume Sunday 20:00 New York time.", short: "CLOSED" },
  GUARD: { title: "BASIS GUARD ACTIVE", desc: () => "Rebalance paused until DEX prices align with Chainlink.", short: "GUARD" },
  LOADING: { title: "SYNCING ORACLE ROUNDS", desc: () => null, short: "SYNC" },
};

export function Beacon({ state }: { state: LiveState }) {
  const color = `var(${stateColors[state]})`;
  return (
    <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
      {state === "LIVE" && <span className="beacon-ring absolute inline-flex h-full w-full rounded-full opacity-75" style={{ background: color }} />}
      <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: color }} />
    </span>
  );
}

export function StatusStrip() {
  const { state, data } = useLiveState();
  const { setStudioOpen } = useUi();
  const copy = STATE_COPY[state];
  const desc = copy.desc(data ? localTime(data.nextSignalUtc) : "23:30 UTC");
  return (
    <div className="h-8 border-b border-line-subtle bg-subtle text-ink2" role="status" aria-live="polite">
      <div className="mx-auto flex h-full max-w-page items-center justify-between gap-3 px-4 text-[11px] sm:px-6 num">
        <div className="flex min-w-0 items-center gap-2.5">
          <Beacon state={state} />
          <span className="truncate font-semibold text-ink">{copy.title}</span>
          {desc && <span className="hidden truncate md:inline">{desc}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className="hidden sm:inline">
            Aave V3 Base yield: <strong className="text-ink">{data ? pct(data.aaveUsdcApy, 2) : "–"}</strong> · 100% to holders
          </span>
          {SHOW_STUDIO && (
            <button onClick={() => setStudioOpen(true)} className="rounded-[2px] border border-accent px-2.5 py-0.5 font-semibold text-accent">
              Design &amp; State Studio
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
