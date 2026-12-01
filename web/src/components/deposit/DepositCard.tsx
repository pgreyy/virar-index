"use client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError, formatUnits, parseUnits, type Address, type Hex } from "viem";
import { useAccount, usePublicClient, useReadContracts, useWriteContract } from "wagmi";
import { base } from "wagmi/chains";
import { useProtocolState } from "@/components/providers";
import { C, EXPLORER, USDC, erc20Abi, vaultAbi } from "@/lib/contracts";
import { usd } from "@/lib/format";
import { builderSuffix } from "@/lib/wagmi";

type Toast = { kind: "ok" | "err"; text: string; tx?: string } | null;

const REASONS: Record<string, string> = {
  CapExceeded: "Cap reached",
  NotInSession: "Outside trading window",
  OutsideInstantWindow: "Outside trading window",
  InsufficientLiquidity: "Insufficient instant liquidity",
  ZeroAmount: "Amount is zero",
  NotOpen: "This index is not open",
  NavIsZero: "This index has no value to redeem against",
  EnforcedPause: "The vault is paused",
  ERC20InsufficientAllowance: "USDC allowance too low",
  ERC20InsufficientBalance: "Balance too low",
};

function plainError(e: unknown): string {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return "Rejected in wallet";
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = rev?.data?.errorName;
    if (name) return REASONS[name] ?? name;
    return e.shortMessage;
  }
  return (e as Error)?.message ?? "Transaction failed";
}

function useGeo() {
  return useQuery<{ country: string | null; blocked: boolean }>({ queryKey: ["geo"], queryFn: async () => (await fetch("/api/geo")).json(), staleTime: Infinity });
}

