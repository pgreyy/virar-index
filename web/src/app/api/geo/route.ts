// Country of the visitor from Vercel's edge header; deposits are blocked for "US".
import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export function GET(req: NextRequest) {
  const country = req.headers.get("x-vercel-ip-country") ?? null;
  return NextResponse.json({ country, blocked: country === "US" }, { headers: { "Cache-Control": "private, no-store" } });
}
