"use client";
// "Switch index": moves a position from one index to another through VirarSwitcher.
// Free: a queued redemption (no fee) that the keeper turns into a queued deposit for the user at the next price round.
// Instant: redeem and deposit in one transaction while both indexes are open for instant trades (exit fee, plus the
// off-hours fee on each leg when it applies). Approve plus switch go as one batched call when the wallet supports
// atomic batches (EIP-5792), otherwise as two transactions. With vault v2 (deployments/active.json), Instant uses the
// vault's native switchIndex instead: no approval, no USDC leaves the vault, and only the switch fee applies.
import { useState } from "react";
import { concatHex, encodeFunctionData, formatUnits, parseUnits, type Address, type Hex } from "viem";
import { useAccount, useCapabilities, useConfig, usePublicClient, useReadContracts, useSendCalls, useWriteContract } from "wagmi";
import { waitForCallsStatus } from "wagmi/actions";
import { base } from "wagmi/chains";
import { Button, TxButton, type TxStatus } from "@/components/ui/button";
import { Select } from "@/components/ui/menu";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useProtocolState } from "@/components/providers";
import { plainError } from "@/components/deposit/DepositCard";
import { C, EXPLORER, SWITCH_SLIPPAGE_BPS, VAULT_VERSION, erc20Abi, switcherAbi, vaultAbi } from "@/lib/contracts";
import { usd } from "@/lib/format";
import { builderSuffix } from "@/lib/wagmi";
import { useQuery } from "@tanstack/react-query";
import { switchStatus, type QueueStatus } from "@/lib/queueStatus";

const ZERO = "0x0000000000000000000000000000000000000000" as Address;
const SW = (C as Record<string, Address | undefined>).VirarSwitcher;
type Mode = "FREE" | "INSTANT";

