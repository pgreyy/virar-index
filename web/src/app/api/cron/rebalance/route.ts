// Primary trigger for the rebalance keeper. An external scheduler (cron-job.org) calls this every 30 minutes on
// weekdays; GitHub's own schedule on keeper-rebalance.yml stays as a secondary trigger. During US regular trading
// hours, and only when no keeper-rebalance run is queued or running, the workflow is dispatched through the GitHub API.
// Env: REBALANCE_CRON_SECRET (sent by the scheduler in the x-cron-secret header), GITHUB_DISPATCH_TOKEN (fine-grained
// token, Actions read and write on this repo only), GITHUB_REPOSITORY ("owner/repo").
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { isUsMarketOpen } from "../../../../../../engine/src/session.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WORKFLOW = "keeper-rebalance.yml";

function authorized(req: NextRequest) {
  const secret = process.env.REBALANCE_CRON_SECRET;
  const got = req.headers.get("x-cron-secret");
  if (!secret || !got) return false;
  const a = Buffer.from(got), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const now = new Date();
  if (!isUsMarketOpen(now)) return NextResponse.json({ action: "skipped: closed", at: now.toISOString() });

  const token = process.env.GITHUB_DISPATCH_TOKEN, repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) return NextResponse.json({ error: "GITHUB_DISPATCH_TOKEN or GITHUB_REPOSITORY not set" }, { status: 503 });
  const gh = (path: string, init?: RequestInit) =>
    fetch(`https://api.github.com/repos/${repo}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init?.headers ?? {}) },
      cache: "no-store",
    });

  // any run not yet completed (queued, waiting, in progress) blocks a new dispatch
  const r = await gh(`/actions/workflows/${WORKFLOW}/runs?per_page=10`);
  if (!r.ok) return NextResponse.json({ error: `GitHub runs: HTTP ${r.status}` }, { status: 502 });
  const runs = ((await r.json()).workflow_runs ?? []) as { status: string; created_at: string; event: string; html_url: string }[];
  const active = runs.find((x) => x.status !== "completed");
  if (active) return NextResponse.json({ action: "skipped: run in progress", run: { at: active.created_at, event: active.event, status: active.status, url: active.html_url } });

  const d = await gh(`/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main" }) });
  if (d.status !== 204) return NextResponse.json({ error: `GitHub dispatch: HTTP ${d.status}` }, { status: 502 });
  return NextResponse.json({ action: "dispatched", at: now.toISOString() });
}

export const GET = handle;
export const POST = handle;
