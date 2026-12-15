// Prepared transactions for agents (GET /api/tx). Reads the live vault state, validates the request, and returns the
// calls to sign: {chainId, steps: [{to, data, value, description}]}, with the ERC-8021 Builder Code suffix already
// appended to each data and a plain-English summary (amount, fee, instant or queued, cap left).
import { concatHex, encodeFunctionData, formatUnits, getAddress, isAddress, parseUnits, type Address, type Hex } from "viem";
import { deployment } from "@/lib/deployment";
import { builderSuffix } from "../builder";
import { C, INDEX_NAMES, SWITCH_SLIPPAGE_BPS, USDC, VAULT_VERSION, deploymentV1, erc20Abi, switcherAbi, vaultAbi } from "../contracts";
import { client } from "./rpc";
import { nextOpenLagos } from "../queueStatus";

export type TxAction = "deposit" | "redeem" | "requestRedeem" | "claim" | "switch" | "migrate" | "migrateClaim";
export type TxStep = { to: Address; data: Hex; value: "0"; description: string };
export type TxPlan = {
  chainId: 8453;
  action: TxAction;
  address: Address;
  index: { id: number; name: string } | null;
  to?: { id: number; name: string };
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

export async function planTx(q: { action?: string | null; index?: string | null; to?: string | null; amount?: string | null; address?: string | null; mode?: string | null }): Promise<TxPlan> {
  const actions: TxAction[] = ["deposit", "redeem", "requestRedeem", "claim", "switch", "migrate", "migrateClaim"];
  const action = q.action as TxAction;
  if (!actions.includes(action)) throw new TxError("BAD_INPUT", `action must be one of ${actions.join(", ")}`);
  if (!q.address || !isAddress(q.address)) throw new TxError("BAD_INPUT", "address must be a 0x address");
  const address = getAddress(q.address);
  const pc = client();

  if (action === "migrate") return planMigrate(address, q.index);
  if (action === "migrateClaim") return planMigrateClaim(address, q.index);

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

  const id = indexId(q.index, "index");
  const name = indexName(id);
  const bid = BigInt(id);
  const amountStr = (q.amount ?? "").trim();
  if (action === "switch") return planSwitch(address, id, indexId(q.to, "to"), amountStr, q.mode);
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

function indexId(v: string | null | undefined, param: string): number {
  const id = Number(v);
  if (v == null || v === "" || !Number.isInteger(id) || !deployment.strategies.some((s) => s.id === id)) {
    throw new TxError("BAD_INPUT", `${param} must be one of ${deployment.strategies.map((s) => `${s.id} (${s.key})`).join(", ")}`);
  }
  return id;
}

function indexName(id: number): string {
  const d = deployment.strategies[id];
  return `${INDEX_NAMES[d.key] ?? d.key} (${d.variant === "V3" ? "High Octane" : "Steady"})`;
}

/** Switch a position from one index to another through VirarSwitcher. Free (queued) unless mode=instant. */
async function planSwitch(address: Address, fromId: number, toId: number, amountStr: string, modeQ?: string | null): Promise<TxPlan> {
  if (fromId === toId) throw new TxError("BAD_INPUT", "index and to must be different indexes");
  if (VAULT_VERSION === 2 && modeQ === "instant") return planNativeSwitch(address, fromId, toId, amountStr);
  const sw = (C as Record<string, Address | undefined>).VirarSwitcher;
  if (!sw) throw new TxError("UNAVAILABLE", "Switching is not deployed yet.", 503);
  const max = amountStr === "max";
  if (!max && !/^\d+(\.\d{1,6})?$/.test(amountStr)) throw new TxError("BAD_INPUT", "amount must be a USDC amount with up to 6 decimals (or \"max\" to switch everything)");
  const assets = max ? 0n : parseUnits(amountStr, 6);
  if (!max && assets === 0n) throw new TxError("BAD_INPUT", "amount must be greater than 0");
  const mode: "instant" | "queued" = modeQ === "instant" ? "instant" : "queued";
  const pc = client();
  const from = BigInt(fromId), to = BigInt(toId);
  const fromName = indexName(fromId), toName = indexName(toId);

  const [shareToken, navPsRaw, paused] = await Promise.all([
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "share", args: [from] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [from] }),
    pc.readContract({ address: sw, abi: switcherAbi, functionName: "paused" }),
  ]);
  if (paused) throw new TxError("PAUSED", "New switches are paused right now.");
  const [shareBal, allowance] = await Promise.all([
    pc.readContract({ address: shareToken, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
    pc.readContract({ address: shareToken, abi: erc20Abi, functionName: "allowance", args: [address, sw] }),
  ]);
  if (shareBal === 0n) throw new TxError("INSUFFICIENT_BALANCE", `No ${fromName} shares at this address.`);
  const shares = max ? shareBal : (assets * 10n ** 12n * 10n ** 18n) / navPsRaw;
  const navPs = e18(navPsRaw);
  if (shares > shareBal) throw new TxError("INSUFFICIENT_BALANCE", `Amount is above this address's position: about ${usd(e18(shareBal) * navPs)}.`);
  const gross = e18(shares) * navPs;

  const steps: TxStep[] = [];
  if (allowance < shares) {
    steps.push(step(shareToken, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [sw, shares] }), `Approve ${fmt(e18(shares), 4)} ${fromName} shares for the Virar switcher`));
  }

  if (mode === "queued") {
    steps.push(step(sw, encodeFunctionData({ abi: switcherAbi, functionName: "switchQueued", args: [from, to, shares] }),
      `Queue a free switch of ${fmt(e18(shares), 4)} ${fromName} shares into ${toName}`));
    return {
      chainId: 8453, action: "switch", address, index: { id: fromId, name: fromName }, to: { id: toId, name: toName }, mode,
      summary: `Free switch of ${fmt(e18(shares), 4)} ${fromName} shares (about ${usd(gross)} at today's NAV) into ${toName}. No fee. ` +
        `The redemption settles at the next price round; the keeper then queues the deposit into ${toName} for this address, which settles at the round after. ` +
        `If ${toName} is full or paused by then, the USDC is sent to this address instead.` + (steps.length > 1 ? " Includes a share approval first." : ""),
      details: { shares: e18(shares), estUsdc: gross, feeBps: 0, feeUsdc: 0 },
      notice: NOTICE, warnings: [], steps,
    };
  }

  const [stFrom, stTo, exitBps, out, avail, book, navTo, capTo, globalCap, totalNav] = await Promise.all([
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [from] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [to] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "exitFeeBps" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "previewRedeem", args: [from, shares] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "availableUsdc" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "usdcBook", args: [from] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "nav", args: [to] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "tvlCap", args: [to] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "globalCap" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "totalNav" }),
  ]);
  if (!stFrom[0] || !stTo[0]) throw new TxError("OUTSIDE_WINDOW", "Outside the trading window: instant switching is closed for one of the indexes. Use the free switch (mode=queued).");
  const limit = Math.min(u6(avail), Math.max(0, u6(book)));
  if (u6(out) > limit) throw new TxError("INSUFFICIENT_INSTANT_LIQUIDITY", `Insufficient instant liquidity: up to ${usd(limit)} can leave ${fromName} instantly right now. Use the free switch (mode=queued).`);
  const capLeft = Math.max(0, Math.min(e18(capTo) - e18(navTo), e18(globalCap) - e18(totalNav)));
  if (u6(out) > capLeft) throw new TxError("CAP_REACHED", `Cap reached: ${toName} can take ${usd(capLeft)} more.`);
  const redeemBps = Number(exitBps) + Number(stFrom[1]);
  const depositBps = Number(stTo[1]);
  const usdcOut = u6(out);
  const fee = gross - usdcOut + (usdcOut * depositBps) / 1e4;
  const minOut = (out * (10_000n - SWITCH_SLIPPAGE_BPS)) / 10_000n;
  steps.push(step(sw, encodeFunctionData({ abi: switcherAbi, functionName: "switchInstant", args: [from, to, shares, minOut] }),
    `Switch ${fmt(e18(shares), 4)} ${fromName} shares into ${toName} now`));
  return {
    chainId: 8453, action: "switch", address, index: { id: fromId, name: fromName }, to: { id: toId, name: toName }, mode,
    summary: `Instant switch of ${fmt(e18(shares), 4)} ${fromName} shares (about ${usd(gross)}) into ${toName} in one transaction. ` +
      `Fee: ${redeemBps} bps on the way out${depositBps ? ` and ${depositBps} bps off-hours on the way in` : ""} (${usd(fee)} total), kept in the vault. ` +
      `About ${usd(usdcOut)} moves into ${toName}; the switch reverts if NAV moves more than ${Number(SWITCH_SLIPPAGE_BPS) / 100}% before it lands.` + (steps.length > 1 ? " Includes a share approval first." : ""),
    details: { shares: e18(shares), grossUsdc: gross, redeemFeeBps: redeemBps, depositFeeBps: depositBps, feeUsdc: fee, estUsdc: usdcOut, minUsdcOut: u6(minOut) },
    notice: NOTICE, warnings: [], steps,
  };
}

