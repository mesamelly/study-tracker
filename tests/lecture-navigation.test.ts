import test from "node:test";
import assert from "node:assert/strict";
import {
  bookmarkedLectures,
  lectureFirstLocation,
  sessionLectureId,
} from "../lib/lecture-navigation";
import type { Snapshot } from "../lib/types";
const data = {
  concepts: [
    { id: "topic", course_id: "course", lecture_id: "lecture" },
    { id: "other-topic", course_id: "course", lecture_id: "lecture" },
  ],
  sources: [{ lecture_id: "lecture", kind: "slides", status: "ready" }],
  lectures: [{ id: "lecture", course_id: "course" }],
  preferences: { bookmarks: ["topic", "other-topic"] },
} as unknown as Snapshot;
test("old topic URLs open the complete official lecture notes while explicit references remain accessible", () => {
  const next = lectureFirstLocation(
    {
      view: "concept",
      course: "course",
      concept: "topic",
      session: "old",
      thread: "old-thread",
    },
    data,
  );
  assert.equal(next.view, "lecture");
  assert.equal(next.lecture, "lecture");
  assert.equal(next.concept, undefined);
  assert.equal(next.session, undefined);
  assert.equal(next.thread, undefined);
  assert.equal(
    lectureFirstLocation(
      { view: "reference", course: "course", concept: "topic" },
      data,
    ).view,
    "reference",
  );
  assert.equal(
    lectureFirstLocation(
      { view: "concept", course: "foreign", concept: "topic" },
      data,
    ).view,
    "concept",
  );
  assert.equal(
    lectureFirstLocation(
      { view: "concept", course: "course", concept: "topic" },
      { ...data, sources: [] },
    ).view,
    "concept",
  );
});
test("course navigation clears stale lecture and topic scope", () => {
  const route = lectureFirstLocation(
    {
      view: "course",
      course: "course",
      lecture: "lecture",
      concept: "topic",
      session: "session",
    },
    data,
  );
  assert.equal(route.lecture, undefined);
  assert.equal(route.concept, undefined);
  assert.equal(route.session, undefined);
});
test("existing topic bookmarks resolve to deduplicated lectures without rewriting previous preferences", () => {
  assert.deepEqual(bookmarkedLectures(data, "course"), ["lecture"]);
  assert.deepEqual(data.preferences.bookmarks, ["topic", "other-topic"]);
  assert.deepEqual(
    bookmarkedLectures(
      {
        ...data,
        preferences: { ...data.preferences, "lectureBookmarks:course": [] },
      },
      "course",
    ),
    [],
  );
  assert.deepEqual(bookmarkedLectures(data, "foreign"), []);
});
test("lecture practice resumes with its stored lecture identity and legacy evidence remains discoverable", () => {
  assert.equal(
    sessionLectureId(
      {
        practice_plan: JSON.stringify({
          lectureId: "lecture",
          scope: ["topic"],
        }),
      },
      data.concepts,
    ),
    "lecture",
  );
  assert.equal(
    sessionLectureId(
      { practice_plan: JSON.stringify({ scope: ["topic", "other-topic"] }) },
      data.concepts,
    ),
    "lecture",
  );
});
