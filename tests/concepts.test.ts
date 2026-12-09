import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "studygraph-grouping-"));
process.env.STUDYGRAPH_DATA_DIR = temp;
const {
  all,
  id,
  now,
  one,
  run,
  sqlite,
  setPreference,
  preference,
  resolveConceptId,
} = await import("../lib/db");
const { createCourse, createConversation, getConcept, saveLesson } =
  await import("../lib/store");
const { consolidateConcepts } = await import("../lib/concepts/consolidate");
const { lectureInventorySchema, acceptInventory, regroupInventory } =
  await import("../lib/tutor/generation");
const { ingestBuffer } = await import("../lib/ingest");
const course = createCourse({ title: "Grouping test" });
const other = createCourse({ title: "Other course" });
const lecture = id();
run("INSERT INTO lectures VALUES(?,?,?,?)", lecture, course, "Full lecture", 0);
const ids = Array.from({ length: 10 }, () => id());
ids.forEach((cid, position) =>
  run(
    "INSERT INTO concepts(id,course_id,lecture_id,title,description,skills,created_at,position) VALUES(?,?,?,?,?,?,?,?)",
    cid,
    course,
    lecture,
    `Topic ${position}`,
    "Original description",
    '["application"]',
    now(),
    position,
  ),
);
const source = await ingestBuffer(
  course,
  "grouping.md",
  Buffer.from(
    "# Grouping\nAll original source coverage must remain available.",
  ),
  lecture,
);
const page = one("SELECT * FROM source_pages WHERE source_id=?", source.id)!;
for (const cid of ids)
  run("INSERT INTO concept_sources VALUES(?,?,?)", course, cid, page.id);
const group = (members: string[], index: number) => ({
  id: members[0],
  title: `Study concept ${index}`,
  description: "A coherent argument with its related subtopics.",
  memberIds: members,
});
const groups = [
  group([ids[0]], 0),
  group(ids.slice(1, 4), 1),
  ...ids.slice(4).map((cid, index) => group([cid], index + 2)),
];

test("consolidation rejects incomplete, duplicate and foreign lecture members without changing data", () => {
  assert.throws(
    () => consolidateConcepts(course, lecture, groups.slice(1)),
    /partition/,
  );
  assert.throws(
    () =>
      consolidateConcepts(course, lecture, [
        { ...groups[0], memberIds: [ids[0], ids[1]] },
        ...groups.slice(1),
      ]),
    /partition/,
  );
  assert.throws(() => consolidateConcepts(other, lecture, groups), /not found/);
  assert.equal(
    all("SELECT id FROM concepts WHERE lecture_id=?", lecture).length,
    10,
  );
});

test("assessed scope cannot be broadened or retired, and guards roll back atomically", () => {
  run(
    "INSERT INTO mastery_history VALUES(?,?,?,?,?)",
    id(),
    course,
    ids[2],
    "{}",
    now(),
  );
  assert.throws(
    () => consolidateConcepts(course, lecture, groups),
    /original identity and scope/,
  );
  assert.equal(
    all("SELECT id FROM concepts WHERE lecture_id=?", lecture).length,
    10,
  );
  run("DELETE FROM mastery_history WHERE concept_id=?", ids[2]);
});

