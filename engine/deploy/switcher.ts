// Deploys VirarSwitcher next to the existing vault, starts the two-step ownership handoff to ADMIN_ADDRESS and adds the
// address and transactions to the deployment file. Every transaction carries the ERC-8021 Builder Code suffix.
//   npx tsx deploy/switcher.ts ../deployments/base.json
//   RPC_URL=http://127.0.0.1:8546 npx tsx deploy/switcher.ts <copy of base.json>   (fork dry run)
import "../src/env.js";
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, encodeDeployData, encodeFunctionData, getAddress, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { feeOverride } from "../src/fees.js";
import { builderSuffix, withSuffix } from "../src/builderCode.js";
import { artifact } from "./deploy.js";

const file = process.argv[2];
if (!file) throw new Error("deployment file required");
const env = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} missing in .env`); return v; };

async function main() {
  const d = JSON.parse(readFileSync(file, "utf8"));
  if (d.contracts.VirarSwitcher) throw new Error(`VirarSwitcher already in ${file}: ${d.contracts.VirarSwitcher}`);
  const rpc = process.env.RPC_URL || env("BASE_RPC_URL");
  const account = privateKeyToAccount(env("DEPLOYER_PRIVATE_KEY") as Hex);
  const admin = getAddress(env("ADMIN_ADDRESS"));
  if (admin !== getAddress(d.admin)) throw new Error("ADMIN_ADDRESS does not match the deployment's admin");
  const pub = createPublicClient({ chain: base, transport: http(rpc) });
  const wallet = createWalletClient({ chain: base, transport: http(rpc), account });
  if ((await pub.getChainId()) !== 8453) throw new Error("not Base (8453)");
  const suffix = builderSuffix();
  const a = artifact("VirarSwitcher");

  const txs: { step: string; hash: Hex; gasUsed: string; costWei: string }[] = [];
  const record = async (step: string, hash: Hex) => {
    const r: any = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`${step} failed: ${hash}`);
    const cost = r.gasUsed * r.effectiveGasPrice + (r.l1Fee ?? 0n);
    txs.push({ step, hash, gasUsed: r.gasUsed.toString(), costWei: cost.toString() });
    console.log(`${step.padEnd(36)} ${hash}`);
    return r;
  };

  const data = encodeDeployData({ abi: a.abi, bytecode: a.bytecode, args: [account.address, d.contracts.VirarVault] });
  const r = await record("deploy VirarSwitcher", await wallet.sendTransaction({ data: withSuffix(data, suffix), ...(await feeOverride(pub)) } as any));
  const switcher = getAddress(r.contractAddress);
  const receiverImpl = getAddress(await pub.readContract({ address: switcher, abi: a.abi, functionName: "receiverImpl" }) as string);
  const xfer = encodeFunctionData({ abi: a.abi, functionName: "transferOwnership", args: [admin] });
  await record("VirarSwitcher.transferOwnership", await wallet.sendTransaction({ to: switcher, data: withSuffix(xfer, suffix), ...(await feeOverride(pub)) } as any));

  d.contracts.VirarSwitcher = switcher;
  d.switcher = { receiverImpl, deployedAt: new Date().toISOString(), startBlock: r.blockNumber.toString() };
  d.txs.push(...txs);
  d.totalCostWei = (BigInt(d.totalCostWei) + txs.reduce((s, t) => s + BigInt(t.costWei), 0n)).toString();
  writeFileSync(file, JSON.stringify(d, null, 2));
  console.log(`VirarSwitcher ${switcher} (receiver implementation ${receiverImpl}); admin is pending owner. Written ${file}`);
}
main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
