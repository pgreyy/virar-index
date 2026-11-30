// Reads a deployment file and checks roles and settings onchain. Exit code 1 if any check fails.
//   npx tsx deploy/check.ts ../deployments/base.json [--expect-accepted]
import "../src/env.js";
import { readFileSync } from "node:fs";
import { createPublicClient, formatUnits, getAddress, http, type Address } from "viem";
import { base } from "viem/chains";
import { artifact } from "./deploy.js";

const file = process.argv[2];
const expectAccepted = process.argv.includes("--expect-accepted");
const d = JSON.parse(readFileSync(file, "utf8"));
const pub = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || process.env.BASE_RPC_URL) });
const read = (to: Address, name: string, fn: string, args: unknown[] = []) =>
  pub.readContract({ address: to, abi: artifact(name).abi, functionName: fn, args } as any) as Promise<any>;

let failed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${msg}`); if (!ok) failed++; };
const eq = (a: string, b: string) => getAddress(a) === getAddress(b);

async function main() {
  const C = d.contracts;
  for (const [name, addr] of Object.entries<Address>(C)) {
    const owner = await read(addr, name, "owner");
    const pending = await read(addr, name, "pendingOwner");
    if (expectAccepted) check(eq(owner, d.admin), `${name} owner is ADMIN`);
    else check(eq(owner, d.admin) || eq(pending, d.admin), `${name} owner or pendingOwner is ADMIN (owner ${owner})`);
    check(!eq(owner, d.deployer) || !expectAccepted, `${name} deployer is not owner`);
  }
  check(eq(await read(C.VirarSignalOracle, "VirarSignalOracle", "keeper"), d.keeper), "oracle keeper is KEEPER");
  check(eq(await read(C.VirarYieldAdapter, "VirarYieldAdapter", "operator"), d.keeper), "yield adapter operator is KEEPER");
  const curator = await read(C.VirarStrategyRegistry, "VirarStrategyRegistry", "curator");
  check(!eq(curator, d.deployer), `registry curator is not the deployer (${curator})`);
  check(eq(await read(C.VirarFeeModule, "VirarFeeModule", "treasury"), d.admin), "fee treasury is ADMIN");
  check(eq(await read(C.VirarVault, "VirarVault", "rebalancer"), C.VirarRebalancer), "vault rebalancer is the Rebalancer");
  check(eq(await read(C.VirarVault, "VirarVault", "yieldAdapter"), C.VirarYieldAdapter), "vault yield adapter is the YieldAdapter");
  const W = ["UsSession", "Feeds24x5"];
  console.log(`instant window ${W[Number(await read(C.VirarVault, "VirarVault", "instantWindow"))]}, off-hours fee ${await read(C.VirarVault, "VirarVault", "offHoursFeeBps")} bps, trading window ${W[Number(await read(C.VirarRebalancer, "VirarRebalancer", "tradingWindow"))]}`);
  console.log(`global cap $${formatUnits(await read(C.VirarVault, "VirarVault", "globalCap"), 18)}, exit fee ${await read(C.VirarVault, "VirarVault", "exitFeeBps")} bps`);
  for (const s of d.strategies) {
    const cap = formatUnits(await read(C.VirarVault, "VirarVault", "tvlCap", [BigInt(s.id)]), 18);
    const share = await read(C.VirarVault, "VirarVault", "share", [BigInt(s.id)]);
    check(eq(share, s.share), `strategy ${s.id} ${s.key}: share ${share}, cap $${cap}`);
  }
  console.log(failed ? `${failed} check(s) failed` : "all checks passed");
  process.exit(failed ? 1 : 0);
}
main();