test("grouping preserves lessons, notes, conversations, original coverage, graph connections and old links", () => {
  saveLesson(
    course,
    ids[2],
    "A saved explanation that must remain available.",
    "User revision",
  );
  const conversation = createConversation(
    course,
    "Prior thread",
    ids[2],
    lecture,
  );
  run(
    "INSERT INTO notes VALUES(?,?,?,?,?,?)",
    id(),
    course,
    ids[3],
    "My annotation",
    "note",
    now(),
  );
  run(
    "INSERT INTO concept_edges VALUES(?,?,?,?,?,?,?)",
    id(),
    course,
    ids[2],
    ids[3],
    "Used by",
    "An internal connection becomes a subtopic.",
    0,
  );
  run(
    "INSERT INTO concept_edges VALUES(?,?,?,?,?,?,?)",
    id(),
    course,
    ids[3],
    ids[4],
    "Prerequisite of",
    "The grouped topic supports this later topic.",
    0,
  );
  setPreference("bookmarks", [ids[2], ids[3]]);
  setPreference("navigation", {
    course,
    lecture,
    concept: ids[2],
    view: "concept",
  });
  setPreference(`recent:${course}`, { concept: ids[3], at: now() });
  const protectedHistory = id();
  run(
    "INSERT INTO mastery_history VALUES(?,?,?,?,?)",
    protectedHistory,
    course,
    ids[0],
    "{}",
    now(),
  );
  const protectedBefore = one("SELECT * FROM concepts WHERE id=?", ids[0]);
  const result = consolidateConcepts(course, lecture, groups);
  assert.deepEqual([result.before, result.after], [10, 8]);
  assert.deepEqual(
    one("SELECT * FROM concepts WHERE id=?", ids[0]),
    protectedBefore,
  );
  assert.equal(
    one("SELECT concept_id FROM conversations WHERE id=?", conversation)!
      .concept_id,
    ids[1],
  );
  assert.equal(
    one("SELECT concept_id FROM notes WHERE course_id=?", course)!.concept_id,
    ids[1],
  );
  assert.equal(
    one("SELECT concept_id FROM concept_revisions WHERE course_id=?", course)!
      .concept_id,
    ids[1],
  );
  assert.match(getConcept(course, ids[2]).lesson || "", /saved explanation/);
  assert.equal(getConcept(course, ids[2]).id, ids[1]);
  assert.throws(() => getConcept(other, ids[2]), /not found/);
  assert.equal(resolveConceptId(other, ids[2]), ids[2]);
  assert.equal(
    all("SELECT * FROM concept_sources WHERE course_id=?", course).length,
    8,
  );
  assert.equal(
    all("SELECT * FROM concept_edges WHERE course_id=?", course).length,
    1,
  );
  assert.equal(
    one("SELECT from_id FROM concept_edges WHERE course_id=?", course)!.from_id,
    ids[1],
  );
  assert.deepEqual(preference("bookmarks"), [ids[1]]);
  assert.equal(preference("navigation").concept, ids[1]);
  assert.equal(preference(`recent:${course}`).concept, ids[1]);
  assert.equal(
    JSON.parse(
      one("SELECT original FROM concept_aliases WHERE id=?", ids[2])!.original,
    ).concept.title,
    "Topic 2",
  );
  assert.equal(
    one("SELECT id FROM mastery_history WHERE id=?", protectedHistory)!.id,
    protectedHistory,
  );
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
});

test("future lecture inventories enforce eight concepts, including stale proposals that would expand an existing lecture", () => {
  const candidate = {
    title: "New concept",
    description: "A substantive study topic",
    alternativeNames: [],
    objectives: ["Explain its argument"],
    skills: ["application"],
    pageIds: [page.id],
  };
  assert.equal(
    lectureInventorySchema.safeParse({
      concepts: Array.from({ length: 9 }, () => candidate),
      relationships: [],
    }).success,
    false,
  );
  assert.throws(
    () =>
      acceptInventory(course, lecture, {
        concepts: [candidate],
        relationships: [],
      }),
    /exceed 8/,
  );
  assert.equal(
    all("SELECT id FROM concepts WHERE lecture_id=?", lecture).length,
    8,
  );
});

test("batch consolidation preserves all candidate page citations and skill coverage and rejects omitted or repeated topics", () => {
  const first = {
    title: "Local derivatives",
    description: "Differentiate individual operations",
    alternativeNames: [],
    objectives: ["Calculate local gradients"],
    skills: ["application" as const],
    pageIds: [id()],
  };
  const second = {
    ...first,
    title: "Chain rule",
    skills: ["derivation" as const],
    pageIds: [id()],
  };
  const candidates = { concepts: [first, second], relationships: [] };
  const proposal = {
    concepts: [
      {
        ...first,
        title: "Backpropagation",
        memberTitles: [first.title, second.title],
      },
    ],
    relationships: [],
  };
  const grouped = regroupInventory(candidates, proposal);
  assert.deepEqual(grouped.concepts[0].pageIds, [
    ...first.pageIds,
    ...second.pageIds,
  ]);
  assert.deepEqual(grouped.concepts[0].skills, ["application", "derivation"]);
  assert.throws(
    () =>
      regroupInventory(candidates, {
        ...proposal,
        concepts: [{ ...proposal.concepts[0], memberTitles: [first.title] }],
      }),
    /preserve every/,
  );
  assert.throws(
    () =>
      regroupInventory(candidates, {
        ...proposal,
        concepts: [
          { ...proposal.concepts[0], memberTitles: [first.title, first.title] },
        ],
      }),
    /preserve every/,
  );
});
test.after(() => {
  sqlite.close();
  fs.rmSync(temp, { recursive: true, force: true });
});