export function DepositCard() {
  const { data: st } = useProtocolState();
  const { address, isConnected, chainId } = useAccount();
  const pc = usePublicClient({ chainId: base.id });
  const { writeContractAsync } = useWriteContract();
  const geo = useGeo();
  const [mode, setMode] = useState<"DEPOSIT" | "REDEEM">("DEPOSIT");
  const [id, setId] = useState(0);
  const [amount, setAmount] = useState("");
  const [maxShares, setMaxShares] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [attested, setAttested] = useState(false);
  const ix = st?.indexes.find((x) => x.id === id);
  const bid = BigInt(id);

  useEffect(() => {
    if (!address) return;
    try { setAttested(localStorage.getItem(`virar-attest-${address.toLowerCase()}`) === "1"); } catch { setAttested(false); }
  }, [address]);

  const acct = (address ?? "0x0000000000000000000000000000000000000000") as Address;
  const reads = useReadContracts({
    contracts: [
      { address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [acct], chainId: base.id },
      { address: USDC, abi: erc20Abi, functionName: "allowance", args: [acct, C.VirarVault], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "share", args: [bid], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [bid], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [bid], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "availableUsdc", chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [bid], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "claimable", args: [acct], chainId: base.id },
      { address: C.VirarVault, abi: vaultAbi, functionName: "exitFeeBps", chainId: base.id },
    ],
    query: { refetchInterval: 30_000 },
  });
  const r = reads.data;
  const usdcBal = (r?.[0]?.result as bigint | undefined) ?? 0n;
  const allowance = (r?.[1]?.result as bigint | undefined) ?? 0n;
  const shareToken = r?.[2]?.result as Address | undefined;
  const instant = r?.[3]?.result as readonly [boolean, bigint] | undefined;
  const navPs = (r?.[4]?.result as bigint | undefined) ?? 10n ** 18n;
  const avail = (r?.[5]?.result as bigint | undefined) ?? 0n;
  const book = (r?.[6]?.result as bigint | undefined) ?? 0n;
  const claimable = (r?.[7]?.result as bigint | undefined) ?? 0n;
  const exitBps = Number((r?.[8]?.result as number | undefined) ?? 10);

  const shareBalQ = useReadContracts({
    contracts: shareToken ? [{ address: shareToken, abi: erc20Abi, functionName: "balanceOf", args: [acct], chainId: base.id }] : [],
    query: { enabled: !!shareToken && !!address, refetchInterval: 30_000 },
  });
  const shareBal = (shareBalQ.data?.[0]?.result as bigint | undefined) ?? 0n;

  // the wallet's unsettled queue requests across all indexes
  const queue = useQuery({
    queryKey: ["queue", address],
    enabled: !!address && !!pc && !!st,
    refetchInterval: 60_000,
    queryFn: async () => {
      const out: { id: number; name: string; index: number; kind: "Deposit" | "Redeem"; amount: string; time: number }[] = [];
      for (const x of st!.indexes) {
        const [head, len] = await Promise.all([
          pc!.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "queueHead", args: [BigInt(x.id)] }),
          pc!.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "queueLength", args: [BigInt(x.id)] }),
        ]);
        for (let i = head; i < len; i++) {
          const q = await pc!.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "request", args: [BigInt(x.id), i] });
          if (q.receiver.toLowerCase() !== address!.toLowerCase()) continue;
          out.push({
            id: x.id, name: `${x.name} (${x.setting === "STEADY" ? "Steady" : "High Octane"})`, index: Number(i),
            kind: q.kind === 0 ? "Deposit" : "Redeem",
            amount: q.kind === 0 ? `${formatUnits(q.amount, 6)} USDC` : `${Number(formatUnits(q.amount, 18)).toFixed(4)} shares`,
            time: Number(q.time),
          });
        }
      }
      return out;
    },
  });

  // quote
  const open = !!instant?.[0];
  const offBps = Number(instant?.[1] ?? 0n);
  const amt = Number(amount) || 0;
  const assetsIn = (() => { try { return amt > 0 ? parseUnits(amount, 6) : 0n; } catch { return 0n; } })();
  const sharesOut = mode === "REDEEM" ? (maxShares ? shareBal : navPs > 0n ? (assetsIn * 10n ** 12n * 10n ** 18n) / navPs : 0n) : 0n;
  const grossRedeem = Number(formatUnits((sharesOut * navPs) / 10n ** 18n, 18));
  const instantLimit = Number(formatUnits(avail < (book > 0n ? book : 0n) ? avail : book > 0n ? book : 0n, 6));
  const redeemFeeBps = exitBps + offBps;
  const netInstant = grossRedeem * (1 - redeemFeeBps / 1e4);
  const tooBigForInstant = mode === "REDEEM" && netInstant > instantLimit;
  const queued = !open || tooBigForInstant;
  const feeBps = mode === "DEPOSIT" ? (queued ? 0 : offBps) : queued ? 0 : redeemFeeBps;
  const feeUsd = (mode === "DEPOSIT" ? amt : grossRedeem) * (feeBps / 1e4);
  const capRemaining = ix ? Math.max(0, Math.min(ix.cap - ix.tvl, (st?.vault.globalCap ?? Infinity) - (st?.vault.totalTvl ?? 0))) : 0;
  const navUsd = Number(formatUnits(navPs, 18));
  const receive = mode === "DEPOSIT"
    ? `${((amt * (1 - feeBps / 1e4)) / (navUsd || 1)).toFixed(4)} shares`
    : `${queued ? "about " : ""}${usd(queued ? grossRedeem : netInstant)}`;
  const balanceLabel = mode === "DEPOSIT"
    ? `Balance: ${Number(formatUnits(usdcBal, 6)).toLocaleString("en-US", { maximumFractionDigits: 2 })} USDC`
    : `Shares: ${Number(formatUnits(shareBal, 18)).toFixed(4)} (≈ ${usd(Number(formatUnits((shareBal * navPs) / 10n ** 18n, 18)))})`;

  const blockedUS = mode === "DEPOSIT" && geo.data?.blocked;
  const needAttest = mode === "DEPOSIT" && !attested;
  const overCap = mode === "DEPOSIT" && amt > capRemaining;
  const overBal = mode === "DEPOSIT" ? assetsIn > usdcBal : sharesOut > shareBal;
  const needApprove = mode === "DEPOSIT" && assetsIn > 0n && allowance < assetsIn;
  const wrongChain = isConnected && chainId !== base.id;

  const run = async (label: string, args: Parameters<typeof writeContractAsync>[0]) => {
    if (!pc || !address) return;
    setBusy(label);
    setToast(null);
    try {
      await pc.simulateContract({ ...(args as any), account: address, dataSuffix: builderSuffix });
      const hash: Hex = await writeContractAsync({ ...(args as any), dataSuffix: builderSuffix, chainId: base.id });
      const rc = await pc.waitForTransactionReceipt({ hash });
      if (rc.status !== "success") throw new Error("Transaction reverted");
      setToast({ kind: "ok", text: `${label} confirmed`, tx: hash });
      reads.refetch(); shareBalQ.refetch(); queue.refetch();
      return true;
    } catch (e) {
      setToast({ kind: "err", text: `${label} failed: ${plainError(e)}` });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (mode === "DEPOSIT") {
      if (needApprove) {
        const ok = await run("Approve USDC", { address: USDC, abi: erc20Abi, functionName: "approve", args: [C.VirarVault, assetsIn] });
        if (!ok) return;
      }
      await run(queued ? "Deposit request" : "Deposit", {
        address: C.VirarVault, abi: vaultAbi, functionName: queued ? "requestDeposit" : "deposit", args: [bid, assetsIn, address!],
      });
    } else {
      await run(queued ? "Redeem request" : "Redeem", {
        address: C.VirarVault, abi: vaultAbi, functionName: queued ? "requestRedeem" : "redeem", args: [bid, sharesOut, address!],
      });
    }
    setAmount(""); setMaxShares(false);
  };

  const disabled = !isConnected || wrongChain || !!busy || assetsIn === 0n && !(mode === "REDEEM" && maxShares && shareBal > 0n)
    || blockedUS || (needAttest) || overCap || overBal;
  const label = !isConnected ? "Connect a wallet" : wrongChain ? "Switch to Base" : blockedUS ? "Not available in the US"
    : busy ? `${busy}…` : mode === "DEPOSIT" ? (needApprove ? "Approve USDC, then deposit" : queued ? "Request deposit" : "Deposit")
    : queued ? "Request redeem" : "Redeem";

  const row = (k: string, v: React.ReactNode, tone = "text-ink") => (
    <div className="flex justify-between gap-3"><span className="text-muted">{k}</span><span className={`text-right ${tone}`}>{v}</span></div>
  );

  return (
    <div className="space-y-5">
      <div className="space-y-5 rounded-[4px] border border-line-strong bg-surface p-6">
        <div className="flex items-center justify-between border-b border-line-subtle pb-3">
          <div>
            <div className="t-eyebrow text-[10px]">SHARED BASE VAULT</div>
            <h2 className="font-display text-xl font-bold">Deposit / Redeem USDC</h2>
          </div>
          <div className="num flex gap-1 text-xs" role="tablist">
            {(["DEPOSIT", "REDEEM"] as const).map((m) => (
              <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setAmount(""); setMaxShares(false); setToast(null); }}
                className={`rounded-[2px] px-2.5 py-1 ${mode === m ? "bg-accent font-semibold text-on-accent" : "text-ink2"}`}>
                {m === "DEPOSIT" ? "Deposit" : "Redeem"}
              </button>
            ))}
          </div>
        </div>

        <div className="num space-y-3 text-xs">
          <div>
            <label htmlFor="index" className="t-label mb-1 block">Index</label>
            <select id="index" value={id} onChange={(e) => { setId(Number(e.target.value)); setMaxShares(false); }}
              className="w-full rounded-[3px] border border-line-strong bg-canvas px-3 py-2.5 text-ink">
              {(st?.indexes ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.setting === "STEADY" ? "Steady" : "High Octane"} · {Math.round(x.volTarget * 100)}% vol · {usd(x.navPerShare, 4)} NAV)
                </option>
              ))}
            </select>
          </div>
          <div>
            <div className="mb-1 flex justify-between text-[10px] text-muted">
              <label htmlFor="amount">AMOUNT (USDC)</label>
              <span>{isConnected ? balanceLabel : "Connect a wallet to see balances"}</span>
            </div>
            <div className="flex gap-2">
              <input id="amount" inputMode="decimal" placeholder="0.00" value={amount}
                onChange={(e) => { setAmount(e.target.value.replace(/[^0-9.]/g, "")); setMaxShares(false); }}
                className="w-full rounded-[3px] border border-line-strong bg-canvas px-3 py-2.5 text-base font-bold text-ink" />
              <button disabled={!isConnected}
                onClick={() => {
                  if (mode === "DEPOSIT") setAmount(formatUnits(usdcBal, 6));
                  else { setAmount(Number(formatUnits((shareBal * navPs) / 10n ** 18n, 18)).toFixed(6)); setMaxShares(true); }
                }}
                className="rounded-[3px] border border-line-strong px-3 font-semibold text-ink2 disabled:opacity-50">MAX</button>
            </div>
          </div>

          <div className="space-y-2 rounded-[3px] border border-line-subtle bg-canvas p-3.5">
            {row("Settlement", queued ? "QUEUED · settles next round" : "INSTANT", queued ? "font-semibold text-warn" : "font-semibold text-pos")}
            {row("Fee", `${feeBps} bps (${usd(feeUsd)}) · stays in the vault`)}
            {row("You receive", receive, "font-bold text-ink")}
            {mode === "DEPOSIT" && row("Cap remaining", ix ? usd(capRemaining) : "–", overCap ? "text-warn" : "text-ink")}
            {mode === "REDEEM" && row("Instant available", `up to ${usd(instantLimit)}`)}
            {tooBigForInstant && open && <p className="text-[11px] text-warn">Larger than instant liquidity; queued for free.</p>}
            {queued && <p className="text-[11px] text-muted">Queued requests pay no fee and settle at the NAV of the first price round after the request.</p>}
          </div>

          {mode === "DEPOSIT" && isConnected && !attested && (
            <label className="flex cursor-pointer items-start gap-2 text-[11px] text-ink2">
              <input type="checkbox" className="mt-0.5" onChange={(e) => {
                setAttested(e.target.checked);
                try { if (address) localStorage.setItem(`virar-attest-${address.toLowerCase()}`, e.target.checked ? "1" : "0"); } catch { /* private mode */ }
              }} />
              I am not a US person and understand these are tracking certificates.
            </label>
          )}
          {blockedUS && <p className="text-[11px] text-warn">Deposits are not available to visitors from the United States.</p>}

          <button onClick={submit} disabled={disabled}
            className="w-full rounded-[4px] bg-accent py-3 font-semibold uppercase tracking-wider text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
            {label}
          </button>
          {overCap && <p className="text-[11px] text-warn">Above the remaining cap of {usd(capRemaining)}.</p>}
          {overBal && assetsIn > 0n && <p className="text-[11px] text-warn">Amount is above your balance.</p>}

          {toast && (
            <div role="status" className={`rounded-[3px] border p-3 text-[11px] ${toast.kind === "ok" ? "border-pos text-pos" : "border-warn text-warn"}`}
              style={{ background: `color-mix(in srgb, var(${toast.kind === "ok" ? "--accent-positive" : "--accent-warning"}) 10%, transparent)` }}>
              {toast.text}
              {toast.tx && <> · <a className="underline" href={`${EXPLORER}/tx/${toast.tx}`} target="_blank" rel="noreferrer">view transaction ↗</a></>}
            </div>
          )}
        </div>
      </div>

      {isConnected && (
        <div className="num space-y-2 rounded-[4px] border border-line-subtle bg-surface p-4 text-xs">
          <div className="font-bold">YOUR QUEUED REQUESTS</div>
          {queue.data?.length ? queue.data.map((q) => (
            <div key={`${q.id}-${q.index}`} className="flex justify-between gap-3 border-b border-line-subtle py-1.5 last:border-0">
              <span>{q.kind} · {q.name}</span>
              <span className="text-ink2">{q.amount} · pending since {new Date(q.time * 1000).toLocaleString()}</span>
            </div>
          )) : <p className="text-muted">{queue.isLoading ? "Reading the queue…" : "No pending requests."}</p>}
          <div className="flex items-center justify-between gap-3 pt-2">
            <span>Settled and ready to claim: <strong>{usd(Number(formatUnits(claimable, 6)))}</strong></span>
            <button disabled={claimable === 0n || !!busy || wrongChain}
              onClick={() => run("Claim", { address: C.VirarVault, abi: vaultAbi, functionName: "claim", args: [] })}
              className="rounded-[3px] bg-accent px-3 py-1.5 font-semibold text-on-accent disabled:opacity-40">Claim</button>
          </div>
        </div>
      )}
    </div>
  );
}
