// Daily cron (vercel.json): stores today's {date, index, nav, tvl} rows. ?backfill=1 fills every day since launch.
// Vercel cron calls carry "Authorization: Bearer $CRON_SECRET"; other callers are refused.
import { NextResponse, type NextRequest } from "next/server";
import { takeSnapshots } from "@/lib/server/snapshots";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const fresh = await takeSnapshots(req.nextUrl.searchParams.get("backfill") === "1");
    const rows = fresh.flatMap((s) => s.indexes.map((x) => ({ date: s.date, index: x.key, nav: x.nav, tvl: x.tvl })));
    return NextResponse.json({ stored: fresh.map((s) => ({ date: s.date, block: s.block })), rows });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message?.split("\n")[0] }, { status: 502 });
  }
}
