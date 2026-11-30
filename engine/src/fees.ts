// Optional fee override. PRIORITY_FEE_WEI is set only by the fork dry run (a fork suggests a 1 gwei tip,
// Base mainnet about 0.001 gwei). Live runs use the node's suggestion.


export async function feeOverride(pub: { getBlock: () => Promise<{ baseFeePerGas: bigint | null }> }): Promise<Record<string, bigint>> {
  const p = process.env.PRIORITY_FEE_WEI;
  if (!p) return {};
  const block = await pub.getBlock();
  const tip = BigInt(p);
  return { maxPriorityFeePerGas: tip, maxFeePerGas: (block.baseFeePerGas ?? 0n) * 2n + tip };
}
