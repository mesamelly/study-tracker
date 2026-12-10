import type { Snapshot } from "./types";
type Route = {
  view: string;
  course?: string;
  lecture?: string;
  concept?: string;
  session?: string;
  thread?: string;
  source?: string;
  page?: string;
};
export function lectureFirstLocation(
  location: Route,
  data: Pick<Snapshot, "concepts" | "sources">,
): Route {
  if (location.view === "course")
    return {
      ...location,
      lecture: undefined,
      concept: undefined,
      session: undefined,
      thread: undefined,
    };
  if (location.view !== "concept") return location;
  const concept = data.concepts.find(
    (concept) =>
      concept.id === location.concept && concept.course_id === location.course,
  );
  if (
    !concept ||
    !data.sources.some(
      (source) =>
        source.lecture_id === concept.lecture_id &&
        source.kind === "slides" &&
        source.status === "ready",
    )
  )
    return location;
  return {
    ...location,
    view: "lecture",
    lecture: concept.lecture_id,
    concept: undefined,
    session: undefined,
    thread: undefined,
  };
}
export function bookmarkedLectures(
  data: Pick<Snapshot, "lectures" | "concepts" | "preferences">,
  courseId?: string,
): string[] {
  const saved = data.preferences[`lectureBookmarks:${courseId}`];
  const ids = Array.isArray(saved)
    ? saved
    : data.concepts
        .filter((concept) =>
          (data.preferences.bookmarks || []).includes(concept.id),
        )
        .map((concept) => concept.lecture_id);
  return [...new Set<string>(ids)].filter((id) =>
    data.lectures.some(
      (lecture) => lecture.id === id && lecture.course_id === courseId,
    ),
  );
}
export function sessionLectureId(
  session: any,
  concepts: Snapshot["concepts"],
): string | undefined {
  const plan =
    typeof session.practice_plan === "string"
      ? JSON.parse(session.practice_plan)
      : session.practicePlan;
  if (plan?.lectureId) return plan.lectureId;
  const scope: string[] = plan?.scope || [];
  const lectures = [
    ...new Set(
      scope
        .map((id) => concepts.find((concept) => concept.id === id)?.lecture_id)
        .filter(Boolean),
    ),
  ];
  return scope.length && lectures.length === 1 ? lectures[0] : undefined;
}
