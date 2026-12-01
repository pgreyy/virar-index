// The whitepaper PDF (docs/Virar_Whitepaper.pdf in the repo), served at /whitepaper.pdf.
import { readFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";

export async function GET() {
  try {
    const pdf = await readFile(path.join(process.cwd(), "..", "docs", "Virar_Whitepaper.pdf"));
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'inline; filename="Virar_Whitepaper.pdf"',
        "Cache-Control": "public, max-age=3600, s-maxage=86400",
      },
    });
  } catch {
    return new Response("Whitepaper not found", { status: 404 });
  }
}
