// Readiness of queued requests and queued switches, decided by an eth_call simulation, with the real reason when the
// call would revert. Used by the Portfolio page (server) and the pending-switches list (client).
import { BaseError, ContractFunctionRevertedError, erc20Abi, formatUnits, type Address } from "viem";
import { isUsMarketOpen } from "../../../engine/src/session.js";
import { C, oracleAbi, switcherAbi, vaultAbi } from "./contracts";

/** Any viem public client (wagmi's Base client and the server client have different chain types). */
type PublicClient = { readContract: (a: any) => Promise<any>; simulateContract: (a: any) => Promise<any> };

export type QueueStatus = { ready: boolean; reason: string | null; offHours: boolean };

const usd = (raw: bigint) => `$${Number(formatUnits(raw, 6)).toFixed(2)}`;

/** Next 09:30 New York weekday open after `now`, as a Lagos time label ("15:30", or "Mon 15:30" on another day). */
export function nextOpenLagos(now = new Date()): string {
  const t = new Date(Math.ceil(now.getTime() / 900_000) * 900_000);
  for (let i = 0; i < 4 * 24 * 8 && !isUsMarketOpen(t); i++) t.setTime(t.getTime() + 900_000);
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", ...o }).format(d);
  const hm = fmt(t, { hour: "2-digit", minute: "2-digit", hour12: false });
  return fmt(t, { weekday: "short" }) === fmt(now, { weekday: "short" }) ? hm : `${fmt(t, { weekday: "short" })} ${hm}`;
}

export const offHoursText = (now = new Date()) => `Finishes when the US market opens (${nextOpenLagos(now)} Lagos)`;

function errorName(e: unknown): string | null {
  if (!(e instanceof BaseError)) return null;
  const rev = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  return rev?.data?.errorName ?? null;
}

/** Why queued request `index` of index `id` cannot settle now (null when nothing specific is found). */
async function whyNotSettled(pc: PublicClient, id: bigint, index: bigint, vault: Address): Promise<string | null> {
  const [r, paused] = await Promise.all([
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "request", args: [id, index] }),
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "paused" }).catch(() => false),
  ]);
  if (paused) return "The vault is paused";
  const live = await pc.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "feedsLive", args: [id] });
  if (!live) return "The index's price feeds are not in session";
  const fresh = await pc.readContract({ address: C.VirarSignalOracle, abi: oracleAbi, functionName: "feedsUpdatedAfter", args: [id, r.time] });
  if (!fresh) return "Waiting for the first price round after the request";
  if (Number(r.kind) !== 1) return null;
  const [nav, token, book, avail] = await Promise.all([
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "nav", args: [id] }),
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "share", args: [id] }),
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "usdcBook", args: [id] }),
    pc.readContract({ address: vault, abi: vaultAbi, functionName: "availableUsdc" }),
  ]);
  const supply = await pc.readContract({ address: token as Address, abi: erc20Abi, functionName: "totalSupply" });
  const pay = supply > 0n ? (nav * BigInt(r.amount)) / supply / 10n ** 12n : 0n;
  if (book < BigInt(pay)) {
    return `The index is raising cash: its USDC book holds ${usd(book > 0n ? book : 0n)} of the ${usd(pay)} payout. The keeper sells assets for it on its next run (every 30 minutes in US hours)`;
  }
  if (avail < pay) return `The vault's idle USDC (${usd(avail)}) is below the ${usd(pay)} payout. The keeper takes it out of Aave on its next run`;
  return null;
}

/** A queued request can settle now when `settle` (simulated) reaches it. */
export async function requestStatus(pc: PublicClient, id: bigint, index: bigint, head: bigint, from: Address, now = new Date(), vault: Address = C.VirarVault): Promise<QueueStatus> {
  const need = index - head + 1n;
  const offHours = !isUsMarketOpen(now);
  try {
    const sim = await pc.simulateContract({ address: vault, abi: vaultAbi, functionName: "settle", args: [id, need], account: from });
    if (sim.result >= need) return { ready: true, reason: null, offHours };
  } catch (e) {
    const n = errorName(e);
    if (n === "NotInSession") return { ready: false, reason: offHours ? offHoursText(now) : "The index's price feeds are not in session", offHours };
    if (n === "EnforcedPause") return { ready: false, reason: "The vault is paused", offHours };
  }
  const why = await whyNotSettled(pc, id, index, vault).catch(() => null);
  return { ready: false, reason: offHours ? offHoursText(now) : (why ?? "It cannot settle yet; the keeper retries on its next run"), offHours };
}

/** A queued switch is ready when `process` (simulated as `from`) succeeds. `at` picks the vault version's switcher
 * and vault (default: the active deployment). */
export async function switchStatus(pc: PublicClient, switchId: bigint, from: Address, now = new Date(),
  at: { switcher?: Address; vault: Address } = { switcher: (C as Record<string, Address | undefined>).VirarSwitcher, vault: C.VirarVault }): Promise<QueueStatus> {
  const sw = at.switcher;
  const offHours = !isUsMarketOpen(now);
  if (!sw) return { ready: false, reason: null, offHours };
  try {
    await pc.simulateContract({ address: sw, abi: [...switcherAbi, ...vaultAbi], functionName: "process", args: [switchId], account: from });
    return { ready: true, reason: null, offHours };
  } catch (e) {
    const n = errorName(e);
    if (n === "NotPending") return { ready: false, reason: "This switch is already finished", offHours };
    if (offHours) return { ready: false, reason: offHoursText(now), offHours };
    if (n === "NotInSession") return { ready: false, reason: "The index's price feeds are not in session", offHours };
    if (n === "EnforcedPause") return { ready: false, reason: "The vault is paused", offHours };
    const s = await pc.readContract({ address: sw, abi: switcherAbi, functionName: "getSwitch", args: [switchId] });
    const why = await whyNotSettled(pc, BigInt(s.fromId), BigInt(s.queueIndex), at.vault).catch(() => null);
    return { ready: false, reason: why ?? (n ? `It would fail (${n}); the keeper retries on its next run` : "It cannot finish yet; the keeper retries on its next run"), offHours };
  }
}
