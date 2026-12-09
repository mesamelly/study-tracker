import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TutorProvider, ProviderRequest } from "../lib/tutor/provider";

process.env.STUDYGRAPH_DATA_DIR = fs.mkdtempSync(
  path.join(os.tmpdir(), "studygraph-lesson-stream-"),
);
const { all, id, now, owned, run } = await import("../lib/db");
const { createCourse, saveLesson } = await import("../lib/store");
const { ingestBuffer } = await import("../lib/ingest");
const { streamLesson } = await import("../lib/tutor/generation");
const course = createCourse({ title: "Streaming test course" });
const otherCourse = createCourse({ title: "Other streaming test course" });
const lecture = id();
run("INSERT INTO lectures VALUES(?,?,?,?)", lecture, course, "Lecture 1", 1);
const source = await ingestBuffer(
  course,
  "lecture-1.md",
  Buffer.from(
    "# Chain rule\nA composition's derivative multiplies its local derivatives.",
  ),
  lecture,
);
const citation = `[Lecture 1](/?course=${course}&view=sources&source=${source.id}&page=1)`;
const oldText =
  "The previously saved lesson remains available while another version is being generated.";
const finalText =
  "## Why the derivatives multiply\n\nA small input change first passes through the inner function. Its output change then becomes the outer function's input change. Multiplying these two local scale factors gives the derivative of the composition. For $f(u)=2u$ and $g(x)=3x$, the composed output is $6x$, so its derivative is $6$. " +
  citation;

function concept() {
  const cid = id();
  run(
    "INSERT INTO concepts(id,course_id,lecture_id,title,description,skills,created_at) VALUES(?,?,?,?,?,?,?)",
    cid,
    course,
    lecture,
    `Chain rule ${cid}`,
    "The derivative of a composition.",
    '["application"]',
    now(),
  );
  const page = all(
    "SELECT id FROM source_pages WHERE source_id=?",
    source.id,
  )[0];
  run("INSERT INTO concept_sources VALUES(?,?,?)", course, cid, page.id);
  saveLesson(course, cid, oldText, "Original test lesson");
  return cid;
}
const revisions = (cid: string) =>
  all(
    "SELECT * FROM concept_revisions WHERE course_id=? AND concept_id=?",
    course,
    cid,
  );
function fixture(body = finalText, beforeFinal?: () => void): TutorProvider {
  return {
    name: "test-only stream fixture",
    async *stream(request: ProviderRequest) {
      assert.equal(request.courseId, course);
      assert.equal(request.incremental, true);
      assert.equal(request.readOnlyTools, true);
      yield {
        type: "text",
        text: "A small input change first passes through the inner function.",
      };
      beforeFinal?.();
      yield { type: "text", text: body };
    },
  };
}

test("lesson previews arrive before completion and only the validated result becomes a revision", async () => {
  const cid = concept();
  const stream = streamLesson(course, cid, undefined, fixture());
  assert.equal((await stream.next()).value.type, "status");
  assert.equal((await stream.next()).value.type, "draft");
  assert.equal(owned("concepts", course, cid).lesson, oldText);
  assert.equal(revisions(cid).length, 1);
  const events = [];
  for await (const event of stream) events.push(event);
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(owned("concepts", course, cid).lesson, finalText);
  assert.equal(revisions(cid).length, 2);
  assert.equal(revisions(cid)[0].content, oldText);
});

test("stopping a streamed lesson preserves the original even if the provider ignores cancellation", async () => {
  const cid = concept();
  const abort = new AbortController();
  const stream = streamLesson(course, cid, abort.signal, fixture());
  await stream.next();
  await stream.next();
  abort.abort();
  await assert.rejects(stream.next(), { name: "AbortError" });
  assert.equal(owned("concepts", course, cid).lesson, oldText);
  assert.equal(revisions(cid).length, 1);
  // The stopped connection must also release the per-concept generation lock.
  const retry = streamLesson(course, cid, undefined, fixture());
  assert.equal((await retry.next()).value.type, "status");
  await retry.return(undefined);
});

test("invalid citations and figures never activate an unvalidated streamed draft", async () => {
  for (const invalid of [
    `${finalText}\n[Missing source](/?course=${course}&view=sources&source=${id()}&page=1)`,
    `${finalText}\n![Missing figure](/api/figure/${id()}?course=${course})`,
  ]) {
    const cid = concept();
    await assert.rejects(async () => {
      for await (const _ of streamLesson(
        course,
        cid,
        undefined,
        fixture(invalid),
      )) {
      }
    }, /not found in this course/);
    assert.equal(owned("concepts", course, cid).lesson, oldText);
    assert.equal(revisions(cid).length, 1);
  }
});

test("stream completion cannot overwrite a lesson edited during generation", async () => {
  const cid = concept();
  const edited =
    "A newer explanation deliberately saved by the learner during generation.";
  const engine = fixture(finalText, () =>
    saveLesson(course, cid, edited, "User revision"),
  );
  await assert.rejects(async () => {
    for await (const _ of streamLesson(course, cid, undefined, engine)) {
    }
  }, /changed while this draft/);
  assert.equal(owned("concepts", course, cid).lesson, edited);
  assert.equal(revisions(cid).length, 2);
});

test("duplicate lesson requests are rejected and course ownership is checked before provider access", async () => {
  const cid = concept();
  const stream = streamLesson(course, cid, undefined, fixture());
  await stream.next();
  const duplicate = streamLesson(course, cid, undefined, fixture());
  await assert.rejects(duplicate.next(), /already has a lesson/);
  await stream.return(undefined);
  const crossCourse = streamLesson(otherCourse, cid, undefined, fixture());
  await assert.rejects(crossCourse.next(), /not found in this course/);
  assert.equal(revisions(cid).length, 1);
});

test("provider failure after partial output cannot create a saved lesson revision", async () => {
  const cid = concept();
  const engine: TutorProvider = {
    name: "test-only failure fixture",
    async *stream() {
      yield { type: "text", text: "A partially written explanation." };
      throw new Error("Provider connection failed");
    },
  };
  await assert.rejects(async () => {
    for await (const _ of streamLesson(course, cid, undefined, engine)) {
    }
  }, /Provider connection failed/);
  assert.equal(owned("concepts", course, cid).lesson, oldText);
  assert.equal(revisions(cid).length, 1);
});
