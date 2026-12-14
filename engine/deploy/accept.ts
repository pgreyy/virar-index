// Prints the acceptOwnership() calls ADMIN_ADDRESS has to make (only contracts where it is the pending owner) (to= and data=), for a wallet or Safe.
// In a fork dry run, --impersonate sends them through anvil without any key.
//   npx tsx deploy/accept.ts ../deployments/base.json [--impersonate]
import "../src/env.js";
import { readFileSync } from "node:fs";
import { createPublicClient, encodeFunctionData, http, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { builderSuffix, withSuffix } from "../src/builderCode.js";
import { artifact } from "./deploy.js";

const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const impersonate = process.argv.includes("--impersonate");
const rpc = process.env.RPC_URL || process.env.BASE_RPC_URL!;
const pub = createPublicClient({ chain: base, transport: http(rpc) });

async function main() {
  if (impersonate) await pub.request({ method: "anvil_impersonateAccount" as any, params: [d.admin] as any });
  for (const [key, addr] of Object.entries<Address>(d.contracts)) {
    const name = key === "VirarVault" && d.vaultVersion === 2 ? "VirarVaultV2" : key;
    if (!addr || name === "VirarShareFactory") continue;
    const pending = await pub.readContract({ address: addr, abi: artifact(name).abi, functionName: "pendingOwner", args: [] } as any).catch(() => null);
    if (!pending || String(pending).toLowerCase() !== String(d.admin).toLowerCase()) continue;
    const data = withSuffix(encodeFunctionData({ abi: artifact(name).abi, functionName: "acceptOwnership", args: [] } as any), builderSuffix());
    if (!impersonate) {
      console.log(`${name}: https://base.blockscout.com/address/${addr}?tab=write_contract -> connect the ADMIN wallet, open "acceptOwnership", click Write`);
      console.log(`    (Basescan, once verified there: https://basescan.org/address/${addr}#writeContract)`);
      console.log(`    (or send to=${addr} data=${data} to include the Builder Code)`);
      continue;
    }
    const hash = (await pub.request({ method: "eth_sendTransaction" as any, params: [{ from: d.admin, to: addr, data }] as any })) as Hex;
    const r = await pub.waitForTransactionReceipt({ hash });
    console.log(`${name}.acceptOwnership ${r.status} ${hash}`);
  }
}
main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
