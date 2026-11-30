import type { Address } from "viem";

export interface PoolInfo { dex: string; labels: string; pair: string; base: string; quote: string; liquidityUsd: number; volume24h: number }

/** All Base pools DexScreener lists for a token (the endpoint returns up to 30, sorted by its own ranking). */
export async function poolsFor(token: Address): Promise<PoolInfo[]> {
  const r = await fetch(`https://api.dexscreener.com/token-pairs/v1/base/${token}`);
  const j = (await r.json()) as any[];
  return j.map((p) => ({
    dex: p.dexId, labels: (p.labels ?? []).join(","), pair: p.pairAddress, base: p.baseToken.symbol, quote: p.quoteToken.symbol,
    liquidityUsd: p.liquidity?.usd ?? 0, volume24h: p.volume?.h24 ?? 0,
  })).sort((a, b) => b.liquidityUsd - a.liquidityUsd);
}
