// Deploys and configures every Virar contract on Base, then starts the ownership handoff to ADMIN_ADDRESS.
// Every transaction (contract creations included) carries the ERC-8021 Builder Code suffix.
//
//   npx tsx deploy/deploy.ts --out ../deployments/base.json            (mainnet)
//   RPC_URL=http://127.0.0.1:8546 npx tsx deploy/deploy.ts --out <file> --allow-placeholder-caps   (fork dry run)
//
// Ownership uses Ownable2Step: after this script ADMIN_ADDRESS is the pending owner of each contract and must call
// acceptOwnership() (see deploy/accept.ts). Until then the deployer remains owner.
import "../src/env.js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient, createWalletClient, encodeDeployData, encodeFunctionData, getAddress, http, parseUnits,
  type Abi, type Address, type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { feeOverride } from "../src/fees.js";
import { builderSuffix, withSuffix } from "../src/builderCode.js";

const ROOT = resolve(new URL(".", import.meta.url).pathname, "../..");
const arg = (name: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const flag = (name: string) => process.argv.includes(name);

// contracts that live in another contract's source file
const SOURCE_FILE: Record<string, string> = { VirarShareFactory: "VirarShareV2", VirarSwitchReceiver: "VirarSwitcher" };

export function artifact(name: string): { abi: Abi; bytecode: Hex } {
  const j = JSON.parse(readFileSync(resolve(ROOT, `contracts/out/${SOURCE_FILE[name] ?? name}.sol/${name}.json`), "utf8"));
  return { abi: j.abi, bytecode: j.bytecode.object };
}

const env = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} missing in .env`); return v; };

async function main() {
  const out = arg("--out");
  if (!out) throw new Error("--out <file> required");
  const cfg = JSON.parse(readFileSync(resolve(ROOT, "deployments/config.base.json"), "utf8"));
  const placeholder = flag("--allow-placeholder-caps");
  for (const s of cfg.strategies) {
    if (s.tvlCapUsd == null && !placeholder) throw new Error(`tvlCapUsd for ${s.key} not set; run part A first`);
  }
  const rpc = process.env.RPC_URL || env("BASE_RPC_URL");
  const account = privateKeyToAccount(env("DEPLOYER_PRIVATE_KEY") as Hex);
  const admin = getAddress(env("ADMIN_ADDRESS"));
  const keeper = getAddress(env("KEEPER_ADDRESS"));
  const pub = createPublicClient({ chain: base, transport: http(rpc) });
  const wallet = createWalletClient({ chain: base, transport: http(rpc), account });
  const suffix = builderSuffix();
  if ((await pub.getChainId()) !== 8453) throw new Error("not Base (8453)");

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
    const hash = await wallet.sendTransaction({ data: withSuffix(data, suffix), ...(await feeOverride(pub)) } as any);
    const r = await record(`deploy ${name}`, hash);
    return getAddress(r.contractAddress);
  };
  const call = async (step: string, to: Address, name: string, fn: string, args: unknown[]) => {
    const data = encodeFunctionData({ abi: artifact(name).abi, functionName: fn, args } as any);
    const hash = await wallet.sendTransaction({ to, data: withSuffix(data, suffix), ...(await feeOverride(pub)) } as any);
    await record(step, hash);
  };
  const read = (to: Address, name: string, fn: string, args: unknown[] = []) =>
    pub.readContract({ address: to, abi: artifact(name).abi, functionName: fn, args } as any) as Promise<any>;

  const startBlock = await pub.getBlockNumber();
  const ethBefore = await pub.getBalance({ address: account.address });
  console.log(`deployer ${account.address}, admin ${admin}, keeper ${keeper}, rpc ${process.env.RPC_URL ? "override" : "BASE_RPC_URL"}`);

  const T = cfg.tokens;
  const registry = await deploy("VirarStrategyRegistry", [account.address, T.USDC, T.WETH, T.cbBTC]);
  for (const [k, s] of Object.entries<any>(cfg.stocks)) await call(`registry.setAsset ${k}c`, registry, "VirarStrategyRegistry", "setAsset", [s.token, s.feed, s.heartbeat, true]);
  await call("registry.setAsset WETH", registry, "VirarStrategyRegistry", "setAsset", [T.WETH, cfg.crypto.WETH.feed, cfg.crypto.WETH.heartbeat, false]);
  await call("registry.setAsset cbBTC", registry, "VirarStrategyRegistry", "setAsset", [T.cbBTC, cfg.crypto.cbBTC.feed, cfg.crypto.cbBTC.heartbeat, false]);
  const num = { USD: 0, ETH: 1, BTC: 2 } as Record<string, number>;
  for (const s of cfg.strategies) {
    await call(`registry.create ${s.key}`, registry, "VirarStrategyRegistry", "create", [
      { name: s.name, maxSlotBps: s.maxSlotBps, ethCapBps: s.ethCapBps, btcCapBps: s.btcCapBps, volTargetBps: s.volTargetBps, feeBps: s.feeBps, active: true, dynamicPartners: !!s.dynamicPartners },
      s.slots.map((x: any) => ({ stock: cfg.stocks[x.stock].token, numeraire: num[x.numeraire] })),
    ]);
  }

  const oracle = await deploy("VirarSignalOracle", [account.address, registry, keeper]);
  const feeModule = await deploy("VirarFeeModule", [account.address, admin]);
  const vault = await deploy("VirarVault", [account.address, registry, oracle, feeModule]);
  const rebalancer = await deploy("VirarRebalancer", [account.address, registry, oracle, vault]);
  const adapter = await deploy("VirarYieldAdapter", [account.address, vault, cfg.aave.pool, keeper]);

  const shares: Record<string, Address> = {};
  for (let id = 0; id < cfg.strategies.length; id++) {
    const s = cfg.strategies[id];
    await call(`vault.openStrategy ${s.key}`, vault, "VirarVault", "openStrategy", [BigInt(id), s.name, s.symbol]);
    shares[s.key] = getAddress(await read(vault, "VirarVault", "share", [BigInt(id)]));
    const cap = parseUnits(String(s.tvlCapUsd ?? 100_000), 18);
    await call(`vault.setCaps ${s.key}`, vault, "VirarVault", "setCaps", [BigInt(id), cap, parseUnits(String(cfg.vault.globalCapUsd), 18)]);
  }
  if (Number(await read(vault, "VirarVault", "exitFeeBps")) !== cfg.vault.exitFeeBps) {
    await call("vault.setExitFeeBps", vault, "VirarVault", "setExitFeeBps", [cfg.vault.exitFeeBps]);
  }
  const WINDOW = { UsSession: 0, Feeds24x5: 1 } as Record<string, number>;
  if (Number(await read(vault, "VirarVault", "offHoursFeeBps")) !== cfg.vault.offHoursFeeBps) {
    await call("vault.setOffHoursFeeBps", vault, "VirarVault", "setOffHoursFeeBps", [cfg.vault.offHoursFeeBps]);
  }
  if (Number(await read(vault, "VirarVault", "instantWindow")) !== WINDOW[cfg.vault.instantWindow]) {
    await call("vault.setInstantWindow", vault, "VirarVault", "setInstantWindow", [WINDOW[cfg.vault.instantWindow]]);
  }
  await call("vault.setRebalancer", vault, "VirarVault", "setRebalancer", [rebalancer]);
  await call("vault.setYieldAdapter", vault, "VirarVault", "setYieldAdapter", [adapter]);

  const p = cfg.rebalancer;
  await call("rebalancer.setParams", rebalancer, "VirarRebalancer", "setParams", [{
    maxSlippageBps: p.maxSlippageBps, basisBandBps: p.basisBandBps, maxChunkUsd: parseUnits(String(p.maxChunkUsd), 18),
    dustUsd: parseUnits(String(p.dustUsd), 18), maxTargetAge: BigInt(p.maxTargetAgeSec), keeperTipUsdc: BigInt(p.keeperTipUsdc),
  }]);
  if (Number(await read(rebalancer, "VirarRebalancer", "tradingWindow")) !== WINDOW[cfg.rebalancer.tradingWindow]) {
    await call("rebalancer.setTradingWindow", rebalancer, "VirarRebalancer", "setTradingWindow", [WINDOW[cfg.rebalancer.tradingWindow]]);
  }
  for (const r of cfg.routers) await call(`rebalancer.setRouter ${r.name.split(" ")[0]}`, rebalancer, "VirarRebalancer", "setRouter", [r.router, r.spender]);
  for (const [k, a] of Object.entries<string>(cfg.aave.aTokens)) await call(`adapter.setAToken ${k}`, adapter, "VirarYieldAdapter", "setAToken", [(T as any)[k], a]);

  // ownership handoff (two-step): ADMIN_ADDRESS must accept on each contract
  const owned: [string, Address][] = [["VirarStrategyRegistry", registry], ["VirarSignalOracle", oracle], ["VirarFeeModule", feeModule],
    ["VirarVault", vault], ["VirarRebalancer", rebalancer], ["VirarYieldAdapter", adapter]];
  for (const [name, addr] of owned) await call(`${name}.transferOwnership`, addr, name, "transferOwnership", [admin]);

  const ethAfter = await pub.getBalance({ address: account.address });
  const result = {
    chainId: 8453, deployedAt: new Date().toISOString(), startBlock: startBlock.toString(), deployer: account.address, admin, keeper,
    builderCodeSuffix: suffix,
    contracts: { VirarStrategyRegistry: registry, VirarSignalOracle: oracle, VirarFeeModule: feeModule, VirarVault: vault, VirarRebalancer: rebalancer, VirarYieldAdapter: adapter },
    strategies: cfg.strategies.map((s: any, id: number) => ({ id, key: s.key, name: s.name, variant: s.variant, engineStrategy: s.engineStrategy, share: shares[s.key], tvlCapUsd: s.tvlCapUsd ?? 100_000 })),
    ownership: "two-step: ADMIN is pendingOwner until acceptOwnership() on each contract",
    txs: log, totalCostWei: totalWei.toString(), deployerEthSpentWei: (ethBefore - ethAfter).toString(),
  };
  writeFileSync(resolve(process.cwd(), out), JSON.stringify(result, null, 2));
  console.log(`\n${log.length} transactions, total cost ${Number(totalWei) / 1e18} ETH (deployer balance change ${Number(ethBefore - ethAfter) / 1e18} ETH). Written ${out}`);
}

if (process.argv[1]?.endsWith("deploy.ts")) main().catch((e) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
