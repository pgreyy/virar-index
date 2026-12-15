"use client";
// Portfolio of the connected wallet, or of ?address=0x... read-only. Data from /api/portfolio.
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { LocalDateTime } from "@/components/ui/time";
import { isAddress, type Hex } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { base } from "wagmi/chains";
import { WalletButton } from "@/components/chrome/WalletButton";
import { TxButton, type TxStatus } from "@/components/ui/button";
import { plainError } from "@/components/deposit/DepositCard";
import { PendingSwitches, SwitchCard } from "@/components/switch/SwitchCard";
import { MigrateV1 } from "@/components/portfolio/MigrateV1";
import { C, EXPLORER, VAULT_VERSION, deploymentV1, vaultAbi } from "@/lib/contracts";
import { pct, short, signedPct, usd } from "@/lib/format";
import type { Portfolio } from "@/lib/server/portfolio";
import { builderSuffix } from "@/lib/wagmi";

// fixed asset colors for the look-through bar (the table beside it carries the same numbers)
const ASSET_COLOR: Record<string, string> = {
  USDC: "#7C94B8", WETH: "#8A92F0", cbBTC: "#E39A3B",
  NVDA: "#3FA37A", META: "#4E8FD9", GOOGL: "#C9A227", AMZN: "#D9734E", TSLA: "#C0546B", MSTR: "#9B6BD1", MSFT: "#2E9FB0", AAPL: "#8FA35B",
};
const card = "rounded-[4px] border border-line-strong bg-surface";
const head = "num border-b border-line-subtle bg-subtle px-4 py-2.5 text-xs font-bold";

function Spark({ points }: { points: { date: string; nav: number }[] }) {
  const v = points.map((p) => p.nav);
  if (v.length < 2) return <span className="text-muted">–</span>;
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || hi * 0.001 || 1;
  const W = 96, H = 24;
  const d = v.map((x, i) => `${i ? "L" : "M"}${((i / (v.length - 1)) * W).toFixed(1)} ${(H - 2 - ((x - lo) / span) * (H - 4)).toFixed(1)}`).join(" ");
  const up = v[v.length - 1] >= v[0];
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`NAV per share over ${v.length} points, ${up ? "up" : "down"} ${signedPct(v[v.length - 1] / v[0] - 1, 2)}`}>
      <path d={d} fill="none" stroke={up ? "var(--accent-positive)" : "var(--accent-warning)"} strokeWidth="1.5" />
    </svg>
  );
}

