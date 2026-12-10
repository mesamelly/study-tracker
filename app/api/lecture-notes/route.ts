import { z } from "zod";
import { one, owned, setPreference, sqlite } from "@/lib/db";
import { requireLocal } from "@/lib/security";
import { buildSlidePlan, streamSlideNotes } from "@/lib/tutor/slide-notes";
import { saveLesson } from "@/lib/store";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 1800;
export async function POST(request: Request) {
  try {
    requireLocal(request);
    const input = z
      .object({
        courseId: z.string().uuid(),
        lectureId: z.string().uuid(),
        conceptId: z.string().uuid().optional(),
        transcriptIds: z.array(z.string().uuid()).max(20).optional(),
        force: z.boolean().optional(),
      })
      .parse(await request.json());
    const plan = buildSlidePlan(input.courseId, input.lectureId, input);
    if (!plan.pages.length)
      throw new Error("No original slides are linked to this scope.");
    const previous = input.conceptId
      ? owned("concepts", input.courseId, input.conceptId)
      : null;
    const revision = () =>
      input.conceptId
        ? one(
            "SELECT id FROM concept_revisions WHERE course_id=? AND concept_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",
            input.courseId,
            input.conceptId,
          )?.id
        : null;
    const baseRevision = revision();
    setPreference(`slideNotes:${input.courseId}:${input.lectureId}`, {
      transcriptIds: plan.transcriptIds,
    });
    const abort = new AbortController(),
      started = Date.now(),
      encoder = new TextEncoder();
    const stop = () => abort.abort();
    request.signal.addEventListener("abort", stop, { once: true });
    if (request.signal.aborted) stop();
    const stream = new ReadableStream({
      async start(controller) {
        let status = "Preparing the original slides…";
        const send = (event: unknown) => {
          try {
            controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
          } catch {
            stop();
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
          for await (const event of streamSlideNotes(
            plan,
            abort.signal,
            undefined,
            input.force,
          )) {
            if (event.type === "status") status = event.text;
            if (event.type === "done" && input.conceptId) {
              sqlite.transaction(() => {
                abort.signal.throwIfAborted();
                if (
                  revision() !== baseRevision ||
                  owned("concepts", input.courseId, input.conceptId!).lesson !==
                    previous?.lesson
                )
                  throw new Error(
                    "Your saved explanation changed during annotation. It has been preserved; the completed slide annotations are still saved.",
                  );
                saveLesson(
                  input.courseId,
                  input.conceptId!,
                  event.markdown,
                  "Original slides in page order with transcript-grounded annotations and labeled supplementary explanations",
                );
              })();
            }
            send({
              ...event,
              elapsedSeconds: Math.floor((Date.now() - started) / 1000),
            });
          }
        } catch (error) {
          send({
            type: "error",
            error: abort.signal.aborted
              ? "Annotation stopped. Completed slides are saved; generate again to resume."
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
