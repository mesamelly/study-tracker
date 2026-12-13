import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { structured } from "../lib/tutor/provider";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "studygraph-conceptual-"));
process.env.STUDYGRAPH_DATA_DIR = root;
process.env.STUDYGRAPH_PROVIDER = "openai";
delete process.env.OPENAI_API_KEY;
const { all, id, now, one, run, sqlite, workspace } = await import("../lib/db");
const { createCourse, getConcept } = await import("../lib/store");
const { ingestBuffer } = await import("../lib/ingest");
const { saveCheckInventory, checksFor, knowledgeProfile, prepareChecks } =
  await import("../lib/assessment/knowledge");
const {
  conceptualScreeningPlan,
  conceptualDiagnosticSnapshot,
  nextConceptualTarget,
  randomPracticePlan,
  diagnosticBudget,
  conceptualLookaheadTargets,
} = await import("../lib/assessment/conceptual");
const { saveAssessmentDraft } = await import("../lib/assessment/drafts");
const { questionsForPlan, advanceDiagnostic, completeDiagnostic } =
  await import("../lib/assessment/diagnostic");
const {
  createAssessment,
  publicSession,
  saveQuestion,
  submitAnswer,
  questionSchema,
} = await import("../lib/assessment/engine");
const { skipPracticeQuestion } = await import("../lib/assessment/interactions");
const { validateConceptualQuestion } =
  await import("../lib/assessment/question-policy");
const {
  startPracticeJob,
  queuePracticeJob,
  publicPracticeJob,
  nextPracticeJob,
} = await import("../lib/assessment/jobs");
const { saveReviewedFixture } = await import("./fixtures/reviewed-question");

async function fixture(count = 4, version = 3) {
  const course = createCourse({ title: "Conceptual fixture" }),
    other = createCourse({ title: "Other course" }),
    lecture = id();
  run(
    "INSERT INTO lectures VALUES(?,?,?,?)",
    lecture,
    course,
    "Lecture: General principles",
    0,
  );
  const source = await ingestBuffer(
    course,
    "principles.md",
    Buffer.from(
      "Local changes compose by multiplying their factors. Keeping the same computation while changing one factor isolates its contribution.",
    ),
    lecture,
  );
  const page = one(
    "SELECT id FROM source_pages WHERE source_id=?",
    source.id,
  )!.id;
  const concepts = Array.from({ length: count }, (_, index) => {
    const cid = id();
    run(
      "INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)",
      cid,
      course,
      lecture,
      `Concept ${index + 1}`,
      '["conceptual","application"]',
      now(),
    );
    run("INSERT INTO concept_sources VALUES(?,?,?)", course, cid, page);
    return cid;
  });
  const inventory = {
    checks: concepts.flatMap((conceptId, index) =>
      ["conceptual", "application"].map((skill) => ({
        key: `${index}-${skill}`,
        conceptId,
        title: `Compose local effects ${index} ${skill}`,
        description:
          "Explain how local factors combine and reason about a change to one factor.",
        skill,
        pageIds: [page],
        prerequisites: [],
      })),
    ),
  };
  const checks = saveCheckInventory(course, concepts, inventory, version);
  return { course, other, lecture, source, page, concepts, checks, inventory };
}
let sequence = 0;
function questionInput(
  f: any,
  check: any,
  difficulty = "medium",
  overrides: any = {},
) {
  return {
    knowledgeId: check.id,
    purpose: "screen",
    prompt: `For local factors 2 and 3, what is the combined factor? Check ${++sequence}.`,
    conceptIds: [check.concept_id],
    format: "single_select",
    difficulty,
    family: id(),
    options: ["6", "5", "1"],
    solution: "Multiply the local factors: 2 times 3 equals 6.",
    rubric: [
      {
        id: "core",
        description: "Combine local changes using multiplication",
        points: 1,
        conceptId: check.concept_id,
        skill: check.skill,
      },
    ],
    hints: [],
    citations: [
      `[Source](/?course=${f.course}&view=sources&source=${f.source.id}&page=1)`,
    ],
    numericAnswer: null,
    tolerance: null,
    unit: null,
    correctOptions: [0],
    focus: check.title,
    expectedResponse: "choice",
    ...overrides,
  };
}
function seedPool(f: any) {
  for (const check of f.checks)
    for (const purpose of [
      "screen",
      "apply",
      "isolate",
      "confirm",
      "prerequisite",
    ])
      for (const difficulty of ["easy", "medium", "hard"])
        for (const constructed of [false, true])
          for (let n = 0; n < 4; n++)
            saveReviewedFixture(
              f.course,
              questionInput(f, check, difficulty, {
                purpose,
                format: constructed ? "numerical" : "single_select",
                options: constructed ? [] : ["6", "5", "1"],
                numericAnswer: constructed ? 6 : null,
                tolerance: constructed ? 0 : null,
                correctOptions: constructed ? [] : [0],
                expectedResponse: constructed ? "one_value" : "choice",
              }),
            );
}
async function sessionFixture(f: any) {
  seedPool(f);
  const plan = conceptualScreeningPlan(f.course, f.concepts, f.lecture),
    ids = await questionsForPlan(f.course, plan);
  return createAssessment(f.course, ids, "learning", undefined, plan);
}
async function respond(f: any, sid: string, correct = true) {
  const session = publicSession(f.course, sid),
    q = session.questions[session.practiceState.index || 0];
  await submitAnswer(
    f.course,
    sid,
    q.id,
    q.format === "numerical" ? (correct ? "6" : "5") : correct ? "[0]" : "[1]",
  );
  return q.id;
}

