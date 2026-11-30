// Prints each strategy's NAV and non-zero holdings from a deployment file.
//   npx tsx deploy/books.ts <deployment.json>
import "../src/env.js";
import { readFileSync } from "node:fs";
import { createPublicClient, erc20Abi, formatUnits, http, parseAbi, type Address } from "viem";
import { base } from "viem/chains";

const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const pub = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || process.env.BASE_RPC_URL) });
const abi = parseAbi([
  "function nav(uint256) view returns (uint256)",
  "function assetsOf(uint256) view returns (address[])",
  "function holdings(uint256, address) view returns (uint256)",
  "function usdcBook(uint256) view returns (int256)",
]);
const V = d.contracts.VirarVault as Address;

async function main() {
  for (const s of d.strategies) {
    const id = BigInt(s.id);
    const nav = await pub.readContract({ address: V, abi, functionName: "nav", args: [id] });
    if (nav === 0n) continue;
    const parts: string[] = [`USDC ${formatUnits(await pub.readContract({ address: V, abi, functionName: "usdcBook", args: [id] }), 6)}`];
    for (const t of await pub.readContract({ address: V, abi, functionName: "assetsOf", args: [id] })) {
      const h = await pub.readContract({ address: V, abi, functionName: "holdings", args: [id, t] });
      if (h === 0n) continue;
      const [sym, dec] = await Promise.all([
        pub.readContract({ address: t, abi: erc20Abi, functionName: "symbol" }),
        pub.readContract({ address: t, abi: erc20Abi, functionName: "decimals" }),
      ]);
      parts.push(`${sym} ${formatUnits(h, dec)}`);
    }
    console.log(`${s.key}: NAV $${Number(formatUnits(nav, 18)).toFixed(2)} | ${parts.join(", ")}`);
  }
}
main();
