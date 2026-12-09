import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { estimateMastery, evidenceWeight } from "../lib/mastery/estimator";
import {
  scheduleReview,
  misconceptionTransition,
} from "../lib/review/scheduler";
import type { Evidence, Skill } from "../lib/types";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "studygraph-test-"));
process.env.STUDYGRAPH_DATA_DIR = temp;
const { all, id, now, one, owned, run, sqlite } = await import("../lib/db");
const {
  createCourse,
  createConversation,
  getConcept,
  saveLesson,
  exportCourse,
} = await import("../lib/store");
const {
  saveQuestion,
  createAssessment,
  publicSession,
  expose,
  submitAnswer,
  deterministicGrade,
  validateQuestion,
} = await import("../lib/assessment/engine");
const { ingestBuffer } = await import("../lib/ingest");
const { searchSources, validateCitations } = await import("../lib/retrieval");
const { learningText, inventoryBatches } =
  await import("../lib/retrieval/source-text");
const { mergeInventories, extractConcepts } =
  await import("../lib/tutor/generation");
const a = createCourse({ title: "Test course A" }),
  b = createCourse({ title: "Test course B" });
const la = id(),
  lb = id(),
  ca = id(),
  cb = id();
run("INSERT INTO lectures VALUES(?,?,?,?)", la, a, "Lecture 1", 1);
run("INSERT INTO lectures VALUES(?,?,?,?)", lb, b, "Lecture 1", 1);
for (const [c, course, lecture] of [
  [ca, a, la],
  [cb, b, lb],
])
  run(
    "INSERT INTO concepts(id,course_id,lecture_id,title,description,skills,created_at) VALUES(?,?,?,?,?,?,?)",
    c,
    course,
    lecture,
    "Chain rule",
    "A test concept",
    JSON.stringify(["recall", "application"]),
    now(),
  );
