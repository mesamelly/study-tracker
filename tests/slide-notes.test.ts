import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import type { TutorProvider } from "../lib/tutor/provider";
import { JsonStreamError } from "../lib/json-lines";
const directory = fs.mkdtempSync(
  path.join(os.tmpdir(), "studygraph-slide-notes-"),
);
process.env.STUDYGRAPH_DATA_DIR = directory;
const { all, id, now, one, owned, run, sqlite, setPreference } =
  await import("../lib/db");
const { createCourse, saveLesson } = await import("../lib/store");
const {
  buildSlidePlan,
  streamSlideNotes,
  splitSlideAnnotations,
  transcriptExcerpts,
} = await import("../lib/tutor/slide-notes");
const { streamLesson } = await import("../lib/tutor/generation");
const { notesTimeoutMs } = await import("../lib/tutor/timeouts");
const course = createCourse({ title: "Slide order test" }),
  other = createCourse({ title: "Other course" });
const lecture = id(),
  concept = id(),
  source = id();
run(
  "INSERT INTO lectures VALUES(?,?,?,?)",
  lecture,
  course,
  "Lecture 2: Backpropagation",
  0,
);
run(
  "INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)",
  concept,
  course,
  lecture,
  "Gradient computation",
  '["conceptual","application"]',
  now(),
);
run(
  "INSERT INTO sources VALUES(?,?,?,?,?,?,?,?,?,?)",
  source,
  course,
  lecture,
  "slides.pdf",
  "slides",
  "test.pdf",
  "slide-hash",
  "ready",
  null,
  now(),
);
const pageIds = Array.from({ length: 6 }, () => id());
for (const index of [5, 1, 3, 0, 4, 2]) {
  run(
    "INSERT INTO source_pages VALUES(?,?,?,?,?,?)",
    pageIds[index],
    course,
    source,
    index + 1,
    `Slide ${index + 1}: chain rule and gradient propagation, local derivative composition.`,
    "original.png",
  );
  run(
    "INSERT INTO concept_sources VALUES(?,?,?)",
    course,
    concept,
    pageIds[index],
  );
}
const transcript = id(),
  transcriptPage = id();
run(
  "INSERT INTO sources VALUES(?,?,?,?,?,?,?,?,?,?)",
  transcript,
  course,
  null,
  "unassigned transcript.txt",
  "transcript",
  "transcript.txt",
  "transcript-hash",
  "ready",
  null,
  now(),
);
run(
  "INSERT INTO source_pages VALUES(?,?,?,?,?,?)",
  transcriptPage,
  course,
  transcript,
  1,
  "An unrelated introduction. ".repeat(200) +
    " The chain rule computes the gradient by local derivative composition and propagation. ".repeat(
      30,
    ),
  null,
);
const solution = id();
run(
  "INSERT INTO sources VALUES(?,?,?,?,?,?,?,?,?,?)",
  solution,
  course,
  lecture,
  "exam-solutions.pdf",
  "solution",
  "solutions.pdf",
  "solution-hash",
  "ready",
  null,
  now(),
);
function engine(
  options: {
    failAt?: number;
    onBatch?: (index: number) => void;
    citation?: string;
  } = {},
): TutorProvider {
  let index = 0;
  return {
    name: "test-only annotation fixture",
    async *stream(request) {
      const current = index++;
      options.onBatch?.(current);
      if (current === options.failAt)
        throw new Error("Simulated provider interruption");
      const marker = "Requested slides: ";
      const start = request.prompt.indexOf(marker) + marker.length;
      const end = request.prompt.indexOf(
        ". Relevant transcript excerpts:",
        start,
      );
      const pages = JSON.parse(request.prompt.slice(start, end));
      const markdown = pages
        .map(
          (page: any) =>
            `<!-- slide:${page.pageId} -->\n\nThis slide develops the chain rule result from the preceding computation. It explains why local derivative contributions combine in the gradient.\n\n${options.citation || page.citation}`,
        )
        .join("\n\n");
      assert.equal(request.incremental, true);
      assert.equal(request.readOnlyTools, true);
      yield {
        type: "text",
        text: markdown.slice(0, markdown.indexOf("It explains")),
      };
      yield { type: "text", text: markdown };
    },
  };
}

