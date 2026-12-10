import { all, owned } from "../db";
import { acceptInventory, extractConcepts } from "../tutor/generation";
import { buildSlidePlan } from "../tutor/slide-notes";

/** Assessment tags are prepared only when needed, without a separate study step. */
export async function lecturePracticeScope(
  courseId: string,
  lectureId: string,
  signal?: AbortSignal,
) {
  owned("lectures", courseId, lectureId);
  const existing = () =>
    all<{ id: string }>(
      "SELECT id FROM concepts WHERE course_id=? AND lecture_id=? ORDER BY position,rowid",
      courseId,
      lectureId,
    ).map((concept) => concept.id);
  const ready = existing();
  if (ready.length) return ready;
  buildSlidePlan(courseId, lectureId); // Preserve official-note cache identity before tags are added.
  const inventory = await extractConcepts(courseId, lectureId, signal);
  signal?.throwIfAborted();
  acceptInventory(courseId, lectureId, inventory);
  return existing();
}
