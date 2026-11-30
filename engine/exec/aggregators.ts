// Keyless aggregator quotes on Base. Odos was tried and skipped: its public API answered HTTP 530
// (Cloudflare 1033) and the enterprise endpoint requires an API key (checked 30 Nov 2026).
import type { Address } from "viem";

export interface Quote { source: string; amountOut: bigint; route: string; gasUsd?: number }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, headers: Record<string, string> = {}, tries = 3): Promise<any> {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers });
      if (r.status === 429) { await sleep(1500 * (i + 1)); continue; }
      const j = await r.json();
      return j;
    } catch { await sleep(1000); }
  }
  return null;
}

export async function kyberswap(tokenIn: Address, tokenOut: Address, amountIn: bigint): Promise<Quote | null> {
  const url = `https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=${tokenIn}&tokenOut=${tokenOut}&amountIn=${amountIn}`;
  const j = await getJson(url, { "x-client-id": "virar" });
  const s = j?.data?.routeSummary;
  if (!s?.amountOut) return null;
  const hops = (s.route as any[][]).map((path) => path.map((h) => `${h.exchange}:${String(h.pool).slice(0, 10)}`).join(">"));
  return { source: "kyberswap", amountOut: BigInt(s.amountOut), route: hops.join(" | "), gasUsd: Number(s.gasUsd) };
}

export async function velora(tokenIn: Address, decIn: number, tokenOut: Address, decOut: number, amountIn: bigint): Promise<Quote | null> {
  const url = `https://api.paraswap.io/prices?srcToken=${tokenIn}&destToken=${tokenOut}&amount=${amountIn}&srcDecimals=${decIn}&destDecimals=${decOut}&side=SELL&network=8453&version=6.2`;
  const j = await getJson(url);
  const p = j?.priceRoute;
  if (!p?.destAmount) return null;
  const route = (p.bestRoute as any[]).map((r) => `${r.percent}%: ` + r.swaps.map((sw: any) => sw.swapExchanges.map((x: any) => `${x.exchange}:${String(x.poolAddresses?.[0] ?? "").slice(0, 10)}(${x.percent}%)`).join("+")).join(">")).join(" | ");
  return { source: "velora", amountOut: BigInt(p.destAmount), route, gasUsd: Number(p.gasCostUSD) };
}
