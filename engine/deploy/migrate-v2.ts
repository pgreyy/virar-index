// Migration plan, vault v1 -> vault v2. Read only: it never signs or sends anything.
// v1 has no operators, so nobody but the holder can move a v1 position: every move is holder-signed (the app's
// "Move to v2" button on Portfolio, or /api/tx?action=migrate for agents). This script lists who still holds what in
// v1 (share balances, pending queue requests, claimable USDC) and writes the plan with each holder's migrate links.
//   npx tsx deploy/migrate-v2.ts [--out ../_private/migration-plan.json] [--chunk 50000]
import "../src/env.js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, erc20Abi, formatUnits, getAddress, http, parseAbiItem, type Address } from "viem";
import { base } from "viem/chains";
import { vaultAbi } from "../src/virarAbi.js";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "../..");
const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const APP = "https://virar.greyy.cc";
const transfer = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
const claimAbi = [{ type: "function", name: "claimable", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] }] as const;

async function main() {
  const v1 = JSON.parse(readFileSync(resolve(ROOT, "deployments/base.json"), "utf8"));
  const v2 = JSON.parse(readFileSync(resolve(ROOT, "deployments/base-v2.json"), "utf8"));
  const pub = createPublicClient({ chain: base, transport: http(process.env.RPC_URL || process.env.BASE_RPC_URL || "https://mainnet.base.org", { retryCount: 3 }) });
  const vault = getAddress(v1.contracts.VirarVault) as Address;
  const skip = new Set([vault, v1.contracts.VirarSwitcher, "0x0000000000000000000000000000000000000000"].filter(Boolean).map((x: string) => x.toLowerCase()));
  const head = await pub.getBlockNumber();
  const chunk = BigInt(arg("--chunk") ?? 50_000);

  const holders = new Set<string>();
  for (const s of v1.strategies) {
    for (let b = BigInt(v1.startBlock); b <= head; b += chunk) {
      const to = b + chunk - 1n > head ? head : b + chunk - 1n;
      for (const l of await pub.getLogs({ address: s.share, event: transfer, fromBlock: b, toBlock: to })) {
        for (const a of [l.args.from, l.args.to]) if (a && !skip.has(a.toLowerCase())) holders.add(getAddress(a));
      }
    }
  }

  const rows: any[] = [];
  let totalUsd = 0;
  for (const h of holders) {
    const positions: any[] = [];
    for (const s of v1.strategies) {
      const sh = await pub.readContract({ address: s.share, abi: erc20Abi, functionName: "balanceOf", args: [h as Address] });
      if (sh === 0n) continue;
      const nps = await pub.readContract({ address: vault, abi: vaultAbi as any, functionName: "nav", args: [BigInt(s.id)] }) as bigint;
      const supply = await pub.readContract({ address: s.share, abi: erc20Abi, functionName: "totalSupply" });
      const usd = Number(formatUnits((nps * sh) / supply, 18));
      totalUsd += usd;
      positions.push({ id: s.id, key: s.key, shares: formatUnits(sh, 18), usd: +usd.toFixed(2), migrate: `${APP}/api/tx?action=migrate&index=${s.id}&address=${h}` });
    }
    const claimable = await pub.readContract({ address: vault, abi: claimAbi, functionName: "claimable", args: [h as Address] });
    if (positions.length || claimable > 0n) rows.push({ holder: h, positions, claimableUsdc: formatUnits(claimable, 6) });
  }

  const pending: any[] = [];
  for (const s of v1.strategies) {
    const [qh, ql] = await Promise.all([
      pub.readContract({ address: vault, abi: vaultAbi, functionName: "queueHead", args: [BigInt(s.id)] }),
      pub.readContract({ address: vault, abi: vaultAbi, functionName: "queueLength", args: [BigInt(s.id)] }),
    ]);
    for (let i = qh; i < ql; i++) {
      const r = await pub.readContract({ address: vault, abi: vaultAbi, functionName: "request", args: [BigInt(s.id), i] });
      pending.push({ id: s.id, index: Number(i), kind: Number(r.kind) === 0 ? "deposit" : "redeem", receiver: r.receiver, amount: r.amount.toString() });
    }
  }

  const plan = {
    generatedAt: new Date().toISOString(), block: head.toString(), v1Vault: vault, v2Vault: v2.contracts.VirarVault || "(not deployed)",
    holders: rows.length, totalUsd: +totalUsd.toFixed(2), pendingV1Requests: pending,
    steps: [
      "1. Pause new deposits into v1 (admin: VirarVault.pause() blocks deposits and settlement; leave it unpaused if queued requests must still settle, and lower the v1 caps to the current TVL instead).",
      "2. Optional, admin: v1 setExitFeeBps(0) so instant migration costs nothing.",
      "3. Each holder: Portfolio -> 'Move to v2' (or the migrate link below): redeem in v1, deposit the USDC into the same index in v2.",
      "4. Keep the v1 keeper running (VAULT_VERSION=1) until v1 TVL is dust, so queued v1 redemptions settle and v1 books stay rebalanced.",
    ],
    rows,
  };
  const out = arg("--out") ?? resolve(ROOT, "_private/migration-plan.json");
  writeFileSync(out, JSON.stringify(plan, null, 2));
  console.log(`${rows.length} v1 holders, about $${totalUsd.toFixed(2)} to move, ${pending.length} pending v1 requests. Written ${out}`);
}

main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
