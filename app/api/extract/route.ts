import { z } from "zod";
import { owned } from "@/lib/db";
import { requireLocal } from "@/lib/security";
import {
  extractConcepts,
  type ExtractionProgress,
} from "@/lib/tutor/generation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    requireLocal(request);
    const input = z
      .object({
        courseId: z.string().uuid(),
        lectureId: z.string().uuid(),
        force: z.boolean().optional(),
      })
      .parse(await request.json());
    owned("lectures", input.courseId, input.lectureId);
    const abort = new AbortController();
    const stop = () => abort.abort();
    request.signal.addEventListener("abort", stop, { once: true });
    if (request.signal.aborted) abort.abort();
    const encoder = new TextEncoder();
    const started = Date.now();
    const stream = new ReadableStream({
      async start(controller) {
        let latest: ExtractionProgress = {
          message: "Preparing lecture sources",
          completed: 0,
          total: 1,
        };
        const send = (event: unknown) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          } catch {
            abort.abort();
          }
        };
        const progress = () =>
          send({
            type: "progress",
            ...latest,
            elapsedSeconds: Math.floor((Date.now() - started) / 1000),
          });
        const heartbeat = setInterval(progress, 5000);
        progress();
        try {
          const data = await extractConcepts(
            input.courseId,
            input.lectureId,
            abort.signal,
            {
              force: input.force,
              onProgress: (event) => {
                latest = event;
                progress();
              },
            },
          );
          send({ type: "done", data });
        } catch (error) {
          send({
            type: "error",
            error: abort.signal.aborted
              ? "Extraction stopped. Completed source batches are saved for your next attempt."
              : error instanceof Error
                ? error.message
                : String(error),
          });
        } finally {
          clearInterval(heartbeat);
          request.signal.removeEventListener("abort", stop);
          try {
            controller.close();
          } catch {}
        }
      },
      cancel: stop,
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
