import { NextResponse } from "next/server";
import { protocolState } from "@/lib/server/state";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic"; // CDN caches 60 s (header below); the engine part is cached 15 minutes inside

export async function GET() {
  try {
    const s = await protocolState();
    return NextResponse.json(s, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message?.split("\n")[0] ?? "state unavailable" }, { status: 502 });
  }
}
