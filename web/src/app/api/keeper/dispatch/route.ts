// Backup trigger for the daily signal job. Vercel Cron calls this twice a night (vercel.json). If the keeper-signal
// workflow has not succeeded since the latest scheduled slot (weekdays 23:30 UTC) and is not running, it is
// dispatched through the GitHub API, so a missed GitHub schedule (or a failed run) cannot stall the vault: targets
// older than 4 days block rebalances.
// Env: CRON_SECRET (Vercel cron auth), GITHUB_DISPATCH_TOKEN (fine-grained token, Actions read and write on this
// repo only), GITHUB_REPOSITORY ("owner/repo").
import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WORKFLOW = "keeper-signal.yml";

/** Latest weekday 23:30 UTC at or before `now`. */
function lastSlot(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 30));
  while (d > now || d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const token = process.env.GITHUB_DISPATCH_TOKEN, repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) return NextResponse.json({ error: "GITHUB_DISPATCH_TOKEN or GITHUB_REPOSITORY not set" }, { status: 503 });

  const gh = (path: string, init?: RequestInit) =>
    fetch(`https://api.github.com/repos/${repo}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(init?.headers ?? {}) },
      cache: "no-store",
    });

  const slot = lastSlot();
  const r = await gh(`/actions/workflows/${WORKFLOW}/runs?per_page=20&created=>=${slot.toISOString()}`);
  if (!r.ok) return NextResponse.json({ error: `GitHub runs: HTTP ${r.status}` }, { status: 502 });
  const runs = ((await r.json()).workflow_runs ?? []) as { status: string; conclusion: string | null; created_at: string; event: string }[];
  const summary = runs.map((x) => ({ at: x.created_at, event: x.event, status: x.status, conclusion: x.conclusion }));
  if (runs.some((x) => x.status !== "completed")) return NextResponse.json({ action: "none, a run is in progress", slot, runs: summary });
  if (runs.some((x) => x.conclusion === "success")) return NextResponse.json({ action: "none, already succeeded", slot, runs: summary });

  const d = await gh(`/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST", body: JSON.stringify({ ref: "main" }) });
  if (d.status !== 204) return NextResponse.json({ error: `GitHub dispatch: HTTP ${d.status}` }, { status: 502 });
  return NextResponse.json({ action: "dispatched", slot, runs: summary });
}
