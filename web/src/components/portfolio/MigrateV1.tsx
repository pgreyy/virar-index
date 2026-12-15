"use client";
// Shown only while vault v2 is active (deployments/active.json): the connected wallet's positions still in vault v1,
// each with a holder-signed "Move to v2" (the steps come from /api/tx?action=migrate: redeem in v1, then deposit the
// USDC into the same index in v2). Outside US hours the move is two steps: step 1 queues a free v1 redemption; once it
// settles, one "Claim and deposit into v2" button claims the v1 USDC and deposits it (/api/tx?action=migrateClaim),
// as one batched call when the wallet supports atomic batches (EIP-5792), otherwise one transaction after another.
import { useEffect, useState } from "react";
import { formatUnits, type Address, type Hex } from "viem";
import { useAccount, useCapabilities, useConfig, usePublicClient, useReadContracts, useSendCalls, useSendTransaction } from "wagmi";
import { waitForCallsStatus } from "wagmi/actions";
import { base } from "wagmi/chains";
import { Button } from "@/components/ui/button";
import { plainError } from "@/components/deposit/DepositCard";
import { EXPLORER, INDEX_NAMES, VAULT_VERSION, deploymentV1, erc20Abi, vaultAbi } from "@/lib/contracts";
import { usd } from "@/lib/format";
import { nextOpenLagos } from "@/lib/queueStatus";

const V1 = deploymentV1.contracts.VirarVault as Address;
const PENDING_KEY = "virar-migrate-index"; // index chosen for step 2, remembered from step 1
const step1Text = () => `Step 1 of 2: your v1 shares are queued and redeem at the next round (after ${nextOpenLagos()} Lagos). Come back to Portfolio to claim and deposit into v2.`;

