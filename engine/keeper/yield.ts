// Yield step of the rebalance job. At the start of every run, enough USDC is unparked to keep idle the value of all
// queued redemptions (every index) plus the adapter's liquid buffer (liquidBps). Idle USDC above that reserve is parked
// in Aave V3 through VirarYieldAdapter; before a rebalance that needs more idle USDC, the shortfall is unparked.
// Interest is shared among the indexes by VirarVault.harvest, called once a day (the 19:00 UTC run) per parked token.
//   npx tsx keeper/yield.ts [--dry-run] [--harvest]   (reserve, park and harvest only, then print the parked amount per index)
import { encodeFunctionData, erc20Abi, formatUnits, type Address } from "viem";
import { TOKENS } from "../src/addresses.js";
import { adapterAbi, vaultAbi } from "../src/virarAbi.js";
import { C, deployment, flag, pub, send } from "./common.js";

const USDC = TOKENS.USDC as Address;
const MIN_PARK = 10_000_000n; // $10: smaller amounts are not worth a transaction
const HARVEST_HOUR_UTC = 19;
const REDEEM_MARGIN_BPS = 200n; // queued redemptions settle at the NAV of the settle call; 2% covers moves until then

const usd = (x: bigint) => `$${Number(formatUnits(x, 6)).toFixed(2)}`;
const read = (address: Address, abi: any, functionName: string, args: any[] = []) =>
  pub.readContract({ address, abi, functionName, args } as any) as Promise<any>;

/** USDC value of the unsettled redemption requests of each index, at the current NAV plus REDEEM_MARGIN_BPS. */
export async function pendingRedemptions(): Promise<{ key: string; shares: bigint; usdc: bigint }[]> {
  const out: { key: string; shares: bigint; usdc: bigint }[] = [];
  for (const s of deployment.strategies) {
    const id = BigInt(s.id);
    const [head, len]: bigint[] = await Promise.all([read(C.VirarVault, vaultAbi, "queueHead", [id]), read(C.VirarVault, vaultAbi, "queueLength", [id])]);
    let shares = 0n;
    for (let i = head; i < len; i++) {
      const r = await read(C.VirarVault, vaultAbi, "request", [id, i]);
      if (Number(r.kind) === 1) shares += BigInt(r.amount);
    }
    let usdc = 0n;
    if (shares > 0n) {
      const [nav, token]: [bigint, Address] = await Promise.all([read(C.VirarVault, vaultAbi, "nav", [id]), read(C.VirarVault, vaultAbi, "share", [id])]);
      const supply: bigint = await read(token, erc20Abi, "totalSupply");
      usdc = supply > 0n ? ((nav * shares) / supply / 10n ** 12n) * (10_000n + REDEEM_MARGIN_BPS) / 10_000n + 1n : 0n;
    }
    out.push({ key: s.key, shares, usdc });
  }
  return out;
}

/** Idle USDC to keep: all queued redemptions plus liquidBps of the vault's USDC (idle + parked), rounded up. */
async function reserveTarget() {
  const [pending, idle, parked, bps] = await Promise.all([
    pendingRedemptions(),
    read(C.VirarVault, vaultAbi, "availableUsdc") as Promise<bigint>,
    read(C.VirarYieldAdapter, adapterAbi, "parked", [USDC]) as Promise<bigint>,
    read(C.VirarYieldAdapter, adapterAbi, "liquidBps").then(BigInt),
  ]);
  const redeem = pending.reduce((a, p) => a + p.usdc, 0n);
  const buffer = ((idle + parked) * bps + 9_999n) / 10_000n;
  return { pending, redeem, buffer, idle, parked };
}

/** Start of every run: unpark so that idle USDC covers every queued redemption plus the liquid buffer. */
export async function reserveForRedemptions(dryRun: boolean) {
  const t = await reserveTarget();
  for (const p of t.pending) if (p.shares > 0n) console.log(`queued redemptions ${p.key}: ${formatUnits(p.shares, 18)} shares, about ${usd(p.usdc)}`);
  console.log(`reserve: idle ${usd(t.idle)}, parked ${usd(t.parked)}, queued redemptions ${usd(t.redeem)}, buffer ${usd(t.buffer)}`);
  await ensureIdleUsdc(t.redeem + t.buffer, dryRun);
}