const source = await ingestBuffer(
  a,
  "lecture-1.md",
  Buffer.from("# Chain rule\nThe derivative of f(g(x)) uses the chain rule."),
  la,
);
const page = one("SELECT * FROM source_pages WHERE source_id=?", source.id)!;
const citation = `[Lecture 1, page 1](/?course=${a}&view=sources&source=${source.id}&page=1)`;
function question(overrides: Record<string, unknown> = {}) {
  return {
    prompt: "Select the two correct statements about the chain rule.",
    conceptIds: [ca],
    format: "multi_select",
    difficulty: "medium",
    family: id(),
    options: ["Correct A", "Correct B", "Incorrect"],
    solution:
      "The first two statements are correct; multiply the appropriate local derivatives.",
    rubric: [
      {
        id: "apply",
        description: "Identify valid derivative composition",
        points: 4,
        conceptId: ca,
        skill: "application",
      },
    ],
    hints: ["Think about local derivatives."],
    citations: [citation],
    numericAnswer: null,
    tolerance: null,
    unit: null,
    correctOptions: [0, 1],
    ...overrides,
  };
}
function ev(overrides: Partial<Evidence> = {}): Evidence {
  return {
    skill: "application",
    correctness: 1,
    weight: 1,
    independent: 1,
    difficulty: "medium",
    family: id(),
    created_at: now(),
    attempt_id: id(),
    ...overrides,
  };
}
test("equation-editor payloads are excluded without losing mathematical text", () => {
  const original =
    'Chain rule: df/dx = W^T g.\n<latexit sha1_base64="abc">ENCODED\nPAYLOAD</latexit>\nAssume x is a column vector.\n<LaTeXiT>OTHER</LaTeXiT>\nBoundary case: x = 0.';
  const cleaned = learningText(original);
  assert.ok(cleaned.includes("df/dx = W^T g"));
  assert.ok(cleaned.includes("Assume x is a column vector"));
  assert.ok(cleaned.includes("Boundary case: x = 0"));
  assert.ok(!cleaned.includes("ENCODED"));
  assert.ok(!cleaned.includes("OTHER"));
  assert.ok(original.includes("ENCODED"));
});
test("bounded source batches retain the full ending of long transcripts and all citations", () => {
  const transcript =
    "Opening explanation\n" +
    "A later mathematical assumption.\n".repeat(10000) +
    "FINAL CAVEAT: independence is required.";
  const batches = inventoryBatches([
    { pageId: page.id, page: 1, name: "transcript.txt", text: transcript },
    {
      pageId: "second-page",
      page: 2,
      name: "slides.pdf",
      text: String.fromCharCode(0).repeat(100000),
    },
  ]);
  assert.ok(batches.length > 1);
  assert.ok(batches.every((batch) => JSON.stringify(batch).length <= 160000));
  const fragments = batches
    .flat()
    .filter((fragment) => fragment.pageId === page.id);
  assert.equal(fragments.map((fragment) => fragment.text).join(""), transcript);
  assert.ok(fragments.every((fragment) => fragment.page === 1));
  assert.ok(
    batches.flat().some((fragment) => fragment.pageId === "second-page"),
  );
});
test("batch merging preserves skill coverage, page evidence, and canonical relationship names", () => {
  const first = {
    title: "Backpropagation",
    description: "Compute gradients by the chain rule.",
    alternativeNames: ["Backprop"],
    objectives: ["Explain the reverse pass"],
    skills: ["recall" as const],
    pageIds: [page.id],
  };
  const second = {
    ...first,
    title: "Backprop",
    alternativeNames: ["Backpropagation"],
    skills: ["application" as const],
    pageIds: [id()],
    objectives: ["Calculate an affine gradient"],
  };
  const next = {
    ...first,
    title: "Gradient descent",
    alternativeNames: [],
    pageIds: [id()],
  };
  const merged = mergeInventories([
    { concepts: [first], relationships: [] },
    {
      concepts: [second, next],
      relationships: [
        {
          fromTitle: "Backprop",
          toTitle: "Gradient descent",
          type: "Used by",
          explanation:
            "Gradient descent uses gradients computed by backpropagation.",
          supplementary: false,
        },
      ],
    },
  ]);
  assert.equal(merged.concepts.length, 2);
  assert.deepEqual(merged.concepts[0].skills, ["recall", "application"]);
  assert.equal(merged.concepts[0].pageIds.length, 2);
  assert.equal(merged.concepts[0].objectives.length, 2);
  assert.equal(merged.relationships[0].fromTitle, "Backpropagation");
  assert.equal(first.pageIds.length, 1);
});
test("saved extractions reopen without AI generation, stay course scoped, and do not change mastery", async () => {
  const { createHash } = await import("node:crypto");
  const pages = all(
    "SELECT p.*,s.name FROM source_pages p JOIN sources s ON s.id=p.source_id WHERE p.course_id=? AND s.lecture_id=? AND s.kind<>? ORDER BY s.name,p.page",
    a,
    la,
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
    .update(JSON.stringify({ version: 3, lecture: "Lecture 1", packets }))
    .digest("hex");
  const directory = path.join(
    temp,
    "workspace",
    a,
    "cache",
    "concept-extraction",
  );
  fs.mkdirSync(directory, { recursive: true });
  const draft = {
    concepts: [
      {
        title: "Chain rule",
        description: "Differentiate a composition using its local derivatives.",
        alternativeNames: [],
        objectives: ["Explain composition"],
        skills: ["recall"],
        pageIds: [page.id],
      },
    ],
    relationships: [],
  };
  fs.writeFileSync(
    path.join(directory, `${la}-${fingerprint}-complete.json`),
    JSON.stringify(draft),
  );
  const progress: string[] = [];
  const count = one(
    "SELECT COUNT(*) AS n FROM concepts WHERE course_id=?",
    a,
  )!.n;
  const result = await extractConcepts(a, la, undefined, {
    onProgress: (event) => progress.push(event.message),
  });
  assert.deepEqual(result, draft);
  assert.ok(
    progress.some((message) => message.includes("Loaded saved extraction")),
  );
  assert.equal(
    one("SELECT COUNT(*) AS n FROM concepts WHERE course_id=?", a)!.n,
    count,
  );
  assert.equal(getConcept(a, ca).mastery.estimate, null);
  await assert.rejects(extractConcepts(b, la), /not found in this course/);
  // A valid saved batch resumes even when the final draft contains a bad citation.
  fs.writeFileSync(
    path.join(directory, `${la}-${fingerprint}-0.json`),
    JSON.stringify(draft),
  );
  fs.writeFileSync(
    path.join(directory, `${la}-${fingerprint}-complete.json`),
    JSON.stringify({
      ...draft,
      concepts: [{ ...draft.concepts[0], pageIds: [id()] }],
    }),
  );
  const resumed = await extractConcepts(a, la, undefined, {
    onProgress: (event) => progress.push(event.message),
  });
  assert.deepEqual(resumed, draft);
  assert.ok(
    progress.some((message) => message.includes("Loaded saved source batch")),
  );
});
test("unassessed concepts do not display the prior as observed mastery", () => {
  const m = estimateMastery([], ["recall", "application"]);
  assert.equal(m.estimate, null);
  assert.equal(m.state, "Not assessed");
  assert.equal(m.skills[0].estimate, null);
});
test("reading changes introduction state without increasing mastery", () => {
  run("UPDATE concepts SET introduced=1 WHERE id=?", ca);
  assert.equal(getConcept(a, ca).mastery.state, "Introduced");
  assert.equal(getConcept(a, ca).mastery.estimate, null);
});
test("weighted partial credit matches the stated estimator", () => {
  const date = new Date("2026-12-08T00:00:00Z");
  const m = estimateMastery(
    [ev({ correctness: 0.5, weight: 2, created_at: date.toISOString() })],
    ["application"],
    false,
    0,
    undefined,
    date,
  );
  assert.equal(m.estimate, 50);
  assert.equal(m.skills[0].strength, 2);
});
test("assistance and repeated questions have explicit evidence weights", () => {
  assert.equal(
    evidenceWeight({ difficulty: "medium", format: "free_response", hints: 1 }),
    0.5,
  );
  assert.equal(
    evidenceWeight({
      difficulty: "medium",
      format: "free_response",
      repeated: true,
    }),
    0.25,
  );
  assert.equal(
    evidenceWeight({
      difficulty: "hard",
      format: "derivation",
      solutionViewed: true,
    }),
    0,
  );
  assert.equal(
    evidenceWeight({ difficulty: "easy", format: "true_false" }),
    0.3,
  );
});
test("a single correct answer cannot establish mastery", () => {
  assert.equal(
    estimateMastery([ev({ weight: 20, difficulty: "hard" })], ["application"])
      .state,
    "Developing",
  );
});
test("mastery requires diverse independent questions and all essential skills", () => {
  const evidence: Evidence[] = [];
  for (const skill of ["recall", "application"] as Skill[])
    for (let i = 0; i < 4; i++)
      evidence.push(ev({ skill, weight: 1.5, difficulty: "hard" }));
  assert.equal(
    estimateMastery(evidence, ["recall", "application"]).state,
    "Mastered",
  );
  assert.notEqual(
    estimateMastery(evidence, ["recall", "application", "conceptual"]).state,
    "Mastered",
  );
  assert.notEqual(
    estimateMastery(evidence, ["recall", "application"], false, 1).state,
    "Mastered",
  );
});
test("non-applicable dimensions are excluded from estimates", () => {
  const m = estimateMastery([ev()], ["application"]);
  assert.equal(m.skills.length, 1);
  assert.equal(m.skills[0].skill, "application");
});
test("multi-select grading awards deterministic partial credit", () => {
  const qid = saveQuestion(a, question());
  const q = owned("questions", a, qid);
  const grade = deterministicGrade(q, "[0]")!;
  assert.equal(grade.score, 2);
  assert.equal(grade.total, 4);
  assert.equal(deterministicGrade(q, "[0,1,2]")!.score, 2);
});
test("numeric grading respects tolerance and unit validation", () => {
  const qid = saveQuestion(
    a,
    question({
      format: "numerical",
      prompt: "Compute the gradient magnitude in meters.",
      numericAnswer: 2,
      tolerance: 0.01,
      unit: "m",
      correctOptions: [],
      options: [],
    }),
  );
  const q = owned("questions", a, qid);
  assert.equal(deterministicGrade(q, "2.005 m")!.score, 4);
  assert.equal(deterministicGrade(q, "2.1 m")!.score, 0);
  assert.throws(() => deterministicGrade(q, "2 cm"), /units/);
});
test("solutions and answer keys are absent from initial assessment payloads", () => {
  const qid = saveQuestion(a, question());
  const sid = createAssessment(a, [qid]);
  const payload = publicSession(a, sid);
  assert.equal(payload.questions[0].solution, null);
  assert.equal("correct_options" in payload.questions[0], false);
  assert.equal("rubric" in payload.questions[0], false);
  assert.equal(payload.questions[0].hints.length, 0);
});
test("attempt submission is idempotent and hints reduce immutable evidence", async () => {
  const qid = saveQuestion(a, question());
  const sid = createAssessment(a, [qid]);
  expose(a, sid, qid, "hint");
  await submitAnswer(a, sid, qid, "[0,1]");
  await submitAnswer(a, sid, qid, "[2]");
  assert.equal(
    one("SELECT count(*) n FROM attempts WHERE session_id=?", sid)!.n,
    1,
  );
  assert.equal(
    one(
      "SELECT count(*) n FROM assessment_evidence e JOIN attempts a ON e.attempt_id=a.id WHERE a.session_id=?",
      sid,
    )!.n,
    1,
  );
  const e = one(
    "SELECT e.* FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id WHERE a.session_id=?",
    sid,
  )!;
  assert.equal(e.weight, 0.375);
  assert.equal(e.independent, 0);
});
test("solution exposure gives zero evidence and exams disallow early reveals", async () => {
  const qid = saveQuestion(a, question());
  const sid = createAssessment(a, [qid]);
  expose(a, sid, qid, "solution");
  await submitAnswer(a, sid, qid, "[0,1]");
  assert.equal(
    one(
      "SELECT e.weight FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id WHERE a.session_id=?",
      sid,
    )!.weight,
    0,
  );
  const exam = createAssessment(a, [qid], "exam");
  assert.throws(() => expose(a, exam, qid, "hint"), /unavailable/);
});
test("repeated family attempts retain errors and reduce later evidence", async () => {
  const input = question();
  const qid = saveQuestion(a, input);
  const first = createAssessment(a, [qid]);
  await submitAnswer(a, first, qid, "[2]");
  const qid2 = saveQuestion(a, {
    ...input,
    prompt: "Select correct statements in a revised example.",
  });
  const second = createAssessment(a, [qid2]);
  await submitAnswer(a, second, qid2, "[0,1]");
  const records = all(
    "SELECT e.* FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id WHERE a.session_id IN (?,?) ORDER BY e.created_at",
    first,
    second,
  );
  assert.equal(records[0].correctness, 0);
  assert.equal(records[1].weight, 0.1875);
});
test("course ownership and foreign keys prevent cross-course associations", () => {
  assert.throws(() => owned("concepts", b, ca), /not found/);
  assert.throws(
    () => run("INSERT INTO concept_sources VALUES(?,?,?)", b, cb, page.id),
    /FOREIGN KEY/,
  );
  assert.throws(() => validateQuestion(b, question()), /not found/);
  assert.equal(searchSources(b, "chain rule").length, 0);
  assert.equal(searchSources(a, "chain rule")[0].source_id, source.id);
});
test("citations preserve source and exact original page", () => {
  assert.equal(validateCitations(a, citation), citation);
  assert.throws(() => validateCitations(b, citation), /not found/);
  assert.throws(
    () => validateCitations(a, citation.replace("page=1", "page=2")),
    /unavailable/,
  );
});
test("incremental ingestion does not duplicate documents or overwrite notes", async () => {
  const duplicate = await ingestBuffer(
    a,
    "renamed.md",
    Buffer.from("# Chain rule\nThe derivative of f(g(x)) uses the chain rule."),
    la,
  );
  assert.equal(duplicate.id, source.id);
  assert.equal(duplicate.duplicate, true);
  saveLesson(a, ca, "## Intuition\nA user-authored explanation.", "User");
  await ingestBuffer(
    a,
    "lecture-2.md",
    Buffer.from("Additional course material."),
    la,
  );
  assert.equal(
    owned("concepts", a, ca).lesson,
    "## Intuition\nA user-authored explanation.",
  );
});
test("conversation history and provider IDs survive process restarts", () => {
  const cid = createConversation(a, "Persistent conversation", ca);
  run(
    "UPDATE conversations SET provider_session_id=? WHERE id=?",
    "test-provider-session",
    cid,
  );
  run(
    "INSERT INTO messages(id,course_id,conversation_id,role,content,status,created_at) VALUES(?,?,?,?,?,?,?)",
    id(),
    a,
    cid,
    "user",
    "Why does the chain rule multiply?",
    "complete",
    now(),
  );
  const code = `import {one} from './lib/db/index.ts'; console.log(JSON.stringify(one('SELECT c.provider_session_id,m.content FROM conversations c JOIN messages m ON m.conversation_id=c.id WHERE c.id=?','${cid}')))`;
  const child = spawnSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", code],
    { cwd: process.cwd(), env: process.env, encoding: "utf8" },
  );
  assert.equal(child.status, 0, child.stderr);
  const saved = JSON.parse(child.stdout);
  assert.equal(saved.provider_session_id, "test-provider-session");
  assert.match(saved.content, /chain rule/);
});
test("misconceptions cannot resolve from explanation alone", () => {
  assert.equal(misconceptionTransition("Identified", "address"), "Addressed");
  assert.equal(
    misconceptionTransition("Addressed", "resolve", false),
    "Addressed",
  );
  assert.equal(
    misconceptionTransition("Retested", "resolve", true),
    "Resolved",
  );
  assert.equal(misconceptionTransition("Resolved", "reopen"), "Identified");
});
test("review scheduling preserves independent historical accomplishments", () => {
  const date = new Date("2026-12-08T00:00:00Z");
  assert.equal(
    scheduleReview(undefined, 1, true, date)!.nextReview,
    "2026-12-10T00:00:00.000Z",
  );
  assert.equal(scheduleReview(2, 1, true, date)!.intervalDays, 4);
  assert.equal(scheduleReview(2, 0.5, true, date), null);
  assert.equal(scheduleReview(2, 1, false, date), null);
});
test("portable export contains real course-owned state only", () => {
  const exported = exportCourse(a) as any;
  assert.equal(exported.course.id, a);
  assert.ok(exported.messages.length);
  assert.ok(exported.concepts.every((c: any) => c.course_id === a));
});
test("safe numerical equivalents obey precedence and reject code", async () => {
  const { numericalValue } = await import("../lib/assessment/numeric");
  assert.equal(numericalValue("1/2"), 0.5);
  assert.equal(numericalValue("-2^2"), -4);
  assert.equal(numericalValue("(-2)^2"), 4);
  assert.equal(numericalValue("2^-2"), 0.25);
  assert.throws(() => numericalValue("process.exit()"));
});
test("grading corrections preserve original attempts and update deterministic evidence", async () => {
  const qid = saveQuestion(a, question());
  const sid = createAssessment(a, [qid]);
  await submitAnswer(a, sid, qid, "[2]");
  const attempt = one("SELECT * FROM attempts WHERE session_id=?", sid)!;
  const original = attempt.grade;
  const corrected = JSON.parse(original);
  corrected.criteria[0].earned = 4;
  corrected.score = 4;
  const before = getConcept(a, ca).mastery.estimate!;
  run(
    "INSERT INTO grading_reviews VALUES(?,?,?,?,?,?)",
    id(),
    a,
    attempt.id,
    "The original grading missed a correct argument.",
    JSON.stringify(corrected),
    now(),
  );
  assert.equal(
    one("SELECT grade FROM attempts WHERE id=?", attempt.id)!.grade,
    original,
  );
  assert.ok(getConcept(a, ca).mastery.estimate! > before);
  assert.equal(publicSession(a, sid).questions[0].feedback.score, 4);
});
test("misconception evidence cannot cross course boundaries", () => {
  const mid = id();
  run(
    "INSERT INTO misconceptions VALUES(?,?,?,?,?,?,?,?,?,?)",
    mid,
    b,
    cb,
    "Test misconception",
    "conceptual",
    "Revisit the source",
    "Identified",
    1,
    now(),
    now(),
  );
  const attempt = one("SELECT id FROM attempts WHERE course_id=?", a)!;
  assert.throws(
    () =>
      run(
        "INSERT INTO misconception_evidence VALUES(?,?,?,?)",
        a,
        mid,
        attempt.id,
        "support",
      ),
    /FOREIGN KEY/,
  );
});
test("long transcript retrieval includes relevant later passages rather than only its beginning", async () => {
  const { sourceContext } = await import("../lib/retrieval");
  await ingestBuffer(
    a,
    "long-transcript.txt",
    Buffer.from(
      "Background introduction. ".repeat(2500) +
        "Spectral descent uses the operator norm to constrain the update.",
    ),
    la,
  );
  const context = sourceContext(a, "Spectral descent");
  assert.ok(context.some((p) => p.text.includes("operator norm")));
});
test("solution exposure carries across sessions and cannot become independent evidence", async () => {
  const qid = saveQuestion(a, question());
  const first = createAssessment(a, [qid]);
  await submitAnswer(a, first, qid, "[2]");
  const second = createAssessment(a, [qid]);
  await submitAnswer(a, second, qid, "[0,1]");
  const evidence = one(
    "SELECT e.* FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id WHERE a.session_id=?",
    second,
  )!;
  assert.equal(evidence.weight, 0);
  assert.equal(evidence.independent, 0);
  assert.equal(
    one("SELECT answer FROM attempts WHERE session_id=?", first)!.answer,
    "[2]",
  );
});
test("folder imports keep repeated filenames associated with their own lecture", async () => {
  const { importPath } = await import("../lib/ingest");
  const folder = path.join(temp, "folder-fixture");
  for (const n of [3, 4]) {
    fs.mkdirSync(path.join(folder, `Lecture ${n}`), { recursive: true });
    fs.writeFileSync(
      path.join(folder, `Lecture ${n}`, "slides.md"),
      `# Unique source for lecture ${n}`,
    );
    fs.writeFileSync(
      path.join(folder, `Lecture ${n}`, "transcript.txt"),
      `Unique transcript for lecture ${n}`,
    );
  }
  await importPath(b, folder);
  for (const n of [3, 4]) {
    const lecture = one(
      "SELECT id FROM lectures WHERE course_id=? AND title=?",
      b,
      `Lecture ${n}`,
    )!;
    assert.ok(lecture);
    const sources = all(
      "SELECT name FROM sources WHERE lecture_id=?",
      lecture.id,
    );
    assert.equal(sources.length, 2);
    assert.deepEqual(sources.map((s) => s.name).sort(), [
      "slides.md",
      "transcript.txt",
    ]);
  }
});
test("accepted concept inventories can connect prerequisites across lectures in one course", async () => {
  const { acceptInventory } = await import("../lib/tutor/generation");
  const lecture = id();
  run(
    "INSERT INTO lectures VALUES(?,?,?,?)",
    lecture,
    a,
    "Lecture 2: Composition",
    2,
  );
  const source = await ingestBuffer(
    a,
    "composition.md",
    Buffer.from(
      "Composed gradients apply the chain rule through each local transformation.",
    ),
    lecture,
  );
  const page = one("SELECT id FROM source_pages WHERE source_id=?", source.id)!;
  acceptInventory(a, lecture, {
    concepts: [
      {
        title: "Gradient composition",
        description:
          "Apply local derivatives through successive transformations.",
        alternativeNames: [],
        objectives: ["Compose local derivatives"],
        skills: ["application"],
        pageIds: [page.id],
      },
    ],
    relationships: [
      {
        fromTitle: "Chain rule",
        toTitle: "Gradient composition",
        type: "Prerequisite of",
        explanation:
          "The chain rule supplies the local derivative composition.",
        supplementary: false,
      },
    ],
  });
  const target = one(
    "SELECT id FROM concepts WHERE course_id=? AND title=?",
    a,
    "Gradient composition",
  )!;
  assert.ok(
    one(
      "SELECT id FROM concept_edges WHERE course_id=? AND from_id=? AND to_id=?",
      a,
      ca,
      target.id,
    ),
  );
});
test.after(() => {
  sqlite.close();
  fs.rmSync(temp, { recursive: true, force: true });
});
