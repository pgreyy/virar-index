// Switch step of the rebalance job. For every queued VirarSwitcher switch whose redemption has settled or is next in
// its index's queue, calls process(): it settles the redemption if needed and queues the free deposit into the target
// index for the user (or sends the USDC to the user if the target is paused, closed or full). Each call is simulated
// first; one that cannot settle yet (feeds not in session, idle USDC short) is left for the next run.
//   npx tsx keeper/switches.ts [--dry-run]
import { encodeFunctionData, formatUnits } from "viem";
import { switcherAbi } from "../src/virarAbi.js";
import { C, flag, keeperWallet, pub, send } from "./common.js";

export async function processSwitches(dryRun: boolean) {
  const sw = C.VirarSwitcher;
  if (!sw) return;
  const n = await pub.readContract({ address: sw, abi: switcherAbi, functionName: "switchCount" });
  let done = 0;
  for (let i = 0n; i < n; i++) {
    if (!(await pub.readContract({ address: sw, abi: switcherAbi, functionName: "ready", args: [i] }))) continue;
    const s = await pub.readContract({ address: sw, abi: switcherAbi, functionName: "getSwitch", args: [i] });
    const label = `switch ${i} (${s.fromId} -> ${s.toId}, ${formatUnits(s.shares, 18)} shares)`;
    try {
      const sim = await pub.simulateContract({ address: sw, abi: switcherAbi, functionName: "process", args: [i], account: dryRun ? s.user : keeperWallet().account });
      if (dryRun) { console.log(`${label}: would process, ${formatUnits(sim.result, 6)} USDC`); continue; }
      const hash = await send(sw, encodeFunctionData({ abi: switcherAbi, functionName: "process", args: [i] }));
      console.log(`${label}: processed, ${formatUnits(sim.result, 6)} USDC: ${hash}`);
      done++;
    } catch (e: any) {
      const named = e.walk?.((x: any) => x?.data?.errorName)?.data;
      console.log(`${label}: not yet (${named?.errorName ?? e.shortMessage ?? e.message})`);
    }
  }
  if (n > 0n) console.log(`switches: ${done} processed of ${n} total`);
}

if (process.argv[1]?.endsWith("switches.ts")) processSwitches(flag("--dry-run")).catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
