"use client";
import { useEffect, useState } from "react";
import { useRebalances } from "@/components/chrome/Footer";
import { useProtocolState } from "@/components/providers";
import { EXPLORER } from "@/lib/contracts";
import { localTime, pairName, pct, signed, signedPct, usd, usdK } from "@/lib/format";
import type { IndexState, ProtocolState, SlotState } from "@/lib/types";

const Badge = ({ setting }: { setting: IndexState["setting"] }) => (
  <span className={`num whitespace-nowrap rounded-[2px] px-1.5 py-0.5 text-[10px] font-semibold ${setting === "STEADY" ? "border border-line-strong text-ink2" : "bg-accent text-on-accent"}`}>
    {setting === "STEADY" ? "STEADY" : "HIGH OCTANE"}
  </span>
);

const VoteBadge = ({ v, d, h }: { v: 1 | -1; d: number; h: number }) => (
  <span className={`num inline-flex items-center gap-0.5 rounded-[2px] px-1 text-[11px] ${v > 0 ? "text-pos" : "text-warn"}`} title={`${h}d change of R: ${signedPct(d)}`}>
    {v > 0 ? "▲" : "▼"}<span className="sr-only">{v > 0 ? "up" : "down"} over {h} days</span>
  </span>
);

export function regimeSummary(ix: IndexState) {
  const counts: Record<string, number> = {};
  for (const s of ix.slots) {
    const k = s.stockPct >= 50 ? "stock" : s.rival;
    counts[k] = (counts[k] ?? 0) + 1;
  }
  const [k, c] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  return `${c} of ${ix.slots.length} slot${ix.slots.length > 1 ? "s" : ""} mostly ${k}`;
}

export const distLabel = (s: SlotState) =>
  `${signedPct(s.distToFlip.pct)} · ${s.distToFlip.pendingDays}d${s.distToFlip.pendingDays > 0 ? " pending" : ""}`;

