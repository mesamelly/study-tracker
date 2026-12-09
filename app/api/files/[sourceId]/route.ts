import { owned, safeFile } from "@/lib/db";
import fs from "node:fs/promises";
import { requireLocal } from "@/lib/security";
export const runtime = "nodejs";
export async function GET(
  request: Request,
  { params }: { params: Promise<{ sourceId: string }> },
) {
  try {
    requireLocal(request);
    const { sourceId } = await params;
    const url = new URL(request.url);
    const s = owned("sources", url.searchParams.get("course") || "", sourceId);
    if (s.kind === "solution" && url.searchParams.get("reveal") !== "true")
      return Response.json(
        { error: "Explicitly reveal this solution in the source library." },
        { status: 403 },
      );
    const data = await fs.readFile(safeFile(s.path));
    return new Response(data, {
      headers: {
        "Content-Type": s.name.toLowerCase().endsWith(".pdf")
          ? "application/pdf"
          : "text/plain; charset=utf-8",
        "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(s.name)}`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return new Response("Source not found", { status: 404 });
  }
}
