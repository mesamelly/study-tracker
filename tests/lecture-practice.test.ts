import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
const root = fs.mkdtempSync(
  path.join(os.tmpdir(), "studygraph-lecture-practice-"),
);
process.env.STUDYGRAPH_DATA_DIR = root;
const { all, id, now, one, run, sqlite, workspace } = await import("../lib/db");
const { createCourse, snapshot } = await import("../lib/store");
const { lecturePracticeScope } =
  await import("../lib/assessment/lecture-scope");
const { buildSlidePlan } = await import("../lib/tutor/slide-notes");
const { inventoryBatches } = await import("../lib/retrieval/source-text");
const { extractionVersion } = await import("../lib/tutor/generation");
const course = createCourse({ title: "Lecture-first practice" }),
  other = createCourse({ title: "Other" }),
  lecture = id(),
  source = id(),
  page = id();
run(
  "INSERT INTO lectures VALUES(?,?,?,?)",
  lecture,
  course,
  "Lecture 1: Chain rule",
  0,
);
run(
  "INSERT INTO sources VALUES(?,?,?,?,?,?,?,?,?,?)",
  source,
  course,
  lecture,
  "slides.pdf",
  "slides",
  "slides.pdf",
  "hash",
  "ready",
  null,
  now(),
);
run(
  "INSERT INTO source_pages VALUES(?,?,?,?,?,?)",
  page,
  course,
  source,
  1,
  "The chain rule multiplies local derivatives.",
  "original.png",
);
test("practice prepares validated assessment tags without a separate learner step or changing official notes", async () => {
  const before = buildSlidePlan(course, lecture);
  const annotation = id();
  run(
    "INSERT INTO slide_annotations VALUES(?,?,?,?,?,?,?)",
    annotation,
    course,
    page,
    before.fingerprint,
    "The original saved annotation stays available.",
    JSON.stringify({ lectureId: lecture, transcriptIds: [], policyVersion: 2 }),
    now(),
  );
  const pages = all(
    "SELECT p.*,s.name FROM source_pages p JOIN sources s ON s.id=p.source_id WHERE p.course_id=? AND s.lecture_id=? AND s.kind<>? ORDER BY s.name,p.page",
    course,
    lecture,
    "solution",
  );
  const packets = inventoryBatches(
    pages.map((p) => ({
      pageId: p.id,
      page: p.page,
      name: p.name,
      text: p.text,
    })),
  );
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        version: extractionVersion,
        lecture: "Lecture 1: Chain rule",
        packets,
      }),
    )
    .digest("hex");
  const directory = path.join(workspace, course, "cache", "concept-extraction");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(
    path.join(directory, `${lecture}-${fingerprint}-complete.json`),
    JSON.stringify({
      concepts: [
        {
          title: "Local derivative composition",
          description:
            "Compose local derivatives along a path through a computation graph.",
          alternativeNames: [],
          objectives: ["Calculate a local derivative product"],
          skills: ["conceptual", "application"],
          pageIds: [page],
        },
      ],
      relationships: [],
    }),
  );
  assert.equal(snapshot(course).concepts.length, 0);
  const scope = await lecturePracticeScope(course, lecture);
  assert.equal(scope.length, 1);
  const after = buildSlidePlan(course, lecture);
  assert.equal(after.fingerprint, before.fingerprint);
  assert.equal(after.annotations[page]!.id, annotation);
  assert.equal(snapshot(course).concepts[0].mastery.estimate, null);
  assert.equal(
    snapshot(course).courses.find((c) => c.id === course)!.attempt_count,
    0,
  );
  assert.equal(all("SELECT * FROM attempts").length, 0);
  assert.deepEqual(await lecturePracticeScope(course, lecture), scope);
});
test("lecture practice enforces course ownership before accessing materials", async () => {
  await assert.rejects(lecturePracticeScope(other, lecture), /not found/);
  assert.equal(snapshot(other).concepts.length, 0);
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
});
test.after(() => {
  sqlite.close();
  fs.rmSync(root, { recursive: true, force: true });
});