/** Unparks USDC so that the vault has at least `need` idle USDC (capped at what is parked). */
export async function ensureIdleUsdc(need: bigint, dryRun: boolean) {
  const idle: bigint = await read(C.VirarVault, vaultAbi, "availableUsdc");
  if (idle >= need) return;
  const parked: bigint = await read(C.VirarYieldAdapter, adapterAbi, "parked", [USDC]);
  const amount = need - idle > parked ? parked : need - idle;
  if (amount === 0n) return;
  console.log(`unpark ${usd(amount)} USDC (idle ${usd(idle)}, needed ${usd(need)})`);
  if (dryRun) return;
  const hash = await send(C.VirarYieldAdapter, encodeFunctionData({ abi: adapterAbi, functionName: "unpark", args: [USDC, amount] }));
  console.log(`unparked: ${hash}`);
}

/** Parks idle USDC above the reserve (queued redemptions plus the liquid buffer, which the contract also checks). */
export async function parkIdleUsdc(dryRun: boolean) {
  const { idle, parked, redeem, buffer } = await reserveTarget();
  const minIdle = redeem + buffer;
  const amount = idle > minIdle ? idle - minIdle : 0n;
  if (amount < MIN_PARK) { console.log(`park: nothing to do (idle ${usd(idle)}, parked ${usd(parked)}, kept idle ${usd(minIdle)})`); return; }
  console.log(`park ${usd(amount)} USDC (idle ${usd(idle)}, parked ${usd(parked)}, kept idle ${usd(minIdle)})`);
  if (dryRun) return;
  const hash = await send(C.VirarYieldAdapter, encodeFunctionData({ abi: adapterAbi, functionName: "park", args: [USDC, amount] }));
  console.log(`parked: ${hash}`);
}

/** Once a day without onchain state or log queries: the job runs every 30 minutes, and only the run that starts between
 * 19:00 and 19:29 UTC (US hours in winter and summer time) harvests. A skipped run only delays interest; the next harvest
 * books all of it. `--harvest` forces one. */
function harvestSlot(now = new Date()): boolean {
  return flag("--harvest") || (now.getUTCHours() === HARVEST_HOUR_UTC && now.getUTCMinutes() < 30);
}

/** Calls VirarVault.harvest for each parked token once a day (anyone may call it; it only re-books interest). */
export async function harvestDaily(dryRun: boolean) {
  if (!harvestSlot()) { console.log(`harvest: only in the ${HARVEST_HOUR_UTC}:00 UTC run; skipped`); return; }
  for (const [sym, token] of Object.entries(TOKENS) as [string, Address][]) {
    const parked: bigint = await read(C.VirarYieldAdapter, adapterAbi, "parked", [token]);
    if (parked === 0n) continue;
    console.log(`harvest ${sym} (parked ${formatUnits(parked, sym === "USDC" ? 6 : sym === "cbBTC" ? 8 : 18)})`);
    if (dryRun) continue;
    const hash = await send(C.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "harvest", args: [token] }));
    console.log(`harvested ${sym}: ${hash}`);
  }
}

/** Parked USDC per index, split by positive USDC books (the same split harvest uses for interest). */
export async function parkedPerIndex() {
  const parked: bigint = await read(C.VirarYieldAdapter, adapterAbi, "parked", [USDC]);
  const books = await Promise.all(deployment.strategies.map((s: any) => read(C.VirarVault, vaultAbi, "usdcBook", [BigInt(s.id)]) as Promise<bigint>));
  const pos = books.reduce((a, b) => a + (b > 0n ? b : 0n), 0n);
  console.log(`parked USDC in Aave: ${usd(parked)}`);
  deployment.strategies.forEach((s: any, i: number) => {
    const share = pos > 0n && books[i] > 0n ? (parked * books[i]) / pos : 0n;
    console.log(`  ${s.key}: ${usd(share)} parked, USDC book ${usd(books[i])}`);
  });
}

export async function yieldStep(dryRun: boolean) {
  await parkIdleUsdc(dryRun);
  await harvestDaily(dryRun);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  reserveForRedemptions(flag("--dry-run"))
    .then(() => yieldStep(flag("--dry-run")))
    .then(parkedPerIndex)
    .catch((e) => {
      const named = e.walk?.((x: any) => x?.data?.errorName)?.data;
      console.error(named ? `reverted: ${named.errorName}(${(named.args ?? []).join(", ")})` : (e.shortMessage ?? e.message));
      process.exit(1);
    });
}
