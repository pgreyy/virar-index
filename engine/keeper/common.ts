// Shared keeper setup: deployment file, clients, and a send() that always appends the Builder Code suffix.
import "../src/env.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicClient, createWalletClient, getAddress, http, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { feeOverride } from "../src/fees.js";
import { builderSuffix, withSuffix } from "../src/builderCode.js";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "../..");
// deployments/active.json "vaultVersion" picks the vault (1 = base.json, 2 = base-v2.json). VAULT_VERSION overrides it for
// one run (for example to keep rebalancing v1 while positions migrate); DEPLOYMENT_FILE overrides both.
const active = JSON.parse(readFileSync(resolve(ROOT, "deployments/active.json"), "utf8"));
export const VAULT_VERSION = Number(process.env.VAULT_VERSION || active.vaultVersion) === 2 ? 2 : 1;
export const deployment = JSON.parse(readFileSync(resolve(ROOT, process.env.DEPLOYMENT_FILE || (VAULT_VERSION === 2 ? "deployments/base-v2.json" : "deployments/base.json")), "utf8"));
if (!process.env.DEPLOYMENT_FILE && VAULT_VERSION === 2 && !deployment.deployed) throw new Error("vault v2 selected but deployments/base-v2.json is not deployed");
export const C = deployment.contracts as Record<string, Address>;
// The other vault (v1 when this run is v2, and the reverse) shares the registry and the signal oracle; the exit step
// reads it so that targets scaled for one vault's exits are restored before the other vault's keeper sees them.
const otherFile = resolve(ROOT, VAULT_VERSION === 2 ? "deployments/base.json" : "deployments/base-v2.json");
const other = process.env.DEPLOYMENT_FILE ? null : JSON.parse(readFileSync(otherFile, "utf8"));
export const otherVault: Address | null = other && other.deployed !== false && other.contracts?.VirarVault ? other.contracts.VirarVault : null;
export const rpc = process.env.RPC_URL || process.env.BASE_RPC_URL || "https://mainnet.base.org";
export const pub = createPublicClient({ chain: base, transport: http(rpc, { retryCount: 3, timeout: Number(process.env.RPC_TIMEOUT_MS ?? 60_000) }) });

export function keeperWallet() {
  // fork tests only: send as the keeper through an unlocked (impersonated) account of a local node
  if (process.env.KEEPER_IMPERSONATE === "1") {
    if (!/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(rpc)) throw new Error("KEEPER_IMPERSONATE only works against a local fork");
    return createWalletClient({ chain: base, transport: http(rpc), account: getAddress(deployment.keeper) });
  }
  const k = process.env.KEEPER_PRIVATE_KEY;
  if (!k) throw new Error("KEEPER_PRIVATE_KEY missing");
  const account = privateKeyToAccount(k as Hex);
  if (getAddress(account.address) !== getAddress(deployment.keeper)) throw new Error("KEEPER_PRIVATE_KEY does not match the deployment's keeper");
  return createWalletClient({ chain: base, transport: http(rpc, { timeout: Number(process.env.RPC_TIMEOUT_MS ?? 60_000) }), account });
}

export async function send(to: Address, data: Hex): Promise<Hex> {
  const w = keeperWallet();
  const hash = await w.sendTransaction({ to, data: withSuffix(data, builderSuffix()), ...(await feeOverride(pub)) } as any);
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`tx reverted: ${hash}`);
  return hash;
}

export const flag = (name: string) => process.argv.includes(name);