export function SwitchCard({ layout = "wide", defaultFrom }: { layout?: "wide" | "stack"; defaultFrom?: number }) {
  const { data: st } = useProtocolState();
  const { address, isConnected, chainId } = useAccount();
  const pc = usePublicClient({ chainId: base.id });
  const config = useConfig();
  const { writeContractAsync } = useWriteContract();
  const { sendCallsAsync } = useSendCalls();
  const caps = useCapabilities({ chainId: base.id, query: { enabled: isConnected } });
  const capData = caps.data as any;
  const atomic = ["supported", "ready"].includes(capData?.atomic?.status) || capData?.atomicBatch?.supported === true;

  const indexes = st?.indexes ?? [];
  const [from, setFrom] = useState(defaultFrom ?? 3);
  const [to, setTo] = useState((defaultFrom ?? 3) === 0 ? 3 : 0);
  const [mode, setMode] = useState<Mode>("FREE");
  const [amount, setAmount] = useState("");
  const [max, setMax] = useState(false);
  const [status, setStatus] = useState<TxStatus>("idle");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const acct = address ?? ZERO;
  const bf = BigInt(from), bt = BigInt(to);

  const reads = useReadContracts({
    contracts: [
      { address: C.VirarVault, abi: vaultAbi, functionName: "share", args: [bf], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [bf], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [bf], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [bt], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "exitFeeBps", chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "availableUsdc", chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [bf], chainId: base.id },
      { address: SW ?? ZERO, abi: switcherAbi, functionName: "paused", chainId: base.id },
    ],
    query: { refetchInterval: 30_000, enabled: !!SW },
  });
  const r = reads.data;
  const shareToken = r?.[0]?.result as Address | undefined;
  const navPs = (r?.[1]?.result as bigint | undefined) ?? 10n ** 18n;
  const stFrom = r?.[2]?.result as readonly [boolean, bigint] | undefined;
  const stTo = r?.[3]?.result as readonly [boolean, bigint] | undefined;
  const exitBps = Number((r?.[4]?.result as number | undefined) ?? 10);
  const avail = (r?.[5]?.result as bigint | undefined) ?? 0n;
  const book = (r?.[6]?.result as bigint | undefined) ?? 0n;
  const paused = r?.[7]?.result === true;

  const bal = useReadContracts({
    contracts: shareToken ? [
      { address: shareToken, abi: erc20Abi, functionName: "balanceOf", args: [acct], chainId: base.id },
      { address: shareToken, abi: erc20Abi, functionName: "allowance", args: [acct, SW ?? ZERO], chainId: base.id },
    ] : [],
    query: { enabled: !!shareToken && !!address && !!SW, refetchInterval: 30_000 },
  });
  const shareBal = (bal.data?.[0]?.result as bigint | undefined) ?? 0n;
  const allowance = (bal.data?.[1]?.result as bigint | undefined) ?? 0n;

  const assetsIn = (() => { try { return Number(amount) > 0 ? parseUnits(amount, 6) : 0n; } catch { return 0n; } })();
  const shares = max ? shareBal : navPs > 0n ? (assetsIn * 10n ** 30n) / navPs : 0n;
  const gross = Number(formatUnits((shares * navPs) / 10n ** 18n, 18));

  const preview = useReadContracts({
    contracts: [{ address: C.VirarVault, abi: vaultAbi, functionName: "previewRedeem", args: [bf, shares], chainId: base.id }],
    query: { enabled: mode === "INSTANT" && shares > 0n, refetchInterval: 15_000 },
  });
  const outRaw = (preview.data?.[0]?.result as bigint | undefined) ?? 0n;

  const native = VAULT_VERSION === 2 && mode === "INSTANT";
  const v2r = useReadContracts({
    contracts: [
      { address: C.VirarVault, abi: vaultAbi, functionName: "switchFeeBps", chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [bt], chainId: base.id },
    ],
    query: { enabled: VAULT_VERSION === 2, refetchInterval: 30_000 },
  });
  const switchFeeBps = Number((v2r.data?.[0]?.result as number | undefined) ?? 5);
  const navPsTo = (v2r.data?.[1]?.result as bigint | undefined) ?? 10n ** 18n;

  const instantOpen = !!stFrom?.[0] && !!stTo?.[0];
  const offFrom = Number(stFrom?.[1] ?? 0n), offTo = Number(stTo?.[1] ?? 0n);
  const redeemBps = native ? switchFeeBps + offFrom : exitBps + offFrom;
  const out = native ? gross * (1 - redeemBps / 1e4)
    : mode === "INSTANT" && outRaw > 0n ? Number(formatUnits(outRaw, 6)) : gross * (1 - redeemBps / 1e4);
  const feeUsd = native ? gross - out : mode === "INSTANT" ? gross - out + (out * offTo) / 1e4 : 0;
  // native switch: shares expected in the target index, less the slippage allowance
  const minSharesOut = navPsTo > 0n
    ? (parseUnits(out.toFixed(12), 18) * 10n ** 18n / navPsTo) * (10_000n - SWITCH_SLIPPAGE_BPS) / 10_000n : 0n;
  const instantLimit = Number(formatUnits(avail < (book > 0n ? book : 0n) ? avail : book > 0n ? book : 0n, 6));
  const toIx = indexes.find((x) => x.id === to);
  const capLeft = toIx ? Math.max(0, Math.min(toIx.cap - toIx.tvl, (st?.vault.globalCap ?? Infinity) - (st?.vault.totalTvl ?? 0))) : Infinity;
  const instantBlock = mode !== "INSTANT" ? null
    : !instantOpen ? "Instant switching is closed for one of these indexes right now (outside US hours or feeds paused). The free switch works any time."
    : !native && out > instantLimit ? `Larger than instant liquidity (up to ${usd(instantLimit)}). Use the free switch.`
    : out > capLeft ? `${toIx?.name ?? "The target"} can take ${usd(capLeft)} more.` : null;

  const wrongChain = isConnected && chainId !== base.id;
  const needApprove = !native && shares > 0n && allowance < shares;
  const overBal = shares > shareBal;
  const disabled = (!SW && !native) || (paused && !native) || !isConnected || wrongChain || busy || shares === 0n || overBal || from === to || !!instantBlock;

  const call = (): { to: Address; data: Hex } => {
    const minOut = (outRaw * (10_000n - SWITCH_SLIPPAGE_BPS)) / 10_000n;
    const data = mode === "INSTANT"
      ? encodeFunctionData({ abi: switcherAbi, functionName: "switchInstant", args: [bf, bt, shares, minOut] })
      : encodeFunctionData({ abi: switcherAbi, functionName: "switchQueued", args: [bf, bt, shares] });
    return { to: SW!, data };
  };

  const finish = (hash: Hex) => {
    setStatus("success");
    setTimeout(() => setStatus((s) => (s === "success" ? "idle" : s)), 1500);
    setToast({ ok: true, text: mode === "INSTANT" ? "Switch confirmed" : "Switch queued: it settles at the next price round, then the keeper moves it into the new index", tx: hash });
    setAmount(""); setMax(false);
    reads.refetch(); bal.refetch();
  };

  const submit = async () => {
    if (!pc || !address || !shareToken) return;
    setBusy(true); setToast(null);
    try {
      if (native) {
        const w = { address: C.VirarVault, abi: vaultAbi, functionName: "switchIndex", args: [bf, bt, shares, minSharesOut] } as const;
        await pc.simulateContract({ ...w, account: address, dataSuffix: builderSuffix });
        setStatus("confirm");
        const hash = await writeContractAsync({ ...w, dataSuffix: builderSuffix, chainId: base.id });
        setStatus("pending");
        const rc = await pc.waitForTransactionReceipt({ hash });
        if (rc.status !== "success") throw new Error("Transaction reverted");
        finish(hash);
        return;
      }
      if (!SW) return;
      const approveData = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [SW, shares] });
      const main = call();
      if (needApprove && atomic) {
        setStatus("confirm");
        const { id } = await sendCallsAsync({
          chainId: base.id, forceAtomic: true,
          calls: [{ to: shareToken, data: concatHex([approveData, builderSuffix]) }, { to: main.to, data: concatHex([main.data, builderSuffix]) }],
        });
        setStatus("pending");
        const res = await waitForCallsStatus(config, { id, timeout: 180_000 });
        if (res.status !== "success") throw new Error("Batched switch did not confirm");
        finish((res.receipts?.[res.receipts.length - 1]?.transactionHash ?? "0x") as Hex);
        return;
      }
      if (needApprove) {
        setStatus("confirm");
        const h = await writeContractAsync({ address: shareToken, abi: erc20Abi, functionName: "approve", args: [SW, shares], dataSuffix: builderSuffix, chainId: base.id });
        setStatus("pending");
        const rc = await pc.waitForTransactionReceipt({ hash: h });
        if (rc.status !== "success") throw new Error("Approval reverted");
      }
      await pc.call({ account: address, to: main.to, data: main.data });
      setStatus("confirm");
      const hash: Hex = await (async () => {
        const w = { address: SW, abi: switcherAbi, dataSuffix: builderSuffix, chainId: base.id } as const;
        if (mode === "INSTANT") {
          const minOut = (outRaw * (10_000n - SWITCH_SLIPPAGE_BPS)) / 10_000n;
          return writeContractAsync({ ...w, functionName: "switchInstant", args: [bf, bt, shares, minOut] });
        }
        return writeContractAsync({ ...w, functionName: "switchQueued", args: [bf, bt, shares] });
      })();
      setStatus("pending");
      const rc = await pc.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error("Transaction reverted");
      finish(hash);
    } catch (e) {
      setStatus("idle");
      setToast({ ok: false, text: `Switch failed: ${plainError(e)}` });
    } finally { setBusy(false); }
  };

  const options = indexes.map((x) => ({ value: x.id, label: `${x.name} (${x.setting === "STEADY" ? "Steady" : "High Octane"})` }));
  const grid = layout === "wide" ? "grid gap-3 sm:grid-cols-2 xl:grid-cols-4" : "grid gap-3 sm:grid-cols-2";
  const row = (k: string, v: React.ReactNode, tone = "text-ink") => (
    <div className="flex justify-between gap-3"><span className="text-muted">{k}</span><span className={`text-right ${tone}`}>{v}</span></div>
  );
  const label = !SW && !native ? "Switching is not live yet" : paused && !native ? "New switches are paused" : !isConnected ? "Connect a wallet" : wrongChain ? "Switch to Base"
    : from === to ? "Pick two different indexes"
    : `${needApprove ? (atomic ? "Approve and switch (one step)" : "Approve, then switch") : mode === "INSTANT" ? "Switch now" : "Queue free switch"}`;

  return (
    <div className="num w-full space-y-3 text-xs">
      <div className={grid}>
        <div>
          <div className="t-label mb-1">From</div>
          <Select ariaLabel="From index" value={from} options={options} onChange={(v) => { setFrom(v); setMax(false); if (v === to) setTo(indexes.find((x) => x.id !== v)?.id ?? 0); }} />
        </div>
        <div>
          <div className="t-label mb-1">To</div>
          <Select ariaLabel="To index" value={to} options={options.filter((o) => o.value !== from)} onChange={setTo} />
        </div>
        <div>
          <div className="mb-1 flex justify-between text-[10px] text-muted">
            <label htmlFor="switch-amount">AMOUNT (USDC)</label>
            <span>{isConnected ? `Position ≈ ${usd(Number(formatUnits((shareBal * navPs) / 10n ** 18n, 18)))}` : ""}</span>
          </div>
          <div className="flex gap-2">
            <input id="switch-amount" inputMode="decimal" placeholder="0.00" value={amount}
              onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, "")); setMax(false); }}
              className="w-full min-w-0 rounded-[3px] border border-line-strong bg-canvas px-3 py-2 text-sm font-bold text-ink" />
            <Button variant="outline" className="h-auto" disabled={!isConnected || shareBal === 0n}
              onClick={() => { setAmount(Number(formatUnits((shareBal * navPs) / 10n ** 18n, 18)).toFixed(6)); setMax(true); }}>MAX</Button>
          </div>
        </div>
        <div>
          <div className="t-label mb-1">Mode</div>
          <SegmentedControl ariaLabel="Switch mode" size="sm" value={mode} onChange={setMode} className="grid w-full grid-cols-2"
            options={[{ value: "FREE", label: "Free" }, { value: "INSTANT", label: "Instant" }]} />
        </div>
      </div>

      <div className="space-y-2 rounded-[3px] border border-line-subtle bg-canvas p-3.5">
        {row("Timing", mode === "FREE" ? "NEXT ROUND · two price rounds, finished by the keeper" : native ? "INSTANT · native switch, no swap" : "INSTANT · one transaction", mode === "FREE" ? "font-semibold text-warn" : "font-semibold text-pos")}
        {row("Fee", mode === "FREE" ? "0 bps · no fee"
          : native ? `${redeemBps} bps switch fee${offFrom ? " (incl. off-hours)" : ""} = ${usd(feeUsd)} · stays in the vault`
          : `${redeemBps} bps out${offTo ? ` + ${offTo} bps in (off-hours)` : ""} = ${usd(feeUsd)} · stays in the vault`)}
        {row("Moves into the new index", `${mode === "FREE" ? "about " : ""}${usd(mode === "FREE" ? gross : out)}`, "font-bold text-ink")}
        {mode === "INSTANT" && row("Protection", `reverts if NAV moves more than ${Number(SWITCH_SLIPPAGE_BPS) / 100}%`)}
        {mode === "FREE" && <p className="text-[11px] text-muted">Your shares leave {indexes.find((x) => x.id === from)?.name ?? "the index"} at the next price round&apos;s NAV; the new shares are bought at the round after. If the target is full or paused by then, the USDC comes back to your wallet.</p>}
        {instantBlock && <p className="text-[11px] text-warn">{instantBlock}</p>}
      </div>

      <TxButton status={status} variant="primary" size="lg" className="w-full" onClick={submit} disabled={disabled}>{label}</TxButton>
      {overBal && shares > 0n && <p className="text-[11px] text-warn">Amount is above your position.</p>}
      {toast && (
        <div role="status" className={`rounded-[3px] border p-3 text-[11px] ${toast.ok ? "border-pos text-pos" : "border-warn text-warn"}`}>
          {toast.text}{toast.tx && toast.tx !== "0x" && <> · <a className="underline" href={`${EXPLORER}/tx/${toast.tx}`} target="_blank" rel="noreferrer">view transaction ↗</a></>}
        </div>
      )}
    </div>
  );
}