export function PortfolioSurface() {
  const params = useSearchParams();
  const qAddr = params.get("address");
  const readOnly = !!qAddr && isAddress(qAddr);
  const { address: connected, isConnected, chainId } = useAccount();
  const address = readOnly ? qAddr! : connected;
  const canWrite = !readOnly && isConnected && chainId === base.id;
  const pc = usePublicClient({ chainId: base.id });
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [tx, setTx] = useState<{ key: string; status: TxStatus }>({ key: "", status: "idle" });
  const statusOf = (key: string): TxStatus => (tx.key === key ? tx.status : "idle");
  const [toast, setToast] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);

  const q = useQuery<Portfolio>({
    queryKey: ["portfolio", address],
    enabled: !!address,
    refetchInterval: 60_000,
    queryFn: async () => {
      const r = await fetch(`/api/portfolio?address=${address}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
      return j;
    },
  });

  const write = async (label: string, functionName: "settle" | "claim" | "cancelRequest", args: readonly unknown[], key: string, vault: `0x${string}` = C.VirarVault) => {
    if (!pc || !connected) return;
    setBusy(label); setToast(null);
    try {
      const call = { address: vault, abi: vaultAbi, functionName, args } as any;
      await pc.simulateContract({ ...call, account: connected, dataSuffix: builderSuffix });
      setTx({ key, status: "confirm" });
      const hash: Hex = await writeContractAsync({ ...call, dataSuffix: builderSuffix, chainId: base.id });
      setTx({ key, status: "pending" });
      const rc = await pc.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error("Transaction reverted");
      setTx({ key, status: "success" });
      setTimeout(() => setTx((t) => (t.key === key && t.status === "success" ? { key: "", status: "idle" } : t)), 1500);
      setToast({ ok: true, text: `${label} confirmed`, tx: hash });
      q.refetch();
    } catch (e) {
      setTx({ key: "", status: "idle" });
      setToast({ ok: false, text: `${label} failed: ${plainError(e)}` });
    } finally { setBusy(null); }
  };

  if (!address) {
    return (
      <div className="mx-auto max-w-page px-4 py-16 sm:px-6">
        <div className={`${card} mx-auto max-w-lg space-y-4 p-8 text-center`}>
          <div className="t-eyebrow">PORTFOLIO</div>
          <h1 className="t-section">Connect a wallet to see your positions</h1>
          <p className="text-sm text-ink2">Or open any address read-only with <span className="num">/portfolio?address=0x…</span></p>
          <div className="flex justify-center"><WalletButton /></div>
        </div>
      </div>
    );
  }

  const p = q.data;
  const s = p?.summary;
  const tile = (label: string, value: string, sub?: string, tone = "text-ink") => (
    <div className={`${card} p-4`}>
      <div className="t-label">{label}</div>
      <div className={`t-kpi mt-1 ${tone}`}>{value}</div>
      {sub && <div className="num mt-0.5 text-[10px] text-muted">{sub}</div>}
    </div>
  );
  const ltTotal = p?.lookThrough.reduce((a, x) => a + x.usd, 0) ?? 0;

  return (
    <div className="mx-auto max-w-page space-y-8 px-4 py-10 sm:px-6">
      {readOnly && (
        <div className="num rounded-[3px] border border-line-strong bg-subtle px-4 py-2 text-xs text-ink2" role="status">
          Viewing <strong className="text-ink">{short(address)}</strong> (read-only)
        </div>
      )}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="t-eyebrow">PORTFOLIO</div>
          <h1 className="t-section mt-1">{readOnly ? "Positions of this address" : "Your positions"}</h1>
        </div>
        <a className="num text-xs text-accent hover:underline" href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">{short(address)} on Blockscout ↗</a>
      </div>

      {q.isLoading && <p className="num text-sm text-muted">Reading the vault…</p>}
      {q.error && <p className="num text-sm text-warn">Portfolio unavailable: {(q.error as Error).message}</p>}

      {p && s && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {tile("Total value", usd(s.value), `Positions ${usd(s.positionsValue)}${s.pendingDeposits ? ` · pending ${usd(s.pendingDeposits)}` : ""}${s.claimable ? ` · claimable ${usd(s.claimable)}` : ""}`)}
            {tile("Total deposited", usd(s.deposited), s.withdrawn ? `Withdrawn ${usd(s.withdrawn)}` : "Settled deposits")}
            {tile("P/L", `${s.pnl >= 0 ? "+" : "−"}${usd(Math.abs(s.pnl))}`, `${signedPct(s.pnlPct, 2)} · average cost`, s.pnl >= 0 ? "text-pos" : "text-warn")}
            {tile("Aave yield earned", usd(s.yieldEarned, 4), "Your share of harvested USDC interest")}
          </div>

          <section className={card}>
            <div className={head}>POSITIONS</div>
            <div className="overflow-x-auto">
              <table className="num w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line-subtle bg-canvas text-[10px] uppercase text-muted">
                    <th scope="col" className="px-4 py-2.5">Index</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Shares</th>
                    <th scope="col" className="px-3 py-2.5 text-right">NAV / share</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Value</th>
                    <th scope="col" className="px-3 py-2.5 text-right">P/L</th>
                    <th scope="col" className="px-4 py-2.5">30 days</th>
                  </tr>
                </thead>
                <tbody>
                  {p.positions.map((x) => (
                    <tr key={x.id} className="h-11 border-b border-line-subtle last:border-0">
                      <th scope="row" className="px-4 py-2 text-left font-normal">
                        <span className="font-display text-sm font-bold">{x.name}</span>{" "}
                        <span className="text-[10px] text-muted">{x.setting === "STEADY" ? "STEADY" : "HIGH OCTANE"}</span>
                      </th>
                      <td className="px-3 py-2 text-right">{x.shares.toFixed(4)}{x.escrowed > 0 && <span className="text-muted"> + {x.escrowed.toFixed(4)} queued</span>}</td>
                      <td className="px-3 py-2 text-right">{usd(x.navPerShare, 4)}</td>
                      <td className="px-3 py-2 text-right">{usd(x.value)}</td>
                      <td className={`px-3 py-2 text-right ${x.pnl >= 0 ? "text-pos" : "text-warn"}`}>{x.pnl >= 0 ? "+" : "−"}{usd(Math.abs(x.pnl))} ({signedPct(x.pnlPct, 2)})</td>
                      <td className="px-4 py-2"><Spark points={x.spark} /></td>
                    </tr>
                  ))}
                  {!p.positions.length && <tr><td colSpan={6} className="px-4 py-3 text-muted">No positions yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {!readOnly && <MigrateV1 />}

          {!readOnly && (
            <section id="switch" className={`${card} scroll-mt-28`}>
              <div className={head}>SWITCH INDEX</div>
              <div className="p-4">
                <SwitchCard layout="wide" defaultFrom={p.positions[0]?.id} />
              </div>
            </section>
          )}

          {p.lookThrough.length > 0 && (
            <section className={`${card} space-y-4 p-4`}>
              <div className="num text-xs font-bold">LOOK-THROUGH · WHAT YOUR SHARES HOLD</div>
              <div className="flex h-4 w-full overflow-hidden rounded-[2px]" role="img"
                aria-label={p.lookThrough.map((x) => `${x.asset} ${pct(x.usd / ltTotal)}`).join(", ")}>
                {p.lookThrough.map((x) => (
                  <div key={x.asset} title={`${x.asset} ${usd(x.usd)}`} style={{ width: `${(x.usd / ltTotal) * 100}%`, background: ASSET_COLOR[x.asset] ?? "var(--text-muted)" }} />
                ))}
              </div>
              <table className="num w-full max-w-xl text-left text-xs">
                <thead><tr className="text-[10px] uppercase text-muted"><th scope="col" className="py-1">Asset</th><th scope="col" className="py-1 text-right">Value</th><th scope="col" className="py-1 text-right">Share</th></tr></thead>
                <tbody>
                  {p.lookThrough.map((x) => (
                    <tr key={x.asset} className="border-t border-line-subtle">
                      <th scope="row" className="py-1.5 text-left font-normal">
                        <span className="mr-2 inline-block h-2 w-2 rounded-[1px] align-middle" style={{ background: ASSET_COLOR[x.asset] ?? "var(--text-muted)" }} />
                        {x.asset}{x.asset === "USDC" ? " (incl. parked in Aave)" : ""}
                      </th>
                      <td className="py-1.5 text-right">{usd(x.usd)}</td>
                      <td className="py-1.5 text-right">{pct(x.usd / ltTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section id="pending" className={`${card} scroll-mt-28`}>
            <div className={head}>PENDING REQUESTS AND CLAIMS</div>
            <div className="num space-y-2 p-4 text-xs">
              <PendingSwitches address={address as `0x${string}`} canWrite={canWrite} />
              {VAULT_VERSION === 2 && deploymentV1.contracts.VirarSwitcher && (
                <PendingSwitches address={address as `0x${string}`} canWrite={canWrite} label="v1"
                  switcher={deploymentV1.contracts.VirarSwitcher as `0x${string}`} vault={deploymentV1.contracts.VirarVault as `0x${string}`} />
              )}
              {p.pending.length ? p.pending.map((r) => {
                const k = `${r.version}-${r.id}-${r.index}`;
                return (
                  <div key={k} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle py-2 last:border-0">
                    <span>
                      {r.kind === "Deposit" ? "Queued deposit" : "Queued redemption"} · {r.name}{VAULT_VERSION === 2 ? ` (v${r.version})` : ""} ·{" "}
                      {r.unit === "USDC" ? usd(r.amount) : `${r.amount < 0.01 ? r.amount.toPrecision(3) : r.amount.toFixed(4)} shares`}
                    </span>
                    <span className="flex flex-wrap items-center gap-3 text-ink2">
                      since <LocalDateTime unixS={r.time} /> · {r.ready ? "ready to settle now" : (r.reason ?? "waiting for the next price round")}
                      {r.ready && canWrite && (
                        <TxButton variant="outline" size="sm" status={statusOf(`settle-${k}`)} disabled={!!busy}
                          onClick={() => write("Settle", "settle", [BigInt(r.id), BigInt(r.index - r.head + 1)], `settle-${k}`, r.vault)}>Settle</TxButton>
                      )}
                      {r.cancellable && canWrite && (
                        <TxButton variant="outline" size="sm" status={statusOf(`cancel-${k}`)} disabled={!!busy}
                          onClick={() => write("Cancel", "cancelRequest", [BigInt(r.id), BigInt(r.index)], `cancel-${k}`, r.vault)}>Cancel</TxButton>
                      )}
                    </span>
                  </div>
                );
              }) : <p className="text-muted">No pending requests.</p>}
              <div className="flex items-center justify-between gap-3 pt-2">
                <span>Settled and ready to claim: <strong>{usd(s.claimable)}</strong></span>
                {!readOnly && (
                  <TxButton variant="primary" size="sm" status={statusOf("claim")} disabled={s.claimable === 0 || !!busy || !canWrite}
                    onClick={() => write("Claim", "claim", [], "claim")}>Claim</TxButton>
                )}
              </div>
              {toast && (
                <div role="status" className={`rounded-[3px] border p-3 text-[11px] ${toast.ok ? "border-pos text-pos" : "border-warn text-warn"}`}>
                  {toast.text}{toast.tx && <> · <a className="underline" href={`${EXPLORER}/tx/${toast.tx}`} target="_blank" rel="noreferrer">view transaction ↗</a></>}
                </div>
              )}
            </div>
          </section>

          <section className={card}>
            <div className={head}>ACTIVITY</div>
            <div className="overflow-x-auto">
              <table className="num w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-line-subtle bg-canvas text-[10px] uppercase text-muted">
                    <th scope="col" className="px-4 py-2.5">Date</th>
                    <th scope="col" className="px-3 py-2.5">Action</th>
                    <th scope="col" className="px-3 py-2.5">Index</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Amount</th>
                    <th scope="col" className="px-3 py-2.5 text-right">Fee</th>
                    <th scope="col" className="px-4 py-2.5 text-right">Tx</th>
                  </tr>
                </thead>
                <tbody>
                  {p.activity.map((a) => (
                    <tr key={`${a.tx}-${a.kind}`} className="border-b border-line-subtle last:border-0">
                      <td className="whitespace-nowrap px-4 py-2 text-ink2"><LocalDateTime unixS={a.time} /></td>
                      <td className="px-3 py-2">{a.kind}</td>
                      <td className="px-3 py-2 text-ink2">{a.name ?? "–"}</td>
                      <td className="px-3 py-2 text-right">
                        {a.usdc != null ? usd(a.usdc) : ""}{a.usdc != null && a.shares != null ? " · " : ""}{a.shares != null ? `${a.shares.toFixed(4)} sh` : ""}
                      </td>
                      <td className="px-3 py-2 text-right">{a.fee == null ? "–" : usd(a.fee, 4)}</td>
                      <td className="px-4 py-2 text-right"><a className="text-accent hover:underline" href={`${EXPLORER}/tx/${a.tx}`} target="_blank" rel="noreferrer">{a.tx.slice(0, 10)}… ↗</a></td>
                    </tr>
                  ))}
                  {!p.activity.length && <tr><td colSpan={6} className="px-4 py-3 text-muted">No vault activity for this address.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>
          <p className="num text-[10px] text-muted">
            P/L uses the average-cost method on settled deposits and redemptions. Shares queued for redemption are still valued at today&apos;s NAV until they settle. Fees are worked out from NAV per share just before each transaction (queued actions pay none).
          </p>
        </>
      )}
    </div>
  );
}
