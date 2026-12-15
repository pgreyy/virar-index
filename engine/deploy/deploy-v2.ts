// Deploys vault v2 next to the live v1 contracts, which it does not touch. Reuses v1's registry, signal oracle and fee
// module (same strategy ids, same daily targets, same treasury); deploys a share factory, VirarVaultV2, a rebalancer,
// a yield adapter (liquidBps from config, 30%) and a VirarSwitcher for the free switch, all bound to the new vault.
// Every transaction carries the ERC-8021 Builder Code suffix. Ownership goes to ADMIN_ADDRESS in two steps.
//
//   RPC_URL=http://127.0.0.1:8546 npx tsx deploy/deploy-v2.ts --out ../_private/base-v2.fork.json   (fork dry run first)
//   npx tsx deploy/deploy-v2.ts --out ../deployments/base-v2.json                                    (mainnet)
//
// Then: deploy/verify.ts ../deployments/base-v2.json, deploy/accept.ts ../deployments/base-v2.json (admin accepts),
// and only after that set deployments/active.json "vaultVersion": 2.
import "../src/env.js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient, createWalletClient, encodeDeployData, encodeFunctionData, getAddress, http, parseUnits, type Address, type Hex,
} from "viem";
import { nonceManager, privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { feeOverride } from "../src/fees.js";
import { builderSuffix, withSuffix } from "../src/builderCode.js";
import { artifact } from "./deploy.js";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "../..");
const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const env = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} missing in .env`); return v; };

async function main() {
  const out = arg("--out");
  if (!out) throw new Error("--out <file> required");
  const v1 = JSON.parse(readFileSync(resolve(ROOT, "deployments/base.json"), "utf8"));
  const cfg = JSON.parse(readFileSync(resolve(ROOT, "deployments/config.base.json"), "utf8"));
  const tmpl = JSON.parse(readFileSync(resolve(ROOT, "deployments/base-v2.json"), "utf8"));
  if (tmpl.deployed && resolve(process.cwd(), out) === resolve(ROOT, "deployments/base-v2.json")) throw new Error("base-v2.json already deployed");
  const rpc = process.env.RPC_URL || env("BASE_RPC_URL");
  const account = privateKeyToAccount(env("DEPLOYER_PRIVATE_KEY") as Hex, { nonceManager });
  const admin = getAddress(env("ADMIN_ADDRESS"));
  const keeper = getAddress(v1.keeper);
  const pub = createPublicClient({ chain: base, transport: http(rpc) });
  const wallet = createWalletClient({ chain: base, transport: http(rpc), account });
  if ((await pub.getChainId()) !== 8453) throw new Error("not Base (8453)");
  const suffix = builderSuffix();

  const log: { step: string; hash: Hex; gasUsed: string; costWei: string }[] = [];
  let totalWei = 0n;
  const record = async (step: string, hash: Hex) => {
    const r: any = await pub.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`${step} failed: ${hash}`);
    const cost = r.gasUsed * r.effectiveGasPrice + (r.l1Fee ?? 0n);
    totalWei += cost;
    log.push({ step, hash, gasUsed: r.gasUsed.toString(), costWei: cost.toString() });
    console.log(`${step.padEnd(44)} ${hash}`);
    return r;
  };
  const deploy = async (name: string, args: unknown[]): Promise<Address> => {
    const a = artifact(name);
    const data = encodeDeployData({ abi: a.abi, bytecode: a.bytecode, args });
    const r = await record(`deploy ${name}`, await wallet.sendTransaction({ data: withSuffix(data, suffix), ...(await feeOverride(pub)) } as any));
    return getAddress(r.contractAddress);
  };
  const call = async (step: string, to: Address, name: string, fn: string, args: unknown[]) => {
    const data = encodeFunctionData({ abi: artifact(name).abi, functionName: fn, args } as any);
    await record(step, await wallet.sendTransaction({ to, data: withSuffix(data, suffix), ...(await feeOverride(pub)) } as any));
  };
  const read = (to: Address, name: string, fn: string, args: unknown[] = []) =>
    pub.readContract({ address: to, abi: artifact(name).abi, functionName: fn, args } as any) as Promise<any>;

  const startBlock = await pub.getBlockNumber();
  const C1 = v1.contracts;
  console.log(`deployer ${account.address}, admin ${admin}, keeper ${keeper}; reusing registry ${C1.VirarStrategyRegistry}, oracle ${C1.VirarSignalOracle}, fee module ${C1.VirarFeeModule}`);

  // --factory <address>: resume with a factory deployed by an earlier, interrupted run (its vault must not be set yet)
  const factory = arg("--factory") ? getAddress(arg("--factory")!) : await deploy("VirarShareFactory", []);
  const vault = await deploy("VirarVaultV2", [account.address, C1.VirarStrategyRegistry, C1.VirarSignalOracle, C1.VirarFeeModule, factory]);
  await call("factory.setVault", factory, "VirarShareFactory", "setVault", [vault]);
  const rebalancer = await deploy("VirarRebalancer", [account.address, C1.VirarStrategyRegistry, C1.VirarSignalOracle, vault]);
  const adapter = await deploy("VirarYieldAdapter", [account.address, vault, cfg.aave.pool, keeper]);
  const switcher = await deploy("VirarSwitcher", [account.address, vault]);
  const receiverImpl = getAddress(await read(switcher, "VirarSwitcher", "receiverImpl"));

  const shares: Record<string, Address> = {};
  for (const s of v1.strategies) {
    const c = cfg.strategies[s.id];
    await call(`vault.openStrategy ${s.key}`, vault, "VirarVaultV2", "openStrategy", [BigInt(s.id), c.name, c.symbol]);
    shares[s.key] = getAddress(await read(vault, "VirarVaultV2", "share", [BigInt(s.id)]));
    await call(`vault.setCaps ${s.key}`, vault, "VirarVaultV2", "setCaps", [BigInt(s.id), parseUnits(String(s.tvlCapUsd), 18), parseUnits(String(cfg.vault.globalCapUsd), 18)]);
  }
  const WINDOW = { UsSession: 0, Feeds24x5: 1 } as Record<string, number>;
  if (Number(await read(vault, "VirarVaultV2", "exitFeeBps")) !== cfg.vault.exitFeeBps) await call("vault.setExitFeeBps", vault, "VirarVaultV2", "setExitFeeBps", [cfg.vault.exitFeeBps]);
  if (Number(await read(vault, "VirarVaultV2", "offHoursFeeBps")) !== cfg.vault.offHoursFeeBps) await call("vault.setOffHoursFeeBps", vault, "VirarVaultV2", "setOffHoursFeeBps", [cfg.vault.offHoursFeeBps]);
  if (Number(await read(vault, "VirarVaultV2", "instantWindow")) !== WINDOW[cfg.vault.instantWindow]) await call("vault.setInstantWindow", vault, "VirarVaultV2", "setInstantWindow", [WINDOW[cfg.vault.instantWindow]]);
  if (Number(await read(vault, "VirarVaultV2", "switchFeeBps")) !== cfg.vaultV2.switchFeeBps) await call("vault.setSwitchFeeBps", vault, "VirarVaultV2", "setSwitchFeeBps", [cfg.vaultV2.switchFeeBps]);
  await call("vault.setRebalancer", vault, "VirarVaultV2", "setRebalancer", [rebalancer]);
  await call("vault.setYieldAdapter", vault, "VirarVaultV2", "setYieldAdapter", [adapter]);

  const p = cfg.rebalancer;
  await call("rebalancer.setParams", rebalancer, "VirarRebalancer", "setParams", [{
    maxSlippageBps: p.maxSlippageBps, basisBandBps: p.basisBandBps, maxChunkUsd: parseUnits(String(p.maxChunkUsd), 18),
    dustUsd: parseUnits(String(p.dustUsd), 18), maxTargetAge: BigInt(p.maxTargetAgeSec), keeperTipUsdc: BigInt(p.keeperTipUsdc),
  }]);
  if (Number(await read(rebalancer, "VirarRebalancer", "tradingWindow")) !== WINDOW[p.tradingWindow]) await call("rebalancer.setTradingWindow", rebalancer, "VirarRebalancer", "setTradingWindow", [WINDOW[p.tradingWindow]]);
  for (const r of cfg.routers) await call(`rebalancer.setRouter ${r.name.split(" ")[0]}`, rebalancer, "VirarRebalancer", "setRouter", [r.router, r.spender]);
  for (const [k, a] of Object.entries<string>(cfg.aave.aTokens)) await call(`adapter.setAToken ${k}`, adapter, "VirarYieldAdapter", "setAToken", [cfg.tokens[k], a]);
  await call("adapter.setLiquidBps", adapter, "VirarYieldAdapter", "setLiquidBps", [cfg.vaultV2.liquidBps]);

  for (const [name, addr] of [["VirarVaultV2", vault], ["VirarRebalancer", rebalancer], ["VirarYieldAdapter", adapter], ["VirarSwitcher", switcher]] as const) {
    await call(`${name}.transferOwnership`, addr, name, "transferOwnership", [admin]);
  }

  const result = {
    ...tmpl, deployed: true, vaultVersion: 2, deployedAt: new Date().toISOString(), startBlock: startBlock.toString(), deployer: account.address, admin, keeper,
    builderCodeSuffix: suffix,
    contracts: {
      VirarStrategyRegistry: C1.VirarStrategyRegistry, VirarSignalOracle: C1.VirarSignalOracle, VirarFeeModule: C1.VirarFeeModule,
      VirarShareFactory: factory, VirarVault: vault, VirarRebalancer: rebalancer, VirarYieldAdapter: adapter, VirarSwitcher: switcher,
    },
    switcher: { receiverImpl },
    strategies: v1.strategies.map((s: any) => ({ ...s, share: shares[s.key] })),
    txs: log, totalCostWei: totalWei.toString(),
  };
  writeFileSync(resolve(process.cwd(), out), JSON.stringify(result, null, 2));
  console.log(`\n${log.length} transactions, total cost ${Number(totalWei) / 1e18} ETH. Written ${out}`);
}

main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
