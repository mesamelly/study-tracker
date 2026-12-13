import { z } from "zod";
import { owned, run, sqlite } from "../db";
const schema = z.object({
  responses: z.record(z.string(), z.string().max(100000)),
  confidence: z
    .record(z.string().uuid(), z.number().int().min(1).max(3))
    .optional(),
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
});
export function saveAssessmentDraft(
  courseId: string,
  sessionId: string,
  input: unknown,
) {
  const draft = schema.parse(input);
  return sqlite.transaction(() => {
    const session = owned("assessment_sessions", courseId, sessionId),
      ids: string[] = JSON.parse(session.question_ids),
      state = JSON.parse(session.practice_state);
    if (session.status !== "active") throw new Error("Session has ended");
    if (
      [
        ...Object.keys(draft.responses),
        ...Object.keys(draft.confidence || {}),
      ].some((qid) => !ids.includes(qid))
    )
      throw new Error("Invalid draft question");
    if (draft.revision && draft.revision <= (state.draftRevision || 0))
      return false;
    run(
      "UPDATE assessment_sessions SET responses=?,practice_state=? WHERE id=?",
      JSON.stringify(draft.responses),
      JSON.stringify({
        ...state,
        ...(draft.confidence ? { confidence: draft.confidence } : {}),
        ...(draft.revision ? { draftRevision: draft.revision } : {}),
      }),
      sessionId,
    );
    return true;
  })();
}
