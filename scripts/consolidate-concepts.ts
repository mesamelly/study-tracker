import fs from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { z } from "zod";
import { all, one, root, safeFile, sqlite } from "../lib/db";
import { consolidateConcepts } from "../lib/concepts/consolidate";
import {
  extractionVersion,
  lectureInventorySchema,
} from "../lib/tutor/generation";
import { inventoryBatches } from "../lib/retrieval/source-text";
import { progressMarkdown } from "../lib/store";

// Explicit plans retain survivor IDs. Assessment-bearing topics must stay singleton.
const plan = z.object({
  courseId: z.string().uuid(),
  lectures: z.array(
    z.object({
      lectureId: z.string().uuid(),
      groups: z.array(
        z.object({
          id: z.string().uuid(),
          title: z.string(),
          description: z.string(),
          memberIds: z.array(z.string().uuid()),
        }),
      ),
    }),
  ),
});
const filename = process.argv[2];
if (!filename)
  throw new Error(
    "Usage: node --import tsx scripts/consolidate-concepts.ts PLAN.json",
  );
const input = plan.parse(JSON.parse(await fs.readFile(filename, "utf8")));
const immutableTables = [
  "questions",
  "question_concepts",
  "assessment_sessions",
  "attempts",
  "assessment_evidence",
  "grading_reviews",
  "mastery_history",
  "misconceptions",
  "misconception_evidence",
  "review_schedule",
];
const fingerprint = () =>
  JSON.stringify(
    immutableTables.map((table) =>
      all(`SELECT * FROM ${table} ORDER BY rowid`),
    ),
  );
const before = fingerprint();
const coverage = input.lectures.map(({ lectureId }) =>
  all(
    "SELECT DISTINCT cs.page_id FROM concept_sources cs JOIN concepts c ON c.id=cs.concept_id WHERE c.course_id=? AND c.lecture_id=? ORDER BY cs.page_id",
    input.courseId,
    lectureId,
  ),
);
const backupDir = path.join(root, "data", "backups");
await fs.mkdir(backupDir, { recursive: true });
const backup = path.join(backupDir, `before-grouping-${Date.now()}.db`);
await sqlite.backup(backup);
const result = sqlite.transaction(() => {
  const result = input.lectures.map(({ lectureId, groups }) => ({
    lectureId,
    ...consolidateConcepts(input.courseId, lectureId, groups),
  }));
  assert.equal(
    fingerprint(),
    before,
    "Assessment records must remain unchanged",
  );
  input.lectures.forEach(({ lectureId }, index) =>
    assert.deepEqual(
      all(
        "SELECT DISTINCT cs.page_id FROM concept_sources cs JOIN concepts c ON c.id=cs.concept_id WHERE c.course_id=? AND c.lecture_id=? ORDER BY cs.page_id",
        input.courseId,
        lectureId,
      ),
      coverage[index],
      "Original source coverage must be preserved",
    ),
  );
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
  return result;
})();

// Reopening extraction shows this curated inventory immediately, with no model call.
for (const { lectureId } of input.lectures) {
  const lecture = one(
    "SELECT title FROM lectures WHERE id=? AND course_id=?",
    lectureId,
    input.courseId,
  )!;
  const pages = all(
    "SELECT p.*,s.name FROM source_pages p JOIN sources s ON s.id=p.source_id WHERE p.course_id=? AND s.lecture_id=? AND s.kind<>? ORDER BY s.name,p.page",
    input.courseId,
    lectureId,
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
  const hash = createHash("sha256")
    .update(
      JSON.stringify({
        version: extractionVersion,
        lecture: lecture.title,
        packets,
      }),
    )
    .digest("hex");
  const concepts = all(
    "SELECT * FROM concepts WHERE course_id=? AND lecture_id=? ORDER BY position",
    input.courseId,
    lectureId,
  );
  const inventory = lectureInventorySchema.parse({
    concepts: concepts.map((concept) => ({
      title: concept.title,
      description: concept.description.split("\n\nLearning objectives:")[0],
      alternativeNames: all(
        "SELECT original FROM concept_aliases WHERE course_id=? AND target_id=?",
        input.courseId,
        concept.id,
      ).map((alias) => JSON.parse(alias.original).concept.title),
      objectives:
        concept.description
          .split("Learning objectives: ")[1]
          ?.split("\n")[0]
          .split("; ") || [],
      skills: JSON.parse(concept.skills),
      pageIds: all(
        "SELECT page_id FROM concept_sources WHERE course_id=? AND concept_id=? ORDER BY page_id",
        input.courseId,
        concept.id,
      ).map((p) => p.page_id),
    })),
    relationships: all(
      "SELECT e.*,a.title AS fromTitle,b.title AS toTitle FROM concept_edges e JOIN concepts a ON a.id=e.from_id JOIN concepts b ON b.id=e.to_id WHERE e.course_id=? AND a.lecture_id=? AND b.lecture_id=?",
      input.courseId,
      lectureId,
      lectureId,
    ).map((edge) => ({
      fromTitle: edge.fromTitle,
      toTitle: edge.toTitle,
      type: edge.type,
      explanation: edge.explanation,
      supplementary: !!edge.supplementary,
    })),
  });
  const directory = safeFile(
    path.join(input.courseId, "cache", "concept-extraction"),
  );
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(
    path.join(directory, `${lectureId}-${hash}-complete.json`),
    JSON.stringify(inventory),
  );
}
progressMarkdown(input.courseId);
console.log(JSON.stringify({ backup, result }, null, 2));
