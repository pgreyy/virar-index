// Verifies every deployed contract (and the six share tokens) on Basescan through forge.
// The API key is read by forge from ETHERSCAN_API_KEY in the environment; it is never put on the command line.
// Creation transactions carry the Builder Code suffix after the constructor arguments, so if Basescan rejects the
// plain arguments the script retries with the suffix appended.
//   npx tsx deploy/verify.ts ../deployments/base.json
import "../src/env.js";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { encodeAbiParameters, type Hex } from "viem";

const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const CONTRACTS = resolve(new URL(".", import.meta.url).pathname, "../../contracts");

const cfg = JSON.parse(readFileSync(resolve(CONTRACTS, "../deployments/config.base.json"), "utf8"));
const T = cfg.tokens;
if (!process.env.ETHERSCAN_API_KEY) throw new Error("ETHERSCAN_API_KEY missing");

const a = (x: string) => ({ type: "address", value: x });
const C = d.contracts;
const jobs: { name: string; addr: string; args: { type: string; value: unknown }[] }[] = [
  { name: "VirarStrategyRegistry", addr: C.VirarStrategyRegistry, args: [a(d.deployer), a(T.USDC), a(T.WETH), a(T.cbBTC)] },
  { name: "VirarSignalOracle", addr: C.VirarSignalOracle, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(d.keeper)] },
  { name: "VirarFeeModule", addr: C.VirarFeeModule, args: [a(d.deployer), a(d.admin)] },
  { name: "VirarVault", addr: C.VirarVault, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(C.VirarSignalOracle), a(C.VirarFeeModule)] },
  { name: "VirarRebalancer", addr: C.VirarRebalancer, args: [a(d.deployer), a(C.VirarStrategyRegistry), a(C.VirarSignalOracle), a(C.VirarVault)] },
  { name: "VirarYieldAdapter", addr: C.VirarYieldAdapter, args: [a(d.deployer), a(C.VirarVault), a(cfg.aave.pool), a(d.keeper)] },
  ...d.strategies.map((s: any) => ({ name: "VirarShare", addr: s.share,
    args: [{ type: "string", value: s.name }, { type: "string", value: cfg.strategies[s.id].symbol }, { type: "uint256", value: BigInt(s.id) }] })),
];

function verify(name: string, addr: string, argsHex: Hex) {
  return execFileSync("forge", ["verify-contract", "--chain", "base", "--watch", "--constructor-args", argsHex, addr, `src/${name}.sol:${name}`],
    { cwd: CONTRACTS, env: process.env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

let failed = 0;
for (const j of jobs) {
  const args = encodeAbiParameters(j.args.map((x) => ({ type: x.type })), j.args.map((x) => x.value)) as Hex;
  // shares are created by the vault (no suffix); top-level creations carry the suffix
  const attempts: Hex[] = j.name === "VirarShare" ? [args] : [args, (args + d.builderCodeSuffix.slice(2)) as Hex];
  let ok = false;
  for (const at of attempts) {
    try {
      const out = verify(j.name, j.addr, at);
      ok = /verified|Pass - Verified|already verified/i.test(out);
      if (ok) break;
    } catch (e: any) {
      const msg = `${e.stdout ?? ""}${e.stderr ?? ""}`;
      if (/already verified/i.test(msg)) { ok = true; break; }
    }
  }
  console.log(`${ok ? "verified" : "FAILED  "} ${j.name} ${j.addr} https://basescan.org/address/${j.addr}#code`);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
