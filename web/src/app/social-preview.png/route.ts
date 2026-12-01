// Open Graph / Twitter card image (docs/assets/social-preview.png, 1280 x 640).
import { readFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";

export async function GET() {
  try {
    const png = await readFile(path.join(process.cwd(), "..", "docs", "assets", "social-preview.png"));
    return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400, s-maxage=604800" } });
  } catch {
    return new Response("not found", { status: 404 });
  }
}
