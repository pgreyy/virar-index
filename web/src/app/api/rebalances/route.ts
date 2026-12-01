// Rebalance log from VirarRebalancer events (lib/server/rebalances.ts).
import { NextResponse } from "next/server";
import { rebalanceLog } from "@/lib/server/rebalances";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic"; // CDN caches 5 minutes (header below)

export async function GET() {
  try {
    return NextResponse.json(await rebalanceLog(), { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
  } catch (e) {
    return NextResponse.json({ entries: [], error: (e as Error).message?.split("\n")[0] }, { status: 502 });
  }
}
