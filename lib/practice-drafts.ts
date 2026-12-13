export type LocalPracticeDraft = {
  responses: Record<string, string>;
  confidence: Record<string, number>;
  revision: number;
};
export const practiceDraftKey = (courseId: string, sessionId: string) =>
  `studygraph:draft:${courseId}:${sessionId}`;
export function readPracticeDraft(
  courseId: string,
  sessionId: string,
): LocalPracticeDraft | null {
  try {
    const value = JSON.parse(
      localStorage.getItem(practiceDraftKey(courseId, sessionId)) || "null",
    );
    return value &&
      typeof value.revision === "number" &&
      value.responses &&
      value.confidence
      ? value
      : null;
  } catch {
    return null;
  }
}
export function storePracticeDraft(
  courseId: string,
  sessionId: string,
  draft: LocalPracticeDraft,
) {
  try {
    localStorage.setItem(
      practiceDraftKey(courseId, sessionId),
      JSON.stringify(draft),
    );
  } catch {}
}
export function acknowledgePracticeDraft(
  courseId: string,
  sessionId: string,
  revision: number,
) {
  const pending = readPracticeDraft(courseId, sessionId);
  if (pending && pending.revision <= revision)
    try {
      localStorage.removeItem(practiceDraftKey(courseId, sessionId));
    } catch {}
}
