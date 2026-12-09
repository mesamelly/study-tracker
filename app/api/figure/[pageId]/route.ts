import { owned, safeFile } from "@/lib/db";
import fs from "node:fs/promises";
import { requireLocal } from "@/lib/security";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ pageId: string }> },
) {
  try {
    requireLocal(request);
    const { pageId } = await params;
    const url = new URL(request.url);
    const course = url.searchParams.get("course") || "";
    const p = owned("source_pages", course, pageId);
    const s = owned("sources", course, p.source_id);
    if (s.kind === "solution" && url.searchParams.get("reveal") !== "true")
      throw new Error("Solution hidden");
    if (!p.image) throw new Error("No image");
    return new Response(await fs.readFile(safeFile(p.image)), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return new Response("Figure not found", { status: 404 });
  }
}