export function MigrateV1() {
  const { address, isConnected, chainId } = useAccount();
  const pc = usePublicClient({ chainId: base.id });
  const { sendTransactionAsync } = useSendTransaction();
  const { sendCallsAsync } = useSendCalls();
  const config = useConfig();
  const caps = useCapabilities({ chainId: base.id, query: { enabled: isConnected } });
  const capData = caps.data as any;
  const atomic = ["supported", "ready"].includes(capData?.atomic?.status) || capData?.atomicBatch?.supported === true;
  const [target, setTarget] = useState<number | null>(null);
  useEffect(() => { const v = window.localStorage.getItem(PENDING_KEY); if (v !== null && target === null) setTarget(Number(v)); }, [target]);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const on = VAULT_VERSION === 2 && isConnected && !!address;
  const strategies = deploymentV1.strategies;
  const q = useReadContracts({
    contracts: on ? [
      ...strategies.map((s) => ({ address: s.share as Address, abi: erc20Abi, functionName: "balanceOf", args: [address!], chainId: base.id })),
      ...strategies.map((s) => ({ address: V1, abi: vaultAbi, functionName: "navPerShare", args: [BigInt(s.id)], chainId: base.id })),
      { address: V1, abi: vaultAbi, functionName: "claimable", args: [address!], chainId: base.id },
      ...strategies.map((s) => ({ address: V1, abi: vaultAbi, functionName: "instantStatus", args: [BigInt(s.id)], chainId: base.id })),
    ] : [],
    query: { enabled: on, refetchInterval: 60_000 },
  });
  if (!on || !q.data) return null;
  const n = strategies.length;
  const rows = strategies.map((s, i) => {
    const sh = (q.data[i]?.result as bigint | undefined) ?? 0n;
    const nps = (q.data[n + i]?.result as bigint | undefined) ?? 0n;
    const open = (q.data[2 * n + 1 + i]?.result as readonly [boolean, bigint] | undefined)?.[0] ?? false;
    return { id: s.id, name: `${INDEX_NAMES[s.key] ?? s.key} (${s.variant === "V3" ? "High Octane" : "Steady"})`, sh, open, value: Number(formatUnits((sh * nps) / 10n ** 18n, 18)) };
  });
  const names = rows.map((r) => ({ id: r.id, name: r.name }));
  const held = rows.filter((r) => r.sh > 0n);
  const claimable = (q.data[2 * n]?.result as bigint | undefined) ?? 0n;
  if (!held.length && claimable === 0n) return null;
  const into = target ?? held[0]?.id ?? 0;

  const sendSteps = async (key: string, steps: { to: Address; data: Hex; description: string }[], done = "Done", batch = false) => {
    if (!pc) return false;
    setBusy(key); setToast(null);
    try {
      let last: Hex = "0x";
      if (batch && atomic && steps.length > 1) {
        // the steps from /api/tx already end with the Builder Code suffix
        const { id } = await sendCallsAsync({ chainId: base.id, forceAtomic: true, calls: steps.map((s) => ({ to: s.to, data: s.data })) });
        const res = await waitForCallsStatus(config, { id, timeout: 180_000 });
        if (res.status !== "success") throw new Error("The batched call did not confirm");
        last = (res.receipts?.[res.receipts.length - 1]?.transactionHash ?? "0x") as Hex;
      } else {
        for (const s of steps) {
          last = await sendTransactionAsync({ to: s.to, data: s.data, chainId: base.id });
          const rc = await pc.waitForTransactionReceipt({ hash: last });
          if (rc.status !== "success") throw new Error(`${s.description}: reverted`);
        }
      }
      setToast({ ok: true, text: done, tx: last });
      q.refetch();
      return true;
    } catch (e) {
      setToast({ ok: false, text: `Failed: ${plainError(e)}` });
      return false;
    } finally { setBusy(null); }
  };

  const migrate = async (id: number) => {
    const r = await fetch(`/api/tx?action=migrate&index=${id}&address=${address}`);
    const j = await r.json();
    if (!r.ok) { setToast({ ok: false, text: j.error ?? `HTTP ${r.status}` }); return; }
    const queued = j.mode === "queued";
    const ok = await sendSteps(`m-${id}`, j.steps, queued ? step1Text() : "Moved to v2");
    if (ok && queued) { window.localStorage.setItem(PENDING_KEY, String(id)); setTarget(id); }
  };

  const claimAndDeposit = async () => {
    const r = await fetch(`/api/tx?action=migrateClaim&index=${into}&address=${address}`);
    const j = await r.json();
    if (!r.ok) { setToast({ ok: false, text: j.error ?? `HTTP ${r.status}` }); return; }
    const ok = await sendSteps("claim", j.steps, j.summary, true);
    if (ok) window.localStorage.removeItem(PENDING_KEY);
  };

  const wrongChain = chainId !== base.id;
  return (
    <section className="rounded-[4px] border border-line-strong bg-surface">
      <div className="num border-b border-line-subtle bg-subtle px-4 py-2.5 text-xs font-bold">MOVE TO THE NEW VAULT</div>
      <div className="num space-y-2 p-4 text-xs">
        <p className="text-ink2">These positions are still in vault v1. In US hours, moving one redeems it in v1 and deposits the USDC into the same index in v2 in one go. Outside US hours it takes two steps: the v1 shares are queued first, then you claim and deposit here.</p>
        {held.map((r) => (
          <div key={r.id} className="space-y-1 border-b border-line-subtle py-2 last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{r.name} · {Number(formatUnits(r.sh, 18)).toPrecision(4)} v1 shares ≈ {usd(r.value)}</span>
              <Button variant="outline" size="sm" disabled={!!busy || wrongChain} onClick={() => migrate(r.id)}>{busy === `m-${r.id}` ? "Moving…" : r.open ? "Move to v2" : "Move to v2 (step 1 of 2)"}</Button>
            </div>
            {!r.open && <p className="text-[11px] text-muted">{step1Text()}</p>}
          </div>
        ))}
        {claimable > 0n && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span>
              Settled in v1: <strong>{usd(Number(formatUnits(claimable, 6)))}</strong> into{" "}
              <select aria-label="Index in v2" className="num rounded-[3px] border border-line-strong bg-surface px-1.5 py-0.5"
                value={into} onChange={(e) => setTarget(Number(e.target.value))}>
                {names.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </span>
            <Button variant="primary" size="sm" disabled={!!busy || wrongChain} onClick={claimAndDeposit}>{busy === "claim" ? "Moving…" : "Claim and deposit into v2"}</Button>
          </div>
        )}
        {toast && (
          <div role="status" className={`rounded-[3px] border p-3 text-[11px] ${toast.ok ? "border-pos text-pos" : "border-warn text-warn"}`}>
            {toast.text}{toast.tx && toast.tx !== "0x" && <> · <a className="underline" href={`${EXPLORER}/tx/${toast.tx}`} target="_blank" rel="noreferrer">view transaction ↗</a></>}
          </div>
        )}
      </div>
    </section>
  );
}
