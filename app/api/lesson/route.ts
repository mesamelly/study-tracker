import { z } from "zod";
import { owned } from "@/lib/db";
import { requireLocal } from "@/lib/security";
import { streamLesson } from "@/lib/tutor/generation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 1800;

export async function POST(request: Request) {
  try {
    requireLocal(request);
    const input = z
      .object({ courseId: z.string().uuid(), conceptId: z.string().uuid() })
      .parse(await request.json());
    owned("concepts", input.courseId, input.conceptId);
    const abort = new AbortController();
    const stop = () => abort.abort();
    request.signal.addEventListener("abort", stop, { once: true });
    if (request.signal.aborted) abort.abort();
    const encoder = new TextEncoder();
    const started = Date.now();
    const stream = new ReadableStream({
      async start(controller) {
        let status = "Starting the lesson…";
        const send = (event: unknown) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          } catch {
            abort.abort();
          }
        };
        const heartbeat = setInterval(
          () =>
            send({
              type: "status",
              text: status,
              elapsedSeconds: Math.floor((Date.now() - started) / 1000),
            }),
          5000,
        );
        try {
          for await (const event of streamLesson(
            input.courseId,
            input.conceptId,
            abort.signal,
          )) {
            if (event.type === "status") status = event.text;
            if (event.type === "draft") status = "Writing the lesson…";
            send({
              ...event,
              elapsedSeconds: Math.floor((Date.now() - started) / 1000),
            });
          }
        } catch (error) {
          send({
            type: "error",
            error: abort.signal.aborted
              ? "Generation stopped. Completed slide annotations are saved for reuse; your previous saved explanation is unchanged."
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