test("notes use a configurable 30-minute budget instead of the old four-minute cap", () => {
  assert.equal(notesTimeoutMs(undefined), 30 * 60000);
  assert.equal(notesTimeoutMs("45"), 45 * 60000);
  assert.throws(() => notesTimeoutMs("invalid"), /between 1 and 180/);
});
test("slide planning preserves original numeric order and requires explicit transcript selection", () => {
  const plan = buildSlidePlan(course, lecture);
  assert.deepEqual(
    plan.pages.map((page) => page.page),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(plan.transcriptIds, []);
  assert.equal(plan.transcriptSources[0].id, transcript);
  assert.throws(
    () => buildSlidePlan(course, lecture, { transcriptIds: [solution] }),
    /available transcript/,
  );
  assert.throws(() => buildSlidePlan(other, lecture), /not found/);
  const selected = buildSlidePlan(course, lecture, {
    transcriptIds: [transcript],
  });
  assert.ok(
    transcriptExcerpts(selected, selected.pages.slice(0, 2)).some(
      (excerpt) => excerpt.start > 0,
    ),
  );
  assert.ok(selected.fingerprint !== plan.fingerprint);
});
test("completed slide batches survive interruption and resume without regenerating earlier slides", async () => {
  const plan = buildSlidePlan(course, lecture);
  await assert.rejects(async () => {
    for await (const event of streamSlideNotes(
      plan,
      undefined,
      engine({ failAt: 1 }),
    )) {
      if (event.type === "annotation" && !event.saved)
        assert.equal(all("SELECT id FROM slide_annotations").length, 0);
    }
  }, /provider interruption/);
  assert.equal(
    all("SELECT id FROM slide_annotations WHERE course_id=?", course).length,
    4,
  );
  let calls = 0;
  const events = [];
  for await (const event of streamSlideNotes(
    buildSlidePlan(course, lecture),
    undefined,
    engine({ onBatch: () => calls++ }),
  ))
    events.push(event);
  assert.equal(calls, 1);
  assert.equal(
    all("SELECT id FROM slide_annotations WHERE course_id=?", course).length,
    6,
  );
  const result = events.find((event) => event.type === "done")!;
  assert.equal(result.type, "done");
  const text = result.type === "done" ? result.markdown : "";
  assert.ok(text.includes("No transcript selected"));
  assert.deepEqual(
    [...text.matchAll(/## Slide (\d+):/g)].map((match) => Number(match[1])),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    [...text.matchAll(/\/api\/figure\/([\w-]+)/g)].map((match) => match[1]),
    pageIds,
  );
  let reusedCalls = 0;
  for await (const _ of streamSlideNotes(
    buildSlidePlan(course, lecture, { conceptId: concept }),
    undefined,
    engine({ onBatch: () => reusedCalls++ }),
  )) {
  }
  assert.equal(
    reusedCalls,
    0,
    "concept and lecture views share cached slide annotations",
  );
});
test("changed transcript content invalidates cached annotations without removing earlier revisions", async () => {
  const plan = buildSlidePlan(course, lecture, { transcriptIds: [transcript] });
  for await (const _ of streamSlideNotes(plan, undefined, engine())) {
  }
  const before = all("SELECT id FROM slide_annotations").length;
  run(
    "UPDATE source_pages SET text=text||? WHERE id=?",
    " A new instructor explanation.",
    transcriptPage,
  );
  const changed = buildSlidePlan(course, lecture, {
    transcriptIds: [transcript],
  });
  assert.notEqual(changed.fingerprint, plan.fingerprint);
  assert.ok(
    Object.values(changed.annotations).every(
      (annotation) => annotation === null,
    ),
  );
  assert.equal(all("SELECT id FROM slide_annotations").length, before);
});
test("a truncated provider batch retries once, without regenerating saved slides or committing drafts", async () => {
  const plan = buildSlidePlan(course, lecture);
  // Keep four cached slides; only the final two require generation.
  run(
    "DELETE FROM slide_annotations WHERE fingerprint=? AND page_id IN (?,?)",
    plan.fingerprint,
    pageIds[4],
    pageIds[5],
  );
  const previous = all(
    "SELECT * FROM slide_annotations WHERE course_id=? ORDER BY rowid",
    course,
  );
  plan.annotations[pageIds[4]] = null;
  plan.annotations[pageIds[5]] = null;
  let calls = 0;
  const events = [];
  const interrupted: TutorProvider = {
    name: "test-only interrupted stream",
    async *stream(request) {
      calls++;
      assert.ok(!request.prompt.includes(`"pageId":"${pageIds[0]}"`));
      if (calls === 1) {
        yield {
          type: "text",
          text: `<!-- slide:${pageIds[4]} -->\nAn unfinished annotation must never be stored.`,
        };
        throw new SyntaxError(
          "Unterminated string in JSON at position 25653 (line 1 column 25654)",
        );
      }
      assert.deepEqual(
        all(
          "SELECT * FROM slide_annotations WHERE course_id=? ORDER BY rowid",
          course,
        ),
        previous,
      );
      yield* engine().stream(request);
    },
  };
  for await (const event of streamSlideNotes(plan, undefined, interrupted))
    events.push(event);
  assert.equal(calls, 2);
  assert.ok(
    events.some(
      (event) =>
        event.type === "status" &&
        event.text.includes("Retrying slides 5, 6 once"),
    ),
  );
  assert.ok(
    events.some(
      (event) =>
        event.type === "annotation" && !event.saved && event.markdown === "",
    ),
  );
  const after = all(
    "SELECT * FROM slide_annotations WHERE course_id=? ORDER BY rowid",
    course,
  );
  assert.equal(after.length, previous.length + 2);
  assert.deepEqual(after.slice(0, previous.length), previous);
  assert.ok(
    after.every((row) => !row.content.includes("unfinished annotation")),
  );
});
test("repeated stream failures stop after one retry and release the lecture lock", async () => {
  const plan = buildSlidePlan(course, lecture);
  const before = all("SELECT * FROM slide_annotations");
  let calls = 0;
  const broken: TutorProvider = {
    name: "test-only broken stream",
    async *stream() {
      calls++;
      throw new JsonStreamError("incomplete", "Test stream");
    },
  };
  await assert.rejects(async () => {
    for await (const _ of streamSlideNotes(plan, undefined, broken, true)) {
    }
  }, /interrupted again.*Completed slide annotations are saved/);
  assert.equal(calls, 2);
  assert.deepEqual(all("SELECT * FROM slide_annotations"), before);
  // A later request can run normally, reusing its saved cache.
  for await (const _ of streamSlideNotes(
    buildSlidePlan(course, lecture),
    undefined,
    engine(),
  )) {
  }
});
test("user cancellation and credential failures never retry annotation generation", async () => {
  const plan = buildSlidePlan(course, lecture);
  for (const cancel of [false, true]) {
    const abort = new AbortController();
    let calls = 0;
    const stopped: TutorProvider = {
      name: "test-only stopped stream",
      async *stream() {
        calls++;
        if (cancel) abort.abort();
        throw cancel
          ? new JsonStreamError("incomplete", "Test stream")
          : new Error("Sign in to Codex");
      },
    };
    await assert.rejects(
      async () => {
        for await (const _ of streamSlideNotes(
          plan,
          abort.signal,
          stopped,
          true,
        )) {
        }
      },
      cancel ? { name: "AbortError" } : /Sign in to Codex/,
    );
    assert.equal(calls, 1);
  }
});
test("annotations reject missing/reordered slides and citations outside selected sources", async () => {
  const plan = buildSlidePlan(course, lecture);
  assert.throws(
    () =>
      splitSlideAnnotations(
        `<!-- slide:${pageIds[1]} -->\nWrong order`,
        plan.pages,
        true,
      ),
    /every requested slide/,
  );
  const unrelated = `[Solution](/?course=${course}&view=sources&source=${solution}&page=1)`;
  const foreignPage = id();
  run(
    "INSERT INTO source_pages VALUES(?,?,?,?,?,?)",
    foreignPage,
    course,
    solution,
    1,
    "Hidden answer key",
    null,
  );
  const before = all("SELECT id FROM slide_annotations").length;
  await assert.rejects(async () => {
    for await (const _ of streamSlideNotes(
      plan,
      undefined,
      engine({ citation: unrelated }),
      true,
    )) {
    }
  }, /outside the supplied/);
  assert.equal(all("SELECT id FROM slide_annotations").length, before);
});
test("concept annotation preserves the previous saved lesson until the full ordered revision is ready", async () => {
  const original =
    "The earlier saved explanation remains available through revision history.";
  saveLesson(course, concept, original, "Original explanation");
  let calls = 0;
  const events = [];
  for await (const event of streamLesson(
    course,
    concept,
    undefined,
    engine({ onBatch: () => calls++ }),
  ))
    events.push(event);
  assert.equal(calls, 0, "valid cached lecture annotations are reused");
  const lesson = owned("concepts", course, concept).lesson;
  assert.ok(lesson.includes("## Slide 1:"));
  assert.equal(
    all("SELECT id FROM concept_revisions WHERE concept_id=?", concept).length,
    2,
  );
  assert.equal(
    one(
      "SELECT content FROM concept_revisions WHERE concept_id=? ORDER BY created_at,rowid LIMIT 1",
      concept,
    )!.content,
    original,
  );
  assert.ok(events.some((event) => event.type === "done"));
});
test("official notes reuse older annotations and remain stable when assessment topics change", () => {
  const lectureId = id(),
    sourceId = id(),
    conceptId = id(),
    pageId = id(),
    oldAnnotation = id();
  run(
    "INSERT INTO lectures VALUES(?,?,?,?)",
    lectureId,
    course,
    "Official notes",
    10,
  );
  run(
    "INSERT INTO sources VALUES(?,?,?,?,?,?,?,?,?,?)",
    sourceId,
    course,
    lectureId,
    "official.pdf",
    "slides",
    "official.pdf",
    "official-hash",
    "ready",
    null,
    now(),
  );
  run(
    "INSERT INTO source_pages VALUES(?,?,?,?,?,?)",
    pageId,
    course,
    sourceId,
    1,
    "An original lecture slide about the chain rule.",
    "original.png",
  );
  run(
    "INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)",
    conceptId,
    course,
    lectureId,
    "Original assessment tag",
    '["conceptual"]',
    now(),
  );
  run("INSERT INTO concept_sources VALUES(?,?,?)", course, conceptId, pageId);
  const before = buildSlidePlan(course, lectureId, { transcriptIds: [] });
  const legacy = createHash("sha256")
    .update(
      JSON.stringify({
        policyVersion: 1,
        lecture: before.lectureTitle,
        pages: before.orderedPages.map((page) => [
          page.id,
          page.text,
          page.concepts,
        ]),
        transcripts: [],
      }),
    )
    .digest("hex");
  const original =
    "A previously saved annotation explaining the original lecture slide.";
  run(
    "INSERT INTO slide_annotations VALUES(?,?,?,?,?,?,?)",
    oldAnnotation,
    course,
    pageId,
    legacy,
    original,
    JSON.stringify({ policyVersion: 1, lectureId, transcriptIds: [] }),
    now(),
  );
  const adopted = buildSlidePlan(course, lectureId, { transcriptIds: [] });
  assert.equal(adopted.annotations[pageId]!.content, original);
  assert.equal(
    one("SELECT content FROM slide_annotations WHERE id=?", oldAnnotation)!
      .content,
    original,
  );
  run(
    "UPDATE concepts SET title=? WHERE id=?",
    "Renamed assessment tag",
    conceptId,
  );
  const extra = id();
  run(
    "INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)",
    extra,
    course,
    lectureId,
    "New assessment tag",
    '["application"]',
    now(),
  );
  run("INSERT INTO concept_sources VALUES(?,?,?)", course, extra, pageId);
  const after = buildSlidePlan(course, lectureId, { transcriptIds: [] });
  assert.equal(after.fingerprint, adopted.fingerprint);
  assert.equal(after.annotations[pageId]!.content, original);
});
test.after(() => {
  sqlite.close();
  fs.rmSync(directory, { recursive: true, force: true });
});
