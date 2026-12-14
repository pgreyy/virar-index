"use client";
// Shown only while vault v2 is active (deployments/active.json): the connected wallet's positions still in vault v1,
// each with a holder-signed "Move to v2" (the steps come from /api/tx?action=migrate: redeem in v1, then deposit the
// USDC into the same index in v2; a queued v1 redemption when instant is closed), and a claim for settled v1 USDC.
import { useState } from "react";
import { concatHex, encodeFunctionData, formatUnits, type Address, type Hex } from "viem";
import { useAccount, usePublicClient, useReadContracts, useSendTransaction } from "wagmi";
import { base } from "wagmi/chains";
import { Button } from "@/components/ui/button";
import { plainError } from "@/components/deposit/DepositCard";
import { EXPLORER, INDEX_NAMES, VAULT_VERSION, deploymentV1, erc20Abi, vaultAbi } from "@/lib/contracts";
import { usd } from "@/lib/format";
import { builderSuffix } from "@/lib/wagmi";

const V1 = deploymentV1.contracts.VirarVault as Address;

export function MigrateV1() {
  const { address, isConnected, chainId } = useAccount();
  const pc = usePublicClient({ chainId: base.id });
  const { sendTransactionAsync } = useSendTransaction();
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const on = VAULT_VERSION === 2 && isConnected && !!address;
  const strategies = deploymentV1.strategies;
  const q = useReadContracts({
    contracts: on ? [
      ...strategies.map((s) => ({ address: s.share as Address, abi: erc20Abi, functionName: "balanceOf", args: [address!], chainId: base.id })),
      ...strategies.map((s) => ({ address: V1, abi: vaultAbi, functionName: "navPerShare", args: [BigInt(s.id)], chainId: base.id })),
      { address: V1, abi: vaultAbi, functionName: "claimable", args: [address!], chainId: base.id },
    ] : [],
    query: { enabled: on, refetchInterval: 60_000 },
  });
  if (!on || !q.data) return null;
  const n = strategies.length;
  const rows = strategies.map((s, i) => {
    const sh = (q.data[i]?.result as bigint | undefined) ?? 0n;
    const nps = (q.data[n + i]?.result as bigint | undefined) ?? 0n;
    return { id: s.id, name: `${INDEX_NAMES[s.key] ?? s.key} (${s.variant === "V3" ? "High Octane" : "Steady"})`, sh, value: Number(formatUnits((sh * nps) / 10n ** 18n, 18)) };
  }).filter((r) => r.sh > 0n);
  const claimable = (q.data[2 * n]?.result as bigint | undefined) ?? 0n;
  if (!rows.length && claimable === 0n) return null;

  const sendSteps = async (key: string, steps: { to: Address; data: Hex; description: string }[]) => {
    if (!pc) return;
    setBusy(key); setToast(null);
    try {
      let last: Hex = "0x";
      for (const s of steps) {
        last = await sendTransactionAsync({ to: s.to, data: s.data, chainId: base.id });
        const rc = await pc.waitForTransactionReceipt({ hash: last });
        if (rc.status !== "success") throw new Error(`${s.description}: reverted`);
      }
      setToast({ ok: true, text: "Done", tx: last });
      q.refetch();
    } catch (e) {
      setToast({ ok: false, text: `Failed: ${plainError(e)}` });
    } finally { setBusy(null); }
  };

  const migrate = async (id: number) => {
    const r = await fetch(`/api/tx?action=migrate&index=${id}&address=${address}`);
    const j = await r.json();
    if (!r.ok) { setToast({ ok: false, text: j.error ?? `HTTP ${r.status}` }); return; }
    await sendSteps(`m-${id}`, j.steps);
  };

  const claimV1 = () => sendSteps("claim", [{
    to: V1, data: concatHex([encodeFunctionData({ abi: vaultAbi, functionName: "claim", args: [] }), builderSuffix]), description: "Claim v1 USDC",
  }]);

  const wrongChain = chainId !== base.id;
  return (
    <section className="rounded-[4px] border border-line-strong bg-surface">
      <div className="num border-b border-line-subtle bg-subtle px-4 py-2.5 text-xs font-bold">MOVE TO THE NEW VAULT</div>
      <div className="num space-y-2 p-4 text-xs">
        <p className="text-ink2">These positions are still in vault v1. Moving one redeems it in v1 and deposits the USDC into the same index in v2; you sign each step. When instant trading is closed, the first step is a free queued redemption: claim the USDC here once it settles, then deposit it.</p>
        {rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle py-2 last:border-0">
            <span>{r.name} · {Number(formatUnits(r.sh, 18)).toFixed(4)} v1 shares ≈ {usd(r.value)}</span>
            <Button variant="outline" size="sm" disabled={!!busy || wrongChain} onClick={() => migrate(r.id)}>{busy === `m-${r.id}` ? "Moving…" : "Move to v2"}</Button>
          </div>
        ))}
        {claimable > 0n && (
          <div className="flex items-center justify-between gap-3 pt-2">
            <span>Settled in v1, ready to claim: <strong>{usd(Number(formatUnits(claimable, 6)))}</strong></span>
            <Button variant="primary" size="sm" disabled={!!busy || wrongChain} onClick={claimV1}>{busy === "claim" ? "Claiming…" : "Claim"}</Button>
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
