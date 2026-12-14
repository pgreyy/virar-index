// Verifies every deployed contract (and the six share tokens) on Basescan through forge.
// The API key is read by forge from ETHERSCAN_API_KEY in the environment; it is never put on the command line.
// Creation transactions carry the Builder Code suffix after the constructor arguments, so if Basescan rejects the
// plain arguments the script retries with the suffix appended.
//   npx tsx deploy/verify.ts ../deployments/base.json [--only VirarSwitcher,VirarSwitchReceiver]
import "../src/env.js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { encodeAbiParameters, type Hex } from "viem";

const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const CONTRACTS = resolve(new URL(".", import.meta.url).pathname, "../../contracts");

const cfg = JSON.parse(readFileSync(resolve(CONTRACTS, "../deployments/config.base.json"), "utf8"));
const T = cfg.tokens;
// --verifier sourcify (default; free, shown by Blockscout) or etherscan (Basescan; the Etherscan API needs a paid plan
// for Base since 2025). Sourcify results are confirmed through the Sourcify API, not forge's output.
const verifier = process.argv.includes("--verifier") ? process.argv[process.argv.indexOf("--verifier") + 1] : "sourcify";
if (verifier === "etherscan" && !process.env.ETHERSCAN_API_KEY) throw new Error("ETHERSCAN_API_KEY missing");

const a = (x: string) => ({ type: "address", value: x });
const C = d.contracts;
const v2 = d.vaultVersion === 2;
const jobs: { name: string; addr: string; args: { type: string; value: unknown }[] }[] = v2 ? [
  { name: "VirarShareFactory", addr: C.VirarShareFactory, args: [] },
  { name: "VirarVaultV2", addr: C.VirarVault, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(C.VirarSignalOracle), a(C.VirarFeeModule), a(C.VirarShareFactory)] },
  { name: "VirarRebalancer", addr: C.VirarRebalancer, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(C.VirarSignalOracle), a(C.VirarVault)] },
  { name: "VirarYieldAdapter", addr: C.VirarYieldAdapter, args: [a(d.deployer), a(C.VirarVault), a(cfg.aave.pool), a(d.keeper)] },
  { name: "VirarSwitcher", addr: C.VirarSwitcher, args: [a(d.deployer), a(C.VirarVault)] },
  { name: "VirarSwitchReceiver", addr: d.switcher.receiverImpl, args: [a(C.VirarVault)] },
  ...d.strategies.map((s: any) => ({ name: "VirarShareV2", addr: s.share,
    args: [{ type: "string", value: cfg.strategies[s.id].name }, { type: "string", value: cfg.strategies[s.id].symbol }, { type: "uint256", value: BigInt(s.id) }, a(C.VirarVault)] })),
] : [
  { name: "VirarStrategyRegistry", addr: C.VirarStrategyRegistry, args: [a(d.deployer), a(T.USDC), a(T.WETH), a(T.cbBTC)] },
  { name: "VirarSignalOracle", addr: C.VirarSignalOracle, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(d.keeper)] },
  { name: "VirarFeeModule", addr: C.VirarFeeModule, args: [a(d.deployer), a(d.admin)] },
  { name: "VirarVault", addr: C.VirarVault, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(C.VirarSignalOracle), a(C.VirarFeeModule)] },
  { name: "VirarRebalancer", addr: C.VirarRebalancer, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(C.VirarSignalOracle), a(C.VirarVault)] },
  { name: "VirarYieldAdapter", addr: C.VirarYieldAdapter, args: [a(d.deployer), a(C.VirarVault), a(cfg.aave.pool), a(d.keeper)] },
  ...(C.VirarSwitcher ? [
    { name: "VirarSwitcher", addr: C.VirarSwitcher, args: [a(d.deployer), a(C.VirarVault)] },
    { name: "VirarSwitchReceiver", addr: d.switcher.receiverImpl, args: [a(C.VirarVault)] },
  ] : []),
  ...d.strategies.map((s: any) => ({ name: "VirarShare", addr: s.share,
    args: [{ type: "string", value: s.name }, { type: "string", value: cfg.strategies[s.id].symbol }, { type: "uint256", value: BigInt(s.id) }] })),
];

function verify(name: string, addr: string, argsHex: Hex) {
  const v = ["--verifier", verifier];
  return execFileSync("forge", ["verify-contract", "--chain", "base", ...v, "--watch", "--constructor-args", argsHex, addr, `src/${({ VirarSwitchReceiver: "VirarSwitcher", VirarShareFactory: "VirarShareV2" } as Record<string, string>)[name] ?? name}.sol:${name}`],
    { cwd: CONTRACTS, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

async function sourcifyMatch(addr: string): Promise<string | null> {
  for (let i = 0; i < 10; i++) {
    const j: any = await (await fetch(`https://sourcify.dev/server/v2/contract/8453/${addr}`)).json().catch(() => null);
    if (j?.match) return j.match;
    await new Promise((r) => setTimeout(r, 3000));
  }
  return null;
}

const only = process.argv.includes("--only") ? process.argv[process.argv.indexOf("--only") + 1].split(",") : null;
let failed = 0;
let lastError = "";
for (const j of jobs) {
  if (only && !only.includes(j.name)) continue;
  const args = encodeAbiParameters(j.args.map((x) => ({ type: x.type })), j.args.map((x) => x.value)) as Hex;
  // shares are created by the vault and the receiver implementation by the switcher (no suffix); top-level creations
  // carry the suffix
  const attempts: Hex[] = ["VirarShare", "VirarShareV2", "VirarSwitchReceiver"].includes(j.name) ? [args] : [args, (args + d.builderCodeSuffix.slice(2)) as Hex];
  let ok = false;
  for (const at of attempts) {
    try {
      const out = verify(j.name, j.addr, at);
      ok = /verified|Pass - Verified|already verified/i.test(out);
      if (ok) break;
    } catch (e: any) {
      const msg = `${e.stdout ?? ""}${e.stderr ?? ""}`;
      if (/already verified/i.test(msg)) { ok = true; break; }
      lastError = msg.split("\n").filter((l: string) => /error|fail|not supported|plan/i.test(l)).slice(0, 2).join(" ").slice(0, 200);
    }
  }
  const link = verifier === "sourcify" ? `https://base.blockscout.com/address/${j.addr}?tab=contract` : `https://basescan.org/address/${j.addr}#code`;
  if (verifier === "sourcify") ok = !!(await sourcifyMatch(j.addr));
  console.log(`${ok ? "verified" : "FAILED  "} ${j.name} ${j.addr} ${link}`);
  if (!ok) { failed++; if (lastError) console.log(`         ${lastError}`); }
}
process.exit(failed ? 1 : 0);