/** Queued switches of `address` that are not finished yet. "Finish now" is enabled only when an eth_call simulation of
 * process() passes; otherwise the row shows why (off-hours: when the US market opens, in Lagos time). */
export function PendingSwitches({ address, canWrite, switcher = SW, vault = C.VirarVault, label = "" }:
  { address: Address; canWrite: boolean; switcher?: Address; vault?: Address; label?: string }) {
  const SW = switcher;
  const { data: st } = useProtocolState();
  const pc = usePublicClient({ chainId: base.id });
  const { writeContractAsync } = useWriteContract();
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const ids = useReadContracts({
    contracts: [{ address: SW ?? ZERO, abi: switcherAbi, functionName: "switchesOf", args: [address], chainId: base.id }],
    query: { enabled: !!SW, refetchInterval: 60_000 },
  });
  const list = ((ids.data?.[0]?.result as readonly bigint[] | undefined) ?? []).slice(-20);
  const det = useReadContracts({
    contracts: list.flatMap((i) => [
      { address: SW!, abi: switcherAbi, functionName: "getSwitch", args: [i], chainId: base.id },
    ]),
    query: { enabled: !!SW && list.length > 0, refetchInterval: 60_000 },
  });
  const open = list.filter((_, k) => Number((det.data?.[k]?.result as any)?.status) === 1);
  const sims = useQuery<Record<string, QueueStatus>>({
    queryKey: ["switch-status", SW, address, open.map(String).join(",")],
    enabled: !!SW && !!pc && open.length > 0,
    refetchInterval: 60_000,
    queryFn: async () => Object.fromEntries(await Promise.all(open.map(async (i) => [String(i), await switchStatus(pc!, i, address, new Date(), { switcher: SW, vault })] as const))),
  });
  const rows = list.map((id, k) => ({ id, s: det.data?.[k]?.result as any, st: sims.data?.[String(id)] }))
    .filter((x) => x.s && Number(x.s.status) === 1);
  if (!SW || !rows.length) return null;
  const name = (i: number) => st?.indexes.find((x) => x.id === i)?.name ?? `Index ${i}`;

  const processNow = async (id: bigint) => {
    if (!pc) return;
    setBusy(String(id)); setToast(null);
    try {
      const now = await switchStatus(pc, id, address, new Date(), { switcher: SW, vault });
      if (!now.ready) { setToast({ ok: false, text: `Not finished: ${now.reason ?? "it cannot finish yet"}` }); sims.refetch(); return; }
      const hash = await writeContractAsync({ address: SW, abi: switcherAbi, functionName: "process", args: [id], dataSuffix: builderSuffix, chainId: base.id });
      const rc = await pc.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error("Transaction reverted");
      setToast({ ok: true, text: "Switch finished: the deposit into the new index is queued", tx: hash });
      ids.refetch(); det.refetch();
    } catch (e) {
      setToast({ ok: false, text: `Finish failed: ${plainError(e)}` });
    } finally { setBusy(null); sims.refetch(); }
  };

  return (
    <div className="space-y-2">
      {rows.map(({ id, s, st: q }) => (
        <div key={String(id)} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle py-2 last:border-0">
          <span>Switch{label ? ` (${label})` : ""} · {name(Number(s.fromId))} → {name(Number(s.toId))} · {Number(formatUnits(s.shares, 18)).toFixed(4)} shares</span>
          <span className="flex items-center gap-3 text-ink2">
            <span>{!q ? "checking…" : q.ready ? "ready; the keeper finishes it on its next run" : q.reason}</span>
            {canWrite && (
              <Button variant="outline" size="sm" disabled={!!busy || !q?.ready} title={q && !q.ready ? q.reason ?? undefined : undefined}
                onClick={() => processNow(id)}>{busy === String(id) ? "Finishing…" : "Finish now"}</Button>
            )}
          </span>
        </div>
      ))}
      {toast && (
        <div role="status" className={`rounded-[3px] border p-3 text-[11px] ${toast.ok ? "border-pos text-pos" : "border-warn text-warn"}`}>
          {toast.text}{toast.tx && <> · <a className="underline" href={`${EXPLORER}/tx/${toast.tx}`} target="_blank" rel="noreferrer">view transaction ↗</a></>}
        </div>
      )}
    </div>
  );
}