/** Shares of `fromId` for a USDC amount at today's NAV ("max" = whole balance), with the balance checks. */
async function sharesFor(vault: Address, address: Address, id: number, amountStr: string) {
  const pc = client();
  const max = amountStr === "max";
  if (!max && !/^\d+(\.\d{1,6})?$/.test(amountStr)) throw new TxError("BAD_INPUT", "amount must be a USDC amount with up to 6 decimals (or \"max\" for the whole position)");
  const assets = max ? 0n : parseUnits(amountStr, 6);
  if (!max && assets === 0n) throw new TxError("BAD_INPUT", "amount must be greater than 0");
  const [token, navPsRaw] = await Promise.all([
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "share", args: [BigInt(id)] }),
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "navPerShare", args: [BigInt(id)] }),
  ]);
  const bal = await pc.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [address] });
  if (bal === 0n) throw new TxError("INSUFFICIENT_BALANCE", `No ${indexName(id)} shares at this address.`);
  const shares = max ? bal : (assets * 10n ** 30n) / navPsRaw;
  if (shares > bal) throw new TxError("INSUFFICIENT_BALANCE", `Amount is above this address's position: about ${usd(e18(bal) * e18(navPsRaw))}.`);
  return { shares, navPs: e18(navPsRaw), navPsRaw };
}

