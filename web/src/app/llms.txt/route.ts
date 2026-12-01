// /llms.txt: the repo's llms.txt with every repo path turned into an absolute link (site pages are already absolute).
import { readFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const revalidate = 3600;

const REPO = `https://github.com/${process.env.GITHUB_REPOSITORY || "pgreyy/virar-index"}/blob/main/`;
const PATHS = /(^|[\s(,])((?:README\.md|SECURITY\.md|LICENSE|docs\/[\w./-]+|engine\/[\w./-]+|contracts\/[\w./-]*|web\/[\w./-]*|deployments\/[\w./-]+|skills\/[\w./-]+))/gm;

export async function GET() {
  try {
    const src = await readFile(path.join(process.cwd(), "..", "llms.txt"), "utf8");
    // a repo path is only rewritten when it starts a word (after a space, "(" or ","), so URLs are left alone
    const out = src.replace(PATHS, (_m, pre: string, p: string) => {
      const trail = /[.,]$/.test(p) ? p.slice(-1) : "";
      return `${pre}${REPO}${trail ? p.slice(0, -1) : p}${trail}`;
    });
    return new Response(out, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=600, s-maxage=3600" } });
  } catch {
    return new Response("llms.txt not found", { status: 404 });
  }
}
