// GET /api/tx?action=deposit|redeem|requestRedeem|claim|switch|migrate|migrateClaim&index=<id>&amount=<usdc>&address=<0x>[&mode=instant|queued]
// (switch also takes to=<id>; it is free and queued unless mode=instant; migrate moves a v1 position to vault v2;
// off-hours it only queues the v1 redemption, and migrateClaim then claims the settled v1 USDC into index in v2)
// Prepared calls for agents and wallets. Nothing is signed or sent here. See lib/server/tx.ts.
import { NextResponse, type NextRequest } from "next/server";
import { TxError, planTx } from "@/lib/server/tx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  try {
    const plan = await planTx({ action: p.get("action"), index: p.get("index"), to: p.get("to"), amount: p.get("amount"), address: p.get("address"), mode: p.get("mode") });
    return NextResponse.json(plan, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof TxError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ error: (e as Error).message?.split("\n")[0] ?? "could not prepare the transaction", code: "UPSTREAM" }, { status: 502 });
  }
}
