// Prices a deployment's recorded gas at current Base mainnet fees, including the L1 data fee per transaction
// (GasPriceOracle), because a local fork reproduces neither the L1 fee nor Base's priority fee.
//   RPC_URL=<fork> npx tsx deploy/estimate.ts <deployment.json>
import "../src/env.js";
import { readFileSync } from "node:fs";
import { createPublicClient, formatUnits, http, parseAbi, type Hex } from "viem";
import { base } from "viem/chains";

const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const fork = createPublicClient({ chain: base, transport: http(process.env.RPC_URL!) });
const main_ = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL!) });
const oracle = parseAbi(["function getL1Fee(bytes) view returns (uint256)"]);

async function main() {
  const gasPrice = await main_.getGasPrice();
  let gas = 0n, l1 = 0n;
  for (const t of d.txs) {
    gas += BigInt(t.gasUsed);
    const tx = await fork.getTransaction({ hash: t.hash as Hex });
    l1 += await main_.readContract({ address: "0x420000000000000000000000000000000000000F", abi: oracle, functionName: "getL1Fee", args: [tx.input] });
  }
  const l2 = gas * gasPrice;
  console.log(`${d.txs.length} txs, ${gas} gas at ${formatUnits(gasPrice, 9)} gwei = ${formatUnits(l2, 18)} ETH L2 + ${formatUnits(l1, 18)} ETH L1 data = ${formatUnits(l2 + l1, 18)} ETH total`);
}
main();