/** Vault v2 native switch: burn from-shares and mint to-shares at the same oracle NAV, one call, no approval. */
async function planNativeSwitch(address: Address, fromId: number, toId: number, amountStr: string): Promise<TxPlan> {
  const pc = client();
  const from = BigInt(fromId), to = BigInt(toId);
  const fromName = indexName(fromId), toName = indexName(toId);
  const { shares, navPs } = await sharesFor(C.VirarVault, address, fromId, amountStr);
  const [stFrom, stTo, feeBps, navPsTo, navTo, capTo] = await Promise.all([
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [from] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [to] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "switchFeeBps" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "navPerShare", args: [to] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "nav", args: [to] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "tvlCap", args: [to] }),
  ]);
  if (!stFrom[0] || !stTo[0]) throw new TxError("OUTSIDE_WINDOW", "Outside the trading window: the native switch needs live, in-session feeds on both indexes. Use the free switch (mode=queued).");
  const bps = Number(feeBps) + Number(stFrom[1]);
  const gross = e18(shares) * navPs;
  const moved = gross * (1 - bps / 1e4);
  const capLeft = Math.max(0, e18(capTo) - e18(navTo));
  if (moved > capLeft) throw new TxError("CAP_REACHED", `Cap reached: ${toName} can take ${usd(capLeft)} more.`);
  const expShares = (parseUnits(moved.toFixed(12), 18) * 10n ** 18n) / navPsTo;
  const minOut = (expShares * (10_000n - SWITCH_SLIPPAGE_BPS)) / 10_000n;
  return {
    chainId: 8453, action: "switch", address, index: { id: fromId, name: fromName }, to: { id: toId, name: toName }, mode: "instant",
    summary: `Instant native switch of ${fmt(e18(shares), 4)} ${fromName} shares (about ${usd(gross)}) into ${toName}, in one call with no approval. ` +
      `Fee: ${bps} bps (${usd(gross - moved)}), kept in the vault. About ${fmt(e18(expShares), 4)} ${toName} shares; the call reverts below ${fmt(e18(minOut), 4)}.`,
    details: { shares: e18(shares), grossUsdc: gross, feeBps: bps, feeUsdc: gross - moved, estUsdc: moved, estShares: e18(expShares), minSharesOut: e18(minOut) },
    notice: NOTICE, warnings: [],
    steps: [step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "switchIndex", args: [from, to, shares, minOut] }), `Switch ${fmt(e18(shares), 4)} ${fromName} shares into ${toName}`)],
  };
}

/** Moves a whole v1 position (one index) to vault v2: redeem in v1, then deposit the USDC into the same index in v2.
 *  Holder-signed; only offered once v2 is the active vault. */
