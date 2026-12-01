// Prepared transactions for agents (GET /api/tx). Reads the live vault state, validates the request, and returns the
// calls to sign: {chainId, steps: [{to, data, value, description}]}, with the ERC-8021 Builder Code suffix already
// appended to each data and a plain-English summary (amount, fee, instant or queued, cap left).
import { concatHex, encodeFunctionData, formatUnits, getAddress, isAddress, parseUnits, type Address, type Hex } from "viem";
import deployment from "../../../../deployments/base.json";
import { builderSuffix } from "../builder";
import { C, INDEX_NAMES, USDC, erc20Abi, vaultAbi } from "../contracts";
import { client } from "./rpc";

export type TxAction = "deposit" | "redeem" | "requestRedeem" | "claim";
export type TxStep = { to: Address; data: Hex; value: "0"; description: string };
export type TxPlan = {
  chainId: 8453;
  action: TxAction;
  address: Address;
  index: { id: number; name: string } | null;
  mode: "instant" | "queued" | null;
  summary: string;
  details: Record<string, number | string | null>;
  notice: string;
  warnings: string[];
  steps: TxStep[];
};

export class TxError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

const NOTICE = "Virar index shares are tracking certificates on Coinbase tokenized stocks, not shares of any company. Not available to US persons. Contracts are unaudited.";
const fmt = (x: number, d = 2) => x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
const usd = (x: number) => `$${fmt(x)}`;
const e18 = (x: bigint) => Number(formatUnits(x, 18));
const u6 = (x: bigint) => Number(formatUnits(x, 6));
const withSuffix = (data: Hex) => concatHex([data, builderSuffix]);
const step = (to: Address, data: Hex, description: string): TxStep => ({ to, data: withSuffix(data), value: "0", description });

