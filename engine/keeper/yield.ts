// Yield step of the rebalance job. Idle USDC above the adapter's liquid buffer (liquidBps, 10%) is parked in Aave V3
// through VirarYieldAdapter; before a rebalance that needs more idle USDC than the vault has, the shortfall is unparked.
// Interest is shared among the indexes by VirarVault.harvest, called once a day (the 19:00 UTC run) per parked token.
//   npx tsx keeper/yield.ts [--dry-run] [--harvest]   (park and harvest only, then print the parked amount per index)
import { encodeFunctionData, formatUnits, type Address } from "viem";
import { TOKENS } from "../src/addresses.js";
import { adapterAbi, vaultAbi } from "../src/virarAbi.js";
import { C, deployment, flag, pub, send } from "./common.js";

const USDC = TOKENS.USDC as Address;
const MIN_PARK = 10_000_000n; // $10: smaller amounts are not worth a transaction
const HARVEST_HOUR_UTC = 19;

const usd = (x: bigint) => `$${Number(formatUnits(x, 6)).toFixed(2)}`;
const read = (address: Address, abi: any, functionName: string, args: any[] = []) =>
  pub.readContract({ address, abi, functionName, args } as any) as Promise<any>;

/** Unparks USDC so that the vault has at least `need` idle USDC for the next rebalance. */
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

/** Parks idle USDC above the liquid buffer: after parking, idle >= liquidBps of (idle + parked). */
export async function parkIdleUsdc(dryRun: boolean) {
  const [idle, parked, bps] = await Promise.all([
    read(C.VirarVault, vaultAbi, "availableUsdc") as Promise<bigint>,
    read(C.VirarYieldAdapter, adapterAbi, "parked", [USDC]) as Promise<bigint>,
    read(C.VirarYieldAdapter, adapterAbi, "liquidBps").then(BigInt),
  ]);
  const minIdle = ((idle + parked) * bps + 9_999n) / 10_000n; // rounded up, so the contract check always passes
  const amount = idle > minIdle ? idle - minIdle : 0n;
  if (amount < MIN_PARK) { console.log(`park: nothing to do (idle ${usd(idle)}, parked ${usd(parked)}, buffer ${usd(minIdle)})`); return; }
  console.log(`park ${usd(amount)} USDC (idle ${usd(idle)}, parked ${usd(parked)}, buffer ${usd(minIdle)})`);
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
  yieldStep(flag("--dry-run"))
    .then(parkedPerIndex)
    .catch((e) => {
      const named = e.walk?.((x: any) => x?.data?.errorName)?.data;
      console.error(named ? `reverted: ${named.errorName}(${(named.args ?? []).join(", ")})` : (e.shortMessage ?? e.message));
      process.exit(1);
    });
}
