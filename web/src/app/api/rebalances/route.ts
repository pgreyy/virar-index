// Rebalance log from VirarRebalancer events (Executed per batch, SwapExecuted per swap), read in 50k-block chunks
// from the deployment block. The default Base endpoint refuses log queries, so logs use LOGS_RPC_URL.
import { NextResponse } from "next/server";
import { createPublicClient, formatUnits, http } from "viem";
import { base } from "viem/chains";
import { C, START_BLOCK, TOKEN_SYMBOL, USDC, rebalancerAbi } from "@/lib/contracts";
import type { RebalanceEntry } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic"; // CDN caches 5 minutes (header below)

const CHUNK = 50_000n;

export async function GET() {
  try {
    const pc = createPublicClient({ chain: base, transport: http(process.env.LOGS_RPC_URL || "https://base-rpc.publicnode.com", { retryCount: 2 }) });
    const head = await pc.getBlockNumber();
    const swaps: any[] = [], execs: any[] = [];
    for (let from = START_BLOCK; from <= head; from += CHUNK) {
      const to = from + CHUNK - 1n > head ? head : from + CHUNK - 1n;
      const logs = await pc.getLogs({ address: C.VirarRebalancer, events: rebalancerAbi, fromBlock: from, toBlock: to });
      for (const l of logs) (l.eventName === "SwapExecuted" ? swaps : execs).push(l);
    }
    const entries: RebalanceEntry[] = [];
    for (const ex of execs.slice(-50)) {
      const blk = await pc.getBlock({ blockNumber: ex.blockNumber });
      entries.push({
        tx: ex.transactionHash,
        block: Number(ex.blockNumber),
        time: Number(blk.timestamp),
        pnlUsdc: Number(formatUnits(ex.args.executionPnlUsdc, 6)),
        swaps: swaps
          .filter((s) => s.transactionHash === ex.transactionHash)
          .map((s) => {
            const buy = s.args.tokenIn.toLowerCase() === USDC.toLowerCase();
            const asset = TOKEN_SYMBOL[(buy ? s.args.tokenOut : s.args.tokenIn).toLowerCase()] ?? "?";
            const usdcAmt = Number(formatUnits(buy ? s.args.spent : s.args.received, 6));
            const fair = Number(s.args.fairOut), got = Number(s.args.received);
            return { asset, side: buy ? "BUY" : "SELL", usd: usdcAmt, costBps: fair > 0 ? ((fair - got) / fair) * 1e4 : 0 };
          }),
      });
    }
    return NextResponse.json(
      { entries: entries.reverse(), scannedTo: Number(head) },
      { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } },
    );
  } catch (e) {
    return NextResponse.json({ entries: [], error: (e as Error).message?.split("\n")[0] }, { status: 502 });
  }
}
