// Public read of the daily snapshots for the Live performance chart, with each index's stocks for the hold benchmark.
import { NextResponse } from "next/server";
import cfg from "../../../../../deployments/config.base.json";
import { LAUNCH_DATE, readSnapshots } from "@/lib/server/snapshots";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const rows = await readSnapshots();
  const stocks = Object.fromEntries(
    (cfg as any).strategies.map((s: any, id: number) => [id, [...new Set(s.slots.map((x: any) => x.stock as string))]]),
  );
  return NextResponse.json({ launch: LAUNCH_DATE, rows, stocks }, { headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=3600" } });
}