function IndexesTable({ data, sel, onSel }: { data: ProtocolState; sel: number; onSel: (id: number) => void }) {
  return (
    <div className="overflow-hidden rounded-[4px] border border-line-strong bg-surface">
      <div className="num flex items-center justify-between border-b border-line-subtle bg-subtle px-4 py-3 text-xs">
        <span className="font-bold">INDEXES ({data.indexes.length})</span>
        <span className="text-muted">Select a row to inspect its slots</span>
      </div>
      <div className="overflow-x-auto">
        <table className="num w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-line-subtle bg-canvas text-[10px] uppercase text-muted">
              <th scope="col" className="px-4 py-3">Index</th>
              <th scope="col" className="px-3 py-3 text-right">NAV / share</th>
              <th scope="col" className="px-3 py-3 text-right">7d</th>
              <th scope="col" className="px-3 py-3 text-right">30d</th>
              <th scope="col" className="px-3 py-3">TVL / cap</th>
              <th scope="col" className="px-3 py-3">Regime</th>
              <th scope="col" className="px-4 py-3 text-right">Fee</th>
            </tr>
          </thead>
          <tbody>
            {data.indexes.map((ix) => (
              <tr key={ix.id} onClick={() => onSel(ix.id)} aria-selected={sel === ix.id}
                className={`h-11 cursor-pointer border-b border-line-subtle hover:bg-subtle ${sel === ix.id ? "bg-subtle" : ""}`}>
                <th scope="row" className="px-4 py-2 font-normal">
                  <button onClick={() => onSel(ix.id)} className="flex items-center gap-2 text-left">
                    <span className={`font-display text-sm font-bold ${sel === ix.id ? "text-accent" : "text-ink"}`}>{ix.name}</span>
                    <Badge setting={ix.setting} />
                  </button>
                </th>
                <td className="px-3 py-2 text-right">{usd(ix.navPerShare, 4)}</td>
                <td className={`px-3 py-2 text-right ${ix.ret7d == null ? "text-muted" : ix.ret7d >= 0 ? "text-pos" : "text-warn"}`}>{signedPct(ix.ret7d, 2)}</td>
                <td className={`px-3 py-2 text-right ${ix.ret30d == null ? "text-muted" : ix.ret30d >= 0 ? "text-pos" : "text-warn"}`}>{signedPct(ix.ret30d, 2)}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span>{usd(ix.tvl, 0)} / {usdK(ix.cap)}</span>
                    <span className="h-1 w-16 overflow-hidden rounded-full bg-[var(--border-subtle)]" role="img" aria-label={`${pct(ix.cap ? ix.tvl / ix.cap : 0)} of cap`}>
                      <span className="block h-full bg-accent" style={{ width: `${Math.min(100, ix.cap ? (ix.tvl / ix.cap) * 100 : 0)}%` }} />
                    </span>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-ink2">{regimeSummary(ix)}</td>
                <td className="px-4 py-2 text-right">{pct(ix.feeBps / 1e4, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="num border-t border-line-subtle px-4 py-2 text-[10px] text-muted">7d and 30d returns show once an index has that much onchain history (deployed {"30 Nov 2026"}).</p>
    </div>
  );
}

function PartnerBoard({ data }: { data: ProtocolState }) {
  const f = data.indexes.find((x) => x.dynamicPartners);
  if (!f) return null;
  const cards = (["USDC", "BTC", "ETH"] as const)
    .map((a) => {
      const k = f.slots.filter((s) => s.rival === a).length;
      const score = data.partnerScores[a];
      return {
        a, score, k,
        status: k > 0 ? `ACTIVE RIVAL (${k}/${f.slots.length} SLOTS)` : score < 0 ? "TRENDING DOWN" : `NO SLOTS (0/${f.slots.length})`,
        cap: a === "ETH" ? "Index cap ≤ 40%" : a === "BTC" ? "Index cap ≤ 30%" : "Cash floor",
        exposure: a === "USDC" ? f.usdcWeight : data.partnerExposure[a],
      };
    })
    .sort((x, y) => y.score - x.score);
  return (
    <section id="partner-board" className="scroll-mt-28 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="t-eyebrow">PARTNER BOARD · VIRAR FLAGSHIP</div>
          <h2 className="t-section mt-1">Which rival each stock faces today</h2>
        </div>
        <span className="num text-xs text-muted">Engine data through {data.engineDate}</span>
      </div>
      <div className="num grid grid-cols-1 gap-4 md:grid-cols-3">
        {cards.map((c) => (
          <div key={c.a} className={`space-y-2 rounded-[4px] border bg-surface p-4 ${c.k > 0 ? "border-accent" : "border-line-strong"}`}>
            <div className="flex items-center justify-between">
              <span className="font-display text-xl font-bold">{c.a === "BTC" ? "BTC (cbBTC)" : c.a}</span>
              <span className={`text-sm font-bold ${c.score > 0 ? "text-pos" : c.score < 0 ? "text-warn" : "text-ink2"}`}>Score {signed(c.score)}</span>
            </div>
            <div className={`text-[11px] font-semibold ${c.k > 0 ? "text-accent" : "text-muted"}`}>{c.status}</div>
            <div className="flex justify-between text-[11px] text-ink2">
              <span>{c.cap}</span>
              <span>Exposure <strong className="text-ink">{pct(c.exposure)}</strong></span>
            </div>
          </div>
        ))}
      </div>
      <div className="overflow-hidden rounded-[4px] border border-line-subtle bg-surface">
        <div className="num border-b border-line-subtle bg-subtle px-4 py-2.5 text-xs font-bold">PARTNER SWITCH LOG · LATEST 10</div>
        <table className="num w-full text-left text-xs">
          <thead>
            <tr className="border-b border-line-subtle text-[10px] uppercase text-muted">
              <th scope="col" className="px-4 py-2">Date</th><th scope="col" className="px-3 py-2">Stock</th><th scope="col" className="px-3 py-2">Switch</th>
            </tr>
          </thead>
          <tbody>
            {data.partnerSwitches.map((s, i) => (
              <tr key={i} className="border-b border-line-subtle last:border-0">
                <td className="px-4 py-2 text-ink2">{s.date}</td>
                <td className="px-3 py-2 font-semibold">{s.stock}</td>
                <td className="px-3 py-2">{s.from} → {s.to}</td>
              </tr>
            ))}
            {!data.partnerSwitches.length && <tr><td colSpan={3} className="px-4 py-3 text-muted">No switches yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function SlotMatrix({ ix }: { ix: IndexState }) {
  return (
    <div className="overflow-x-auto">
      <table className="num w-full border-collapse text-left text-xs">
        <thead>
          <tr className="border-b border-line-subtle bg-canvas text-[10px] uppercase text-muted">
            <th scope="col" className="px-4 py-3">Pair (majority first)</th>
            <th scope="col" className="px-3 py-3">Active rival · days held</th>
            <th scope="col" className="px-3 py-3">{ix.slots[0]?.horizons.join(" / ")}d votes</th>
            <th scope="col" className="px-3 py-3 text-right">Allocation</th>
            <th scope="col" className="px-3 py-3 text-right">Weight</th>
            <th scope="col" className="px-3 py-3 text-right">Risk share</th>
            <th scope="col" className="px-4 py-3 text-right">Dist. to next flip</th>
          </tr>
        </thead>
        <tbody>
          {ix.slots.map((s) => {
            const d = [s.ratioDelta.d21, s.ratioDelta.d63, s.ratioDelta.d252];
            return (
              <tr key={s.stock} className="h-11 border-b border-line-subtle last:border-0">
                <th scope="row" className="px-4 py-2 text-left font-bold">{pairName(s.stock, s.rival, s.stockPct)}</th>
                <td className="px-3 py-2">{s.rival} · {ix.dynamicPartners ? `${s.rivalDaysHeld}d` : "fixed"}</td>
                <td className="px-3 py-2">
                  <span className="inline-flex gap-1">{s.votes.map((v, i) => <VoteBadge key={i} v={v} d={d[i]} h={s.horizons[i]} />)}</span>
                  <span className="ml-2 text-[10px] text-muted">{d.map((x) => signedPct(x, 1)).join(" / ")}</span>
                </td>
                <td className="px-3 py-2 text-right">{s.stockPct}% stk ({signed(s.score)})</td>
                <td className="px-3 py-2 text-right">{pct(s.weight)}</td>
                <td className="px-3 py-2 text-right">{pct(s.riskShare)}</td>
                <td className={`px-4 py-2 text-right ${s.distToFlip.pendingDays > 0 ? "text-warn" : ""}`}>{distLabel(s)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function useCountdown(iso?: string) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!iso) return "–";
  const s = Math.max(0, (Date.parse(iso) - now) / 1000);
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

function FlipRadar({ data }: { data: ProtocolState }) {
  const countdown = useCountdown(data.nextSignalUtc);
  return (
    <div className="space-y-4 p-4">
      <div className="num flex flex-wrap gap-x-6 gap-y-1 text-xs text-ink2">
        <span>Next signal check in <strong className="text-ink">{countdown}</strong> ({localTime(data.nextSignalUtc)})</span>
        <span>Trading window: <strong className="text-ink">{data.window === "US_SESSION" ? "US session" : "24/5"} · {data.windowOpen ? "open" : "closed"}</strong></span>
      </div>
      {data.indexes.map((ix) => (
        <div key={ix.id} className="space-y-2">
          <div className="flex items-center gap-2"><span className="font-display text-sm font-bold">{ix.name}</span><Badge setting={ix.setting} /></div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {ix.slots.map((s) => (
              <div key={s.stock} className="num rounded-[3px] border border-line-subtle bg-canvas p-2 text-[11px]">
                <div className="mb-1 flex justify-between"><span className="font-bold">{s.stock}</span><span className="text-muted">{s.rival}</span></div>
                <div className="grid grid-cols-3 gap-1">
                  {s.votes.map((v, i) => (
                    <span key={i} className={`rounded-[2px] py-0.5 text-center ${v > 0 ? "text-pos" : "text-warn"}`} style={{ background: "var(--bg-subtle)" }}
                      title={`${s.horizons[i]}d: ${signedPct([s.ratioDelta.d21, s.ratioDelta.d63, s.ratioDelta.d252][i])}`}>
                      {v > 0 ? "▲" : "▼"}<span className="sr-only">{s.horizons[i]} days {v > 0 ? "up" : "down"}</span>
                    </span>
                  ))}
                </div>
                <div className="mt-1 text-[10px] text-muted">{distLabel(s)}</div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function RebalanceLog() {
  const { data, isLoading } = useRebalances();
  if (isLoading) return <p className="num p-4 text-xs text-muted">Reading Rebalancer events…</p>;
  if (data?.error && !data.entries.length) return <p className="num p-4 text-xs text-warn">Rebalance log unavailable: {data.error}</p>;
  if (!data?.entries.length) return <p className="num p-4 text-xs text-muted">No rebalances executed yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="num w-full text-left text-xs">
        <thead>
          <tr className="border-b border-line-subtle bg-canvas text-[10px] uppercase text-muted">
            <th scope="col" className="px-4 py-3">Time</th><th scope="col" className="px-3 py-3">Trades</th>
            <th scope="col" className="px-3 py-3 text-right">Cost vs Chainlink</th><th scope="col" className="px-4 py-3 text-right">Tx</th>
          </tr>
        </thead>
        <tbody>
          {data.entries.map((e) => {
            const gross = e.swaps.reduce((a, s) => a + s.usd, 0);
            const bps = gross ? e.swaps.reduce((a, s) => a + s.costBps * s.usd, 0) / gross : 0;
            return (
              <tr key={e.tx} className="border-b border-line-subtle align-top last:border-0">
                <td className="whitespace-nowrap px-4 py-2 text-ink2">{new Date(e.time * 1000).toLocaleString()}</td>
                <td className="px-3 py-2">{e.swaps.map((s, i) => <div key={i}>{s.side} {s.asset} {usd(s.usd)}</div>)}</td>
                <td className="px-3 py-2 text-right">{bps.toFixed(1)} bps</td>
                <td className="px-4 py-2 text-right"><a className="text-accent hover:underline" href={`${EXPLORER}/tx/${e.tx}`} target="_blank" rel="noreferrer">{e.tx.slice(0, 10)}… ↗</a></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function IndexesSurface() {
  const { data, error } = useProtocolState();
  const [sel, setSel] = useState(0);
  const [tab, setTab] = useState<"matrix" | "radar" | "log">("matrix");
  const ix = data?.indexes.find((x) => x.id === sel);
  return (
    <div className="mx-auto max-w-page space-y-10 px-4 py-10 sm:px-6">
      <div>
        <div className="t-eyebrow">LIVE PROTOCOL TELEMETRY{data ? ` · ${new Date(data.asOf).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).toUpperCase()}` : ""}</div>
        <h1 className="t-section mt-1">Indexes, Partner Board and slot matrix</h1>
      </div>
      {!data ? (
        <p className="num text-sm text-muted">{error ? `Live state unavailable: ${(error as Error).message}` : "Syncing oracle rounds…"}</p>
      ) : (
        <>
          <IndexesTable data={data} sel={sel} onSel={(id) => { setSel(id); }} />
          <PartnerBoard data={data} />
          <section className="overflow-hidden rounded-[4px] border border-line-strong bg-surface">
            <div className="num flex flex-wrap items-center justify-between gap-2 border-b border-line-subtle bg-subtle px-4 py-2 text-xs">
              <div className="flex gap-1" role="tablist">
                {([["matrix", "Slot matrix"], ["radar", "Flip Radar"], ["log", "Rebalance log"]] as const).map(([k, label]) => (
                  <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                    className={`rounded-[2px] px-2.5 py-1 ${tab === k ? "bg-accent font-semibold text-on-accent" : "text-ink2"}`}>{label}</button>
                ))}
              </div>
              {tab === "matrix" && ix && (
                <span className="font-bold">{ix.name.toUpperCase()} ({ix.setting === "STEADY" ? "STEADY" : "HIGH OCTANE"} · {pct(ix.volTarget, 0)} VOL TARGET)</span>
              )}
            </div>
            {tab === "matrix" && ix && <SlotMatrix ix={ix} />}
            {tab === "radar" && <FlipRadar data={data} />}
            {tab === "log" && <RebalanceLog />}
          </section>
        </>
      )}
    </div>
  );
}