test("diagnostic starts with one conceptual check and adapts across concepts without a fixed six-question block", async () => {
  const f = await fixture(),
    sid = await sessionFixture(f);
  assert.equal(publicSession(f.course, sid).questions.length, 1);
  for (let index = 0; index < 5; index++) {
    const qid = await respond(f, sid),
      result = await advanceDiagnostic(f.course, sid, qid);
    if (index < 4) {
      assert.equal(result.status, "active");
      assert.equal(result.questions.length, index + 2);
    } else {
      assert.equal(result.status, "completed");
      assert.equal(result.practiceState.finishReason, "initial_profile_ready");
    }
  }
  const result = publicSession(f.course, sid);
  assert.equal(result.diagnosticProgress?.coveredConcepts, 4);
  assert.equal(result.questions.length, 5);
  assert.ok(
    result.knowledgeProfile
      ?.filter((c) => c.state === "strength")
      .every((c) => c.independentAttempts >= 2),
    "Screening is preliminary rather than instant mastery",
  );
});
test("an application error receives a simpler probe after broad concept coverage", async () => {
  const f = await fixture(3),
    sid = await sessionFixture(f);
  for (let index = 0; index < 3; index++) {
    const qid = await respond(f, sid, index !== 0);
    await advanceDiagnostic(f.course, sid, qid);
  }
  const session = publicSession(f.course, sid),
    target = session.practicePlan.targets.at(-1);
  assert.equal(target.conceptId, f.concepts[0]);
  assert.equal(target.purpose, "isolate");
  assert.equal(target.difficulty, "easy");
  const qid = await respond(f, sid, false),
    result = await advanceDiagnostic(f.course, sid, qid);
  assert.equal(result.status, "completed");
  assert.ok(result.knowledgeProfile?.some((c) => c.state === "needs_practice"));
});
test("a lecture-sized budget ends an uncertain diagnostic and leaves remaining findings provisional", async () => {
  const f = await fixture(8),
    sid = await sessionFixture(f),
    max = diagnosticBudget(8).maxQuestions;
  for (let index = 0; index < max; index++) {
    const qid = await respond(f, sid, false);
    const result = await advanceDiagnostic(f.course, sid, qid);
    if (index < max - 1) assert.equal(result.status, "active");
  }
  const result = publicSession(f.course, sid);
  assert.equal(result.status, "completed");
  assert.equal(result.practiceState.finishReason, "question_budget");
  assert.equal(result.questions.length, max);
  assert.ok(result.knowledgeProfile?.some((c) => c.state === "possible_gap"));
});
test("repeated uncertainty can finish a useful initial profile without inventing incorrect attempts", async () => {
  const f = await fixture(1),
    sid = await sessionFixture(f);
  for (let index = 0; index < 2; index++) {
    const s = publicSession(f.course, sid),
      qid = s.questions[s.practiceState.index].id;
    skipPracticeQuestion(f.course, sid, qid);
    await advanceDiagnostic(f.course, sid, qid);
  }
  assert.equal(publicSession(f.course, sid).status, "completed");
  assert.equal(
    all("SELECT id FROM attempts WHERE session_id=?", sid).length,
    0,
  );
  assert.equal(getConcept(f.course, f.concepts[0]).mastery.estimate, null);
});
test("pausing or resuming does not replace the current question or grade its unfinished draft", async () => {
  const f = await fixture(),
    sid = await sessionFixture(f),
    original = publicSession(f.course, sid);
  run(
    "UPDATE assessment_sessions SET responses=?,practice_state=? WHERE id=?",
    JSON.stringify({ [original.questions[0].id]: "My unfinished reasoning" }),
    JSON.stringify({ index: 0, paused: true, confidence: {} }),
    sid,
  );
  const resumed = publicSession(f.course, sid);
  assert.equal(resumed.questions[0].id, original.questions[0].id);
  assert.equal(
    resumed.responses[original.questions[0].id],
    "My unfinished reasoning",
  );
  assert.equal(resumed.status, "active");
  assert.equal(
    all("SELECT id FROM attempts WHERE session_id=?", sid).length,
    0,
  );
});
test("lookahead prepares only a bounded set of future concepts without inventing observations", async () => {
  const f = await fixture(),
    sid = await sessionFixture(f),
    session = one("SELECT * FROM assessment_sessions WHERE id=?", sid)!;
  const current = JSON.parse(session.practice_plan).targets[0].conceptId,
    targets = conceptualLookaheadTargets(f.course, session);
  assert.equal(targets.length, 2);
  assert.ok(targets.every((target) => target.conceptId !== current));
  assert.equal(
    all("SELECT id FROM attempts WHERE session_id=?", sid).length,
    0,
  );
  assert.equal(
    conceptualDiagnosticSnapshot(f.course, session).coveredConcepts,
    0,
  );
});
test("late draft requests cannot overwrite the latest answer, confidence, pause state, or position", async () => {
  const f = await fixture(),
    sid = await sessionFixture(f),
    qid = publicSession(f.course, sid).questions[0].id;
  run(
    "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
    JSON.stringify({ index: 0, paused: true }),
    sid,
  );
  saveAssessmentDraft(f.course, sid, {
    responses: { [qid]: "My latest reasoning" },
    confidence: { [qid]: 2 },
    revision: 200,
  });
  assert.equal(
    saveAssessmentDraft(f.course, sid, {
      responses: { [qid]: "Old text" },
      confidence: { [qid]: 1 },
      revision: 100,
    }),
    false,
  );
  const result = publicSession(f.course, sid);
  assert.equal(result.responses[qid], "My latest reasoning");
  assert.equal(result.practiceState.confidence[qid], 2);
  assert.equal(result.practiceState.paused, true);
  assert.equal(result.practiceState.index, 0);
  assert.equal(
    all("SELECT id FROM attempts WHERE session_id=?", sid).length,
    0,
  );
});
test("invalid draft fields fail atomically and draft ownership remains course scoped", async () => {
  const f = await fixture(),
    sid = await sessionFixture(f),
    qid = publicSession(f.course, sid).questions[0].id;
  saveAssessmentDraft(f.course, sid, {
    responses: { [qid]: "Original" },
    confidence: {},
    revision: 1,
  });
  assert.throws(
    () =>
      saveAssessmentDraft(f.course, sid, {
        responses: { [qid]: "Would overwrite" },
        confidence: { [id()]: 2 },
        revision: 2,
      }),
    /Invalid draft question/,
  );
  assert.equal(publicSession(f.course, sid).responses[qid], "Original");
  assert.throws(
    () => saveAssessmentDraft(f.other, sid, { responses: {}, revision: 3 }),
    /not found/,
  );
});
test("question wording rejects paper and numbered-source recall and requires a real image for a visual", async () => {
  const f = await fixture(),
    check = f.checks[0],
    base = questionSchema.parse(
      questionInput(f, check, "medium", { assessmentPolicy: 3 }),
    );
  for (const prompt of [
    "According to the paper, which configuration was used?",
    "What conclusion is stated on slide 40?",
    "Compare Figure 3 with the reported result.",
    "What does the graph shown below demonstrate?",
  ])
    assert.throws(() =>
      validateConceptualQuestion(f.course, { ...base, prompt }),
    );
  assert.doesNotThrow(() =>
    validateConceptualQuestion(f.course, {
      ...base,
      prompt:
        "If one local factor doubles while the other stays fixed, how does the combined effect change?",
    }),
  );
  const image = path.join(f.course, "original.png");
  fs.mkdirSync(path.join(workspace, f.course), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, image),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB1sAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  run("UPDATE source_pages SET image=? WHERE id=?", image, f.page);
  const qid = saveQuestion(f.course, {
      ...base,
      figurePageId: f.page,
      prompt: "Which change is visible in the included image?",
    }),
    sid = createAssessment(f.course, [qid]);
  const visible = publicSession(f.course, sid).questions[0];
  assert.equal(visible.figure?.pageId, f.page);
  assert.equal(visible.solution, null);
  assert.ok(!("correctOptions" in visible));
  assert.throws(
    () =>
      validateConceptualQuestion(f.other, { ...base, figurePageId: f.page }),
    /not found/,
  );
});
test("conceptual map revisions preserve earlier experimental checks and their evidence identities", async () => {
  const f = await fixture(1, 1),
    old = f.checks[0],
    next = structuredClone(f.inventory);
  next.checks[0].description =
    "Reason about how a general principle changes under a new assumption, without recalling an experiment.";
  const updated = saveCheckInventory(f.course, f.concepts, next, 3);
  assert.ok(updated.some((c) => c.id !== old.id && c.skill === old.skill));
  assert.equal(
    one("SELECT description FROM knowledge_checks WHERE id=?", old.id)!
      .description,
    old.description,
  );
  assert.equal(checksFor(f.course, f.concepts, 1).length, 2);
  assert.equal(checksFor(f.course, f.concepts, 3).length, 2);
  assert.ok(
    knowledgeProfile(f.course, f.concepts, false, 3).every(
      (c) => c.independentAttempts === 0,
    ),
  );
});
test("paper-focused metadata is regenerated using conceptual instructions while retained records remain available", async () => {
  const f = await fixture(1, 1);
  let calls = 0;
  const generate: typeof structured = async (_course, prompt, schema) => {
    calls++;
    assert.match(prompt, /exam-oriented conceptual abilities/);
    assert.match(prompt, /not.*remembering paper names/);
    return schema.parse(f.inventory);
  };
  await prepareChecks(f.course, f.concepts, undefined, generate, 3);
  assert.equal(calls, 1);
  assert.equal(checksFor(f.course, f.concepts, 3).length, 2);
  assert.equal(checksFor(f.course, f.concepts, 1).length, 2);
});
test("random practice samples concepts independently of weakness rank and selected-concept practice stays scoped", async () => {
  const f = await fixture(4);
  seedPool(f);
  const plan = randomPracticePlan(
    f.course,
    f.concepts,
    4,
    "auto",
    undefined,
    f.lecture,
    () => 0,
  );
  assert.equal(plan.kind, "random");
  assert.equal(new Set(plan.targets.map((t) => t.conceptId)).size, 4);
  const jobId = startPracticeJob(f.course, {
    lectureId: f.lecture,
    conceptIds: [f.concepts[2]],
    kind: "targeted",
    count: 3,
  });
  await queuePracticeJob(f.course, jobId);
  const job = publicPracticeJob(f.course, jobId),
    session = publicSession(f.course, job.sessionId);
  assert.deepEqual(session.practicePlan.scope, [f.concepts[2]]);
  assert.ok(
    session.practicePlan.targets.every(
      (t: any) => t.conceptId === f.concepts[2],
    ),
  );
});
test("lecture-wide practice accepts an empty optional concept list without losing its lecture scope", async () => {
  const f = await fixture(2);
  seedPool(f);
  for (const kind of ["diagnostic", "targeted", "random"]) {
    const jobId = startPracticeJob(f.course, {
      lectureId: f.lecture,
      conceptIds: [],
      kind,
      count: 1,
    });
    const input = JSON.parse(
      one("SELECT input FROM practice_jobs WHERE id=?", jobId)!.input,
    );
    assert.equal(input.conceptIds, undefined);
    await queuePracticeJob(f.course, jobId);
    const job = publicPracticeJob(f.course, jobId);
    assert.equal(job.status, "ready", job.error || undefined);
    const session = publicSession(f.course, job.sessionId);
    assert.deepEqual(session.practicePlan.scope, f.concepts);
    assert.equal(session.practicePlan.lectureId, f.lecture);
  }
  assert.throws(
    () => startPracticeJob(f.course, { conceptIds: [], kind: "targeted" }),
    /Choose a lecture or topic first/,
  );
  assert.throws(
    () => startPracticeJob(f.other, { lectureId: f.lecture, conceptIds: [] }),
    /not found/,
  );
});
test("choosing random mode after a diagnostic overrides an existing automatic adaptive child and preserves the parent results", async () => {
  const f = await fixture(),
    sid = await sessionFixture(f);
  await respond(f, sid);
  completeDiagnostic(f.course, sid);
  const auto = nextPracticeJob(f.course, sid)!;
  const random = startPracticeJob(f.course, {
    parentSessionId: sid,
    lectureId: f.lecture,
    kind: "random",
    count: 3,
  });
  assert.notEqual(random, auto);
  assert.equal(publicPracticeJob(f.course, auto).status, "paused");
  await queuePracticeJob(f.course, random);
  const child = publicSession(
    f.course,
    publicPracticeJob(f.course, random).sessionId,
  );
  assert.equal(child.practicePlan.kind, "random");
  assert.equal(child.title, "Random practice");
  assert.equal(publicSession(f.course, sid).status, "completed");
  assert.ok(child.questions.every((q) => q.solution === null));
});
test("requesting another random set after its automatic child is completed creates fresh preparation", async () => {
  const f = await fixture();
  seedPool(f);
  const plan = randomPracticePlan(
      f.course,
      f.concepts,
      1,
      "auto",
      undefined,
      f.lecture,
    ),
    ids = await questionsForPlan(f.course, plan),
    parent = createAssessment(f.course, ids, "learning", undefined, plan);
  await submitAnswer(f.course, parent, ids[0], "[0]");
  run(
    "UPDATE assessment_sessions SET status='completed',completed_at=? WHERE id=?",
    now(),
    parent,
  );
  const auto = nextPracticeJob(f.course, parent)!;
  await queuePracticeJob(f.course, auto);
  const child = publicSession(
    f.course,
    publicPracticeJob(f.course, auto).sessionId,
  );
  for (const q of child.questions)
    await submitAnswer(
      f.course,
      child.id,
      q.id,
      q.format === "numerical" ? "6" : "[0]",
    );
  run(
    "UPDATE assessment_sessions SET status='completed',completed_at=? WHERE id=?",
    now(),
    child.id,
  );
  const fresh = startPracticeJob(f.course, {
    parentSessionId: parent,
    lectureId: f.lecture,
    kind: "random",
    count: 3,
  });
  assert.notEqual(fresh, auto);
  assert.equal(publicSession(f.course, child.id).status, "completed");
});
test.after(() => {
  sqlite.close();
  fs.rmSync(root, { recursive: true, force: true });
});