async function planMigrate(address: Address, indexQ?: string | null): Promise<TxPlan> {
  if (VAULT_VERSION !== 2) throw new TxError("UNAVAILABLE", "Migration opens when vault v2 goes live.", 503);
  const id = indexId(indexQ, "index");
  const pc = client();
  const v1 = deploymentV1.contracts.VirarVault as Address;
  const name = indexName(id);
  const { shares, navPs } = await sharesFor(v1, address, id, "max");
  const [instant, out, allowance] = await Promise.all([
    pc.readContract({ address: v1, abi: vaultAbi, functionName: "instantStatus", args: [BigInt(id)] }),
    pc.readContract({ address: v1, abi: vaultAbi, functionName: "previewRedeem", args: [BigInt(id), shares] }),
    pc.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, C.VirarVault] }),
  ]);
  const gross = e18(shares) * navPs;
  if (!instant[0]) {
    return {
      chainId: 8453, action: "migrate", address, index: { id, name }, mode: "queued",
      summary: `Step 1 of 2: your v1 shares are queued and redeem at the next round (after ${nextOpenLagos()} Lagos). Come back to Portfolio to claim and deposit into v2. (${name}: ${fmt(e18(shares), 4)} v1 shares, about ${usd(gross)}; agents: action=migrateClaim&index=${id} once it settles.)`,
      details: { shares: e18(shares), estUsdc: gross, feeBps: 0 },
      notice: NOTICE, warnings: [],
      steps: [step(v1, encodeFunctionData({ abi: vaultAbi, functionName: "requestRedeem", args: [BigInt(id), shares, address] }), `Queue a free redemption of ${fmt(e18(shares), 4)} ${name} shares from vault v1`)],
    };
  }
  const steps: TxStep[] = [step(v1, encodeFunctionData({ abi: vaultAbi, functionName: "redeem", args: [BigInt(id), shares, address] }), `Redeem ${fmt(e18(shares), 4)} ${name} shares from vault v1`)];
  if (allowance < out) steps.push(step(USDC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [C.VirarVault, out] }), `Approve ${usd(u6(out))} USDC for vault v2`));
  steps.push(step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "deposit", args: [BigInt(id), out, address] }), `Deposit ${usd(u6(out))} USDC into ${name} in vault v2`));
  return {
    chainId: 8453, action: "migrate", address, index: { id, name }, mode: "instant",
    summary: `Move ${name} to the new vault: redeem ${fmt(e18(shares), 4)} v1 shares (about ${usd(gross)}, ${usd(gross - u6(out))} v1 exit fee) and deposit ${usd(u6(out))} USDC into ${name} in vault v2.`,
    details: { shares: e18(shares), grossUsdc: gross, estUsdc: u6(out) },
    notice: NOTICE, warnings: [], steps,
  };
}

/** Step 2 of an off-hours move: claim the settled v1 USDC and put all of it into `index` in v2 (instant deposit when
 * v2 is open, otherwise a free queued deposit), as one list of calls the app sends as one batch where it can. */
async function planMigrateClaim(address: Address, indexQ?: string | null): Promise<TxPlan> {
  if (VAULT_VERSION !== 2) throw new TxError("UNAVAILABLE", "Migration opens when vault v2 goes live.", 503);
  const id = indexId(indexQ, "index");
  const bid = BigInt(id);
  const name = indexName(id);
  const pc = client();
  const v1 = deploymentV1.contracts.VirarVault as Address;
  const amount = await pc.readContract({ address: v1, abi: vaultAbi, functionName: "claimable", args: [address] });
  if (amount === 0n) throw new TxError("NOTHING_TO_CLAIM", "Nothing to claim in vault v1 yet: a queued v1 redemption settles at the next price round.");
  const [instant, navRaw, capRaw, globalRaw, totalRaw, allowance] = await Promise.all([
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "instantStatus", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "nav", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "tvlCap", args: [bid] }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "globalCap" }),
    pc.readContract({ address: C.VirarVault, abi: vaultAbi, functionName: "totalNav" }),
    pc.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [address, C.VirarVault] }),
  ]);
  const amt = u6(amount);
  const capLeft = Math.max(0, Math.min(e18(capRaw) - e18(navRaw), e18(globalRaw) - e18(totalRaw)));
  if (amt > capLeft) throw new TxError("CAP_REACHED", `Cap reached: ${name} in v2 can take ${usd(capLeft)} more.`);
  const [open, offBpsRaw] = instant;
  const feeBps = open ? Number(offBpsRaw) : 0;
  const steps: TxStep[] = [step(v1, encodeFunctionData({ abi: vaultAbi, functionName: "claim", args: [] }), `Claim ${usd(amt)} USDC from vault v1`)];
  if (allowance < amount) steps.push(step(USDC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [C.VirarVault, amount] }), `Approve ${usd(amt)} USDC for vault v2`));
  steps.push(open
    ? step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "deposit", args: [bid, amount, address] }), `Deposit ${usd(amt)} USDC into ${name} in vault v2`)
    : step(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "requestDeposit", args: [bid, amount, address] }), `Queue a free deposit of ${usd(amt)} USDC into ${name} in vault v2`));
  return {
    chainId: 8453, action: "migrateClaim", address, index: { id, name }, mode: open ? "instant" : "queued",
    summary: `Step 2 of 2: claim ${usd(amt)} USDC from vault v1 and ${open ? "deposit it" : "queue a free deposit"} into ${name} in vault v2.` +
      (open ? (feeBps ? ` Off-hours fee ${feeBps} bps.` : "") : ` It settles at the next price round (after ${nextOpenLagos()} Lagos).`),
    details: { amountUsdc: amt, feeBps, capLeftAfter: capLeft - amt },
    notice: NOTICE, warnings: [], steps,
  };
}
