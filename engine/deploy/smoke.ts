// Smoke test and sweep, both from the deployer, both with the Builder Code suffix.
//   npx tsx deploy/smoke.ts <deployment.json> deposit <strategyKey> <usdc>   deposit with receiver = ADMIN_ADDRESS
//   npx tsx deploy/smoke.ts <deployment.json> sweep                          send all USDC, then all ETH, to ADMIN_ADDRESS
import "../src/env.js";
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, formatUnits, getAddress, http, parseUnits, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { publicActionsL2 } from "viem/op-stack";
import { feeOverride } from "../src/fees.js";
import { builderSuffix, withSuffix } from "../src/builderCode.js";
import { TOKENS } from "../src/addresses.js";
import { vaultAbi } from "../src/virarAbi.js";

const [file, action, a1, a2] = process.argv.slice(2);
const d = JSON.parse(readFileSync(file, "utf8"));
const rpc = process.env.RPC_URL || process.env.BASE_RPC_URL!;
const account = privateKeyToAccount(process.env.DEPLOYER_PRIVATE_KEY as Hex);
const admin = getAddress(process.env.ADMIN_ADDRESS!);
const pub = createPublicClient({ chain: base, transport: http(rpc) }).extend(publicActionsL2());
const wallet = createWalletClient({ chain: base, transport: http(rpc), account });
const USDC = TOKENS.USDC as Address;

async function tx(label: string, to: Address, data: Hex, value = 0n) {
  const hash = await wallet.sendTransaction({ to, data: withSuffix(data, builderSuffix()), value, ...(await feeOverride(pub)) } as any);
  const r = await pub.waitForTransactionReceipt({ hash });
  console.log(`${label.padEnd(28)} ${r.status} ${hash}`);
  if (r.status !== "success") process.exit(1);
  return hash;
}

async function main() {
  if (action === "deposit") {
    const s = d.strategies.find((x: any) => x.key === a1);
    const amount = parseUnits(a2, 6);
    const share = s.share as Address;
    const before = await pub.readContract({ address: share, abi: erc20Abi, functionName: "balanceOf", args: [admin] });
    await tx("approve USDC", USDC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [d.contracts.VirarVault, amount] }));
    await tx(`deposit ${a2} USDC into ${s.key}`, d.contracts.VirarVault, encodeFunctionData({ abi: vaultAbi, functionName: "deposit", args: [BigInt(s.id), amount, admin] }));
    const after = await pub.readContract({ address: share, abi: erc20Abi, functionName: "balanceOf", args: [admin] });
    console.log(`ADMIN ${s.key} shares: ${formatUnits(before, 18)} -> ${formatUnits(after, 18)}`);
    if (after <= before) process.exit(1);
  } else if (action === "sweep") {
    const usdc = await pub.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [account.address] });
    if (usdc > 0n) await tx(`sweep ${formatUnits(usdc, 6)} USDC`, USDC, encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [admin, usdc] }));
    // ETH: leave exactly the fee of this transfer (L2 execution + L1 data), with a 2x margin on the fee estimate
    const bal = await pub.getBalance({ address: account.address });
    const fee = await pub.estimateTotalFee({ account, to: admin, value: 1n, data: builderSuffix(), chain: base } as any);
    const value = bal - fee * 2n;
    if (value <= 0n) { console.log(`ETH balance ${formatUnits(bal, 18)} does not cover the transfer fee; left in place`); return; }
    await tx(`sweep ${formatUnits(value, 18)} ETH`, admin, "0x", value);
    console.log(`deployer ETH left: ${formatUnits(await pub.getBalance({ address: account.address }), 18)}`);
  } else throw new Error("action: deposit | sweep");
}
main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