export async function planTx(q: { action?: string | null; index?: string | null; amount?: string | null; address?: string | null; mode?: string | null }): Promise<TxPlan> {
  const actions: TxAction[] = ["deposit", "redeem", "requestRedeem", "claim"];
  const action = q.action as TxAction;
  if (!actions.includes(action)) throw new TxError("BAD_INPUT", `action must be one of ${actions.join(", ")}`);
  if (!q.address || !isAddress(q.address)) throw new TxError("BAD_INPUT", "address must be a 0x address");
  const address = getAddress(q.address);
  const pc = client();

  if (action === "claim") {
    const claimable = await pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "claimable", args: [address] });
    if (claimable === 0n) throw new TxError("NOTHING_TO_CLAIM", "Nothing to claim: no settled redemptions or refunds for this address.");
    return {
      chainId: 8453, action, address, index: null, mode: null,
      summary: `Claim ${usd(u6(claimable))} USDC of settled redemptions or refunds to ${address}.`,
      details: { amountUsdc: u6(claimable) }, notice: NOTICE, warnings: [],
      steps: [step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "claim", args: [] }), `Claim ${usd(u6(claimable))} USDC`)],
    };
  }

  const id = Number(q.index);
  if (!Number.isInteger(id) || !deployment.strategies.some((s) => s.id === id)) {
    throw new TxError("BAD_INPUT", `index must be one of ${deployment.strategies.map((s) => `${s.id} (${s.key})`).join(", ")}`);
  }
  const d = deployment.strategies[id];
  const name = `${INDEX_NAMES[d.key] ?? d.key} (${d.variant === "V3" ? "High Octane" : "Steady"})`;
  const bid = BigInt(id);
  const amountStr = (q.amount ?? "").trim();
  const max = amountStr === "max" && action !== "deposit";
  if (!max && !/^\d+(\.\d{1,6})?$/.test(amountStr)) throw new TxError("BAD_INPUT", "amount must be a USDC amount with up to 6 decimals (or \"max\" to redeem everything)");
  const assets = max ? 0n : parseUnits(amountStr, 6);
  if (!max && assets === 0n) throw new TxError("BAD_INPUT", "amount must be greater than 0");

  const [instant, navPsRaw, navRaw, capRaw, globalRaw, totalRaw, shareToken, exitBps] = await Promise.all([
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "nav", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "tvlCap", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "globalCap" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "totalNav" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "share", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "exitFeeBps" }),
  ]);
  const [open, offBpsRaw] = instant;
  const offBps = Number(offBpsRaw);
  const navPs = e18(navPsRaw);

  if (action === "deposit") {
    const [bal, allowance] = await Promise.all([
      pc.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      pc.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, C.VirarVault] }),
    ]);
    const amt = u6(assets);
    // prepared, not sent: a short balance is a warning (the wallet may be funded before signing), not a refusal
    const warnings = assets > bal ? [`This address holds ${usd(u6(bal))} USDC; the deposit will fail until it holds at least ${usd(amt)}.`] : [];
    const capLeft = Math.max(0, Math.min(e18(capRaw) - e18(navRaw), e18(globalRaw) - e18(totalRaw)));
    if (amt > capLeft) throw new TxError("CAP_REACHED", `Cap reached: ${name} can take ${usd(capLeft)} more.`);
    const want = q.mode === "instant" || q.mode === "queued" ? q.mode : "auto";
    if (want === "instant" && !open) throw new TxError("OUTSIDE_WINDOW", "Outside the trading window: instant deposits are closed (feeds paused or outside US hours). Use mode=queued (free, settles at the next price round).");
    const mode: "instant" | "queued" = want === "queued" ? "queued" : open ? "instant" : "queued";
    const feeBps = mode === "instant" ? offBps : 0;
    const estShares = (amt * (1 - feeBps / 1e4)) / (navPs || 1);
    const steps: TxStep[] = [];
    if (allowance < assets) {
      steps.push(step(USDC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [C.VirarVault, assets] }), `Approve ${usd(amt)} USDC for the Virar vault`));
    }
    steps.push(mode === "instant"
      ? step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "deposit", args: [bid, assets, address] }), `Deposit ${usd(amt)} USDC into ${name}`)
      : step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "requestDeposit", args: [bid, assets, address] }), `Request a queued deposit of ${usd(amt)} USDC into ${name}`));
    return {
      chainId: 8453, action, address, index: { id, name }, mode,
      summary: `${mode === "instant" ? "Instant deposit" : "Queued deposit"} of ${usd(amt)} USDC into ${name}. Fee: ${feeBps} bps (${usd((amt * feeBps) / 1e4)}), kept in the vault. ` +
        (mode === "instant" ? `You receive about ${fmt(estShares, 4)} shares at NAV ${usd(navPs)} per share. ` : "It settles free at the first price round after the request, at that round's NAV. ") +
        `Cap left after this: ${usd(capLeft - amt)}.` + (steps.length > 1 ? " Includes a USDC approval first." : ""),
      details: { amountUsdc: amt, feeBps, feeUsdc: (amt * feeBps) / 1e4, navPerShare: navPs, estShares: mode === "instant" ? estShares : null, capLeftAfter: capLeft - amt },
      notice: NOTICE, warnings, steps,
    };
  }

  // redeem / requestRedeem: amount in USDC is converted to shares at the current NAV ("max" = the whole balance)
  const shareBal = await pc.readContract({ address: shareToken, abi: erc20Abi, functionName: "balanceOf", args: [address] });
  if (shareBal === 0n) throw new TxError("INSUFFICIENT_BALANCE", `No ${name} shares at this address.`);
  const shares = max ? shareBal : (assets * 10n ** 12n * 10n ** 18n) / navPsRaw;
  if (shares > shareBal) throw new TxError("INSUFFICIENT_BALANCE", `Amount is above this address's position: about ${usd(e18(shareBal) * navPs)}.`);
  const gross = e18(shares) * navPs;

  if (action === "redeem") {
    if (!open) throw new TxError("OUTSIDE_WINDOW", "Outside the trading window: instant redemptions are closed (feeds paused or outside US hours). Use action=requestRedeem (free, settles at the next price round).");
    const feeBps = Number(exitBps) + offBps;
    const net = gross * (1 - feeBps / 1e4);
    const [avail, book] = await Promise.all([
      pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "availableUsdc" }),
      pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [bid] }),
    ]);
    const limit = Math.min(u6(avail), Math.max(0, u6(book)));
    if (net > limit) throw new TxError("INSUFFICIENT_INSTANT_LIQUIDITY", `Insufficient instant liquidity: up to ${usd(limit)} can be redeemed instantly right now. Use action=requestRedeem (free, queued).`);
    return {
      chainId: 8453, action, address, index: { id, name }, mode: "instant",
      summary: `Instant redemption of ${fmt(e18(shares), 4)} ${name} shares (about ${usd(gross)} at NAV ${usd(navPs)}). Fee: ${feeBps} bps (${usd(gross - net)}), kept in the vault for remaining holders. You receive about ${usd(net)} USDC.`,
      details: { shares: e18(shares), grossUsdc: gross, feeBps, feeUsdc: gross - net, estUsdc: net, instantLimitUsdc: limit },
      notice: NOTICE, warnings: [],
      steps: [step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "redeem", args: [bid, shares, address] }), `Redeem ${fmt(e18(shares), 4)} ${name} shares`)],
    };
  }

  return {
    chainId: 8453, action, address, index: { id, name }, mode: "queued",
    summary: `Queued redemption of ${fmt(e18(shares), 4)} ${name} shares (about ${usd(gross)} at today's NAV). No fee. It settles at the first price round after the request, at that round's NAV; then claim the USDC (action=claim).`,
    details: { shares: e18(shares), estUsdc: gross, feeBps: 0, feeUsdc: 0 },
    notice: NOTICE, warnings: [],
    steps: [step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "requestRedeem", args: [bid, shares, address] }), `Request a queued redemption of ${fmt(e18(shares), 4)} ${name} shares`)],
  };
}
