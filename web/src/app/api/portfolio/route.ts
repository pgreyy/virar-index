import { NextResponse, type NextRequest } from "next/server";
import { isAddress } from "viem";
import { portfolio } from "@/lib/server/portfolio";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const address = req.nextUrl.searchParams.get("address") ?? "";
  if (!isAddress(address)) return NextResponse.json({ error: "address must be a 0x address" }, { status: 400 });
  try {
    return NextResponse.json(await portfolio(address), { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=120" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message?.split("\n")[0] ?? "portfolio unavailable" }, { status: 502 });
  }
}
