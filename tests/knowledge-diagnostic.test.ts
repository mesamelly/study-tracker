import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "studygraph-knowledge-"));
process.env.STUDYGRAPH_DATA_DIR = root;
process.env.STUDYGRAPH_PROVIDER = "openai";
delete process.env.OPENAI_API_KEY; // Unexpected generation must fail, never contact a real provider.
const { all, id, now, one, run, sqlite } = await import("../lib/db");
const { createCourse, getConcept, snapshot } = await import("../lib/store");
const { ingestBuffer } = await import("../lib/ingest");
const { saveCheckInventory, checksFor, knowledgeProfile, prepareChecks } =
  await import("../lib/assessment/knowledge");
const {
  screeningPlan,
  focusedPlan,
  followupTargets,
  advanceDiagnostic,
  completeDiagnostic,
} = await import("../lib/assessment/diagnostic");
const {
  saveQuestion,
  createAssessment,
  publicSession,
  submitAnswer,
  expose,
  validateShortQuestion,
} = await import("../lib/assessment/engine");
const { skipPracticeQuestion, openAssessmentDiscussion } =
  await import("../lib/assessment/interactions");
const { planPractice } = await import("../lib/assessment/adaptive");

async function fixture() {
  const course = createCourse({ title: "Precise diagnostic" }),
    other = createCourse({ title: "Independent course" }),
    lecture = id();
  run(
    "INSERT INTO lectures VALUES(?,?,?,?)",
    lecture,
    course,
    "Lecture 1: Derivative composition",
    0,
  );
  const concepts = Array.from({ length: 3 }, (_, index) => {
    const cid = id();
    run(
      "INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)",
      cid,
      course,
      lecture,
      "Derivative topic " + index,
      '["conceptual","application"]',
      now(),
    );
    return cid;
  });
  const source = await ingestBuffer(
    course,
    "derivatives.md",
    Buffer.from(
      "Local derivatives multiply along a chain. Contributions add where branches meet. An affine map propagates gradients using the transpose.",
    ),
    lecture,
  );
  const page = one(
    "SELECT id FROM source_pages WHERE source_id=?",
    source.id,
  )!.id;
  for (const cid of concepts)
    run("INSERT INTO concept_sources VALUES(?,?,?)", course, cid, page);
  const inventory = {
    checks: concepts.flatMap((conceptId, index) => [
      {
        key: "local-" + index,
        conceptId,
        title: "Identify local derivative factors " + index,
        description:
          "Distinguish the local derivative factors before composing them along one path.",
        skill: "conceptual",
        pageIds: [page],
        prerequisites: [],
      },
      {
        key: "compose-" + index,
        conceptId,
        title: "Compute a derivative product " + index,
        description:
          "Multiply a pair of local derivatives and distinguish the calculation from a sum.",
        skill: "application",
        pageIds: [page],
        prerequisites: ["local-" + index],
      },
    ]),
  };
  const checks = saveCheckInventory(course, concepts, inventory);
  return {
    course,
    other,
    lecture,
    concepts,
    source,
    page,
    inventory,
    checks,
    citation: `[Source](/?course=${course}&view=sources&source=${source.id}&page=1)`,
  };
}
function input(f: any, check: any, overrides: any = {}) {
  return {
    knowledgeId: check.id,
    purpose: "screen",
    prompt: "For local derivative factors 2 and 3, what is their product?",
    conceptIds: [check.concept_id],
    format: "numerical",
    difficulty: "medium",
    family: id(),
    options: [],
    solution: "Multiply the local factors: 2 times 3 equals 6.",
    rubric: [
      {
        id: "core",
        description: "Combine the local derivative factors correctly",
        points: 1,
        conceptId: check.concept_id,
        skill: check.skill,
      },
    ],
    hints: ["Multiply the two local factors."],
    citations: [f.citation],
    numericAnswer: 6,
    tolerance: 0,
    unit: null,
    correctOptions: [],
    focus: check.title,
    expectedResponse: "one_value",
    ...overrides,
  };
}
function start(f: any) {
  const plan = screeningPlan(f.course, f.concepts, f.lecture);
  const qids = plan.targets.map((t) =>
    saveQuestion(
      f.course,
      input(
        f,
        f.checks.find((c: any) => c.id === t.knowledgeId),
        {
          difficulty: t.difficulty,
          format: t.responseStyle === "choice" ? "single_select" : "numerical",
          options: t.responseStyle === "choice" ? ["6", "5", "1"] : [],
          correctOptions: t.responseStyle === "choice" ? [0] : [],
          numericAnswer: t.responseStyle === "choice" ? null : 6,
          tolerance: t.responseStyle === "choice" ? null : 0,
          expectedResponse:
            t.responseStyle === "choice" ? "choice" : "one_value",
        },
      ),
    ),
  );
  return {
    id: createAssessment(f.course, qids, "learning", undefined, plan),
    qids,
    plan,
  };
}
async function answer(
  f: any,
  sid: string,
  qid: string,
  correct = true,
  confidence?: number,
) {
  const q = one("SELECT format FROM questions WHERE id=?", qid)!;
  return submitAnswer(
    f.course,
    sid,
    qid,
    q.format === "numerical" ? (correct ? "6" : "5") : correct ? "[0]" : "[1]",
    confidence,
  );
}
async function single(f: any, check: any, correct = true, overrides: any = {}) {
  const qid = saveQuestion(f.course, input(f, check, overrides)),
    plan = focusedPlan(
      f.course,
      [check.concept_id],
      1,
      "auto",
      undefined,
      f.lecture,
      [check.id],
    );
  const sid = createAssessment(f.course, [qid], "learning", undefined, plan);
  await answer(f, sid, qid, correct);
  return { sid, qid };
}
function seedNextPool(f: any, sid: string) {
  const session = one("SELECT * FROM assessment_sessions WHERE id=?", sid)!;
  for (const target of followupTargets(f.course, session)) {
    const check = one(
      "SELECT * FROM knowledge_checks WHERE id=?",
      target.knowledgeId,
    )!;
    saveQuestion(
      f.course,
      input(f, check, {
        purpose: target.purpose,
        difficulty: target.difficulty,
        format:
          target.responseStyle === "choice" ? "single_select" : "numerical",
        options: target.responseStyle === "choice" ? ["6", "5"] : [],
        correctOptions: target.responseStyle === "choice" ? [0] : [],
        numericAnswer: target.responseStyle === "choice" ? null : 6,
        tolerance: target.responseStyle === "choice" ? null : 0,
        expectedResponse:
          target.responseStyle === "choice" ? "choice" : "one_value",
      }),
    );
  }
}

test("specific knowledge maps validate source ownership, skills, prerequisite cycles and stable identifiers", async () => {
  const f = await fixture();
  const before = f.checks.map((c) => c.id);
  assert.deepEqual(
    (await prepareChecks(f.course, f.concepts)).map((c) => c.id),
    before,
  );
  assert.throws(() => checksFor(f.other, f.concepts), /not found/);
  const invalid = structuredClone(f.inventory);
  invalid.checks[0].skill = "transfer";
  assert.throws(
    () => saveCheckInventory(f.course, f.concepts, invalid),
    /inapplicable/,
  );
  invalid.checks[0].skill = "conceptual";
  invalid.checks[0].pageIds = [id()];
  assert.throws(
    () => saveCheckInventory(f.course, f.concepts, invalid),
    /unrelated source/,
  );
  const cycle = structuredClone(f.inventory);
  cycle.checks[0].prerequisites = ["compose-0"];
  assert.throws(() => saveCheckInventory(f.course, f.concepts, cycle), /cycle/);
  assert.deepEqual(
    checksFor(f.course, f.concepts).map((c) => c.id),
    before,
  );
  assert.equal(getConcept(f.course, f.concepts[0]).mastery.estimate, null);
});
test("six-question screening mixes difficulty and response types across specific abilities", async () => {
  const f = await fixture(),
    plan = screeningPlan(f.course, f.concepts, f.lecture);
  assert.equal(plan.targets.length, 6);
  assert.equal(plan.maxFollowups, 4);
  assert.deepEqual(plan.targets.map((t) => t.difficulty).sort(), [
    "easy",
    "easy",
    "hard",
    "medium",
    "medium",
    "medium",
  ]);
  assert.equal(new Set(plan.targets.map((t) => t.knowledgeId)).size, 6);
  assert.ok(plan.targets.filter((t) => t.skill === "application").length >= 3);
  assert.equal(
    plan.targets.filter((t) => t.responseStyle === "constructed").length,
    3,
  );
  for (const target of plan.targets)
    assert.ok(
      f.checks.some(
        (c) => c.id === target.knowledgeId && c.skill === target.skill,
      ),
    );
});
test("questions are tied to their exact ability and cannot transfer credit to another skill or course", async () => {
  const f = await fixture(),
    check = f.checks[0],
    target = screeningPlan(f.course, f.concepts).targets[0];
  const choice = input(f, check, {
    format: "single_select",
    options: ["6", "5"],
    correctOptions: [0],
    numericAnswer: null,
    tolerance: null,
    expectedResponse: "choice",
    difficulty: target.difficulty,
  });
  validateShortQuestion(choice, target);
  assert.throws(
    () =>
      validateShortQuestion({ ...choice, knowledgeId: f.checks[1].id }, target),
    /specific knowledge/,
  );
  assert.throws(
    () =>
      validateShortQuestion(choice, {
        ...target,
        responseStyle: "constructed",
      }),
    /independent response/,
  );
  assert.throws(() => saveQuestion(f.other, choice), /not found/);
  assert.throws(
    () =>
      saveQuestion(f.course, {
        ...choice,
        rubric: [{ ...choice.rubric[0], skill: "application" }],
      }),
    /not isolated/,
  );
});
test("active diagnostics persist real attempts while withholding grades, solutions, profiles and discussion context", async () => {
  const f = await fixture(),
    s = start(f);
  const result = await answer(f, s.id, s.qids[0]);
  assert.equal(result.questions[0].submitted, true);
  assert.equal(result.questions[0].feedback, null);
  assert.equal(result.questions[0].solution, null);
  assert.equal(result.insights, null);
  assert.equal(result.knowledgeProfile, null);
  assert.equal(snapshot(f.course).attempts.length, 0);
  assert.equal(knowledgeProfile(f.course, f.concepts)[0].evidence.length, 0);
  assert.throws(
    () => expose(f.course, s.id, s.qids[0], "hint"),
    /Finish the quick diagnostic/,
  );
  assert.throws(
    () => openAssessmentDiscussion(f.course, s.id, s.qids[0]),
    /before discussing/,
  );
  await assert.rejects(
    answer(f, s.id, s.qids[2]),
    /current diagnostic question/,
  );
  const completed = completeDiagnostic(f.course, s.id);
  assert.ok(completed.questions[0].feedback);
  assert.ok(completed.questions[0].solution);
  assert.equal(snapshot(f.course).attempts.length, 1);
  assert.ok(
    completed.knowledgeProfile!.some(
      (item) => item.state === "needs_confirmation",
    ),
  );
  const before = all("SELECT * FROM attempts WHERE session_id=?", s.id);
  await answer(f, s.id, s.qids[0]);
  assert.deepEqual(
    all("SELECT * FROM attempts WHERE session_id=?", s.id),
    before,
  );
});
test("uncertainty and early completion never manufacture failed attempts or grade unsubmitted drafts", async () => {
  const f = await fixture(),
    s = start(f);
  skipPracticeQuestion(f.course, s.id, s.qids[0]);
  const active = publicSession(f.course, s.id);
  assert.equal(active.questions[0].unsure, true);
  assert.equal(active.questions[0].solution, null);
  assert.equal(
    all("SELECT * FROM attempts WHERE session_id=?", s.id).length,
    0,
  );
  run(
    "UPDATE assessment_sessions SET responses=? WHERE id=?",
    JSON.stringify({ [s.qids[1]]: "An unfinished draft" }),
    s.id,
  );
  const completed = completeDiagnostic(f.course, s.id);
  assert.equal(
    all("SELECT * FROM attempts WHERE session_id=?", s.id).length,
    0,
  );
  assert.ok(
    completed.knowledgeProfile!.some((item) => item.state === "possible_gap"),
  );
  assert.equal(getConcept(f.course, f.concepts[0]).mastery.estimate, null);
  assert.ok(completed.questions[1].solution);
  assert.equal(completed.questions[1].submitted, false);
  const at = one(
    "SELECT completed_at FROM assessment_sessions WHERE id=?",
    s.id,
  )!.completed_at;
  completeDiagnostic(f.course, s.id);
  assert.equal(
    one("SELECT completed_at FROM assessment_sessions WHERE id=?", s.id)!
      .completed_at,
    at,
  );
});
test("strength requires distinct independent examples and a constructed response beyond easy recognition", async () => {
  const f = await fixture(),
    check = f.checks[0];
  const choice = {
    format: "single_select",
    options: ["6", "5"],
    correctOptions: [0],
    numericAnswer: null,
    tolerance: null,
    expectedResponse: "choice",
  };
  await single(f, check, true, choice);
  await single(f, check, true, choice);
  assert.equal(
    knowledgeProfile(f.course, f.concepts)[0].state,
    "needs_confirmation",
  );
  await single(f, check, true);
  const profile = knowledgeProfile(f.course, f.concepts)[0];
  assert.equal(profile.state, "strength");
  assert.equal(profile.independentAttempts, 3);
  const first = profile.evidence[0];
  assert.ok(first.questionId);
  assert.ok(first.answerDisplay);
  assert.ok(first.feedback);
});
test("partial credit remains specific and a single miss is provisional until independent confirmation", async () => {
  const f = await fixture(),
    check = f.checks[1];
  const qid = saveQuestion(
    f.course,
    input(f, check, {
      format: "multi_select",
      options: ["2 times 3", "3 times 2", "2 plus 3"],
      correctOptions: [0, 1],
      numericAnswer: null,
      tolerance: null,
      expectedResponse: "choice",
    }),
  );
  const sid = createAssessment(
    f.course,
    [qid],
    "learning",
    undefined,
    focusedPlan(f.course, f.concepts, 1, "auto"),
  );
  await submitAnswer(f.course, sid, qid, "[0]");
  let profile = knowledgeProfile(f.course, f.concepts).find(
    (p) => p.id === check.id,
  )!;
  assert.equal(profile.state, "possible_gap");
  assert.equal(profile.evidence[0].correctness, 0.5);
  await single(f, check, false);
  profile = knowledgeProfile(f.course, f.concepts).find(
    (p) => p.id === check.id,
  )!;
  assert.equal(profile.state, "needs_practice");
  assert.equal(
    knowledgeProfile(f.course, f.concepts).find((p) => p.id === f.checks[0].id)!
      .state,
    "untested",
  );
});
test("hints and revealed solutions cannot establish independent strengths", async () => {
  const f = await fixture(),
    check = f.checks[0],
    qid = saveQuestion(f.course, input(f, check));
  const sid = createAssessment(
    f.course,
    [qid],
    "learning",
    undefined,
    focusedPlan(f.course, f.concepts, 1, "auto"),
  );
  expose(f.course, sid, qid, "hint");
  await answer(f, sid, qid);
  const profile = knowledgeProfile(f.course, f.concepts)[0];
  assert.equal(profile.independentAttempts, 0);
  assert.equal(profile.state, "needs_confirmation");
  assert.equal(profile.evidence[0].assistance, "Hint used");
});
test("follow-ups distinguish prerequisite probes, low-confidence confirmations and unconfirmed errors", async () => {
  const f = await fixture(),
    s = start(f);
  await answer(f, s.id, s.qids[0], true, 1);
  let targets = followupTargets(
    f.course,
    one("SELECT * FROM assessment_sessions WHERE id=?", s.id)!,
  );
  assert.equal(targets[0].knowledgeId, s.plan.targets[0].knowledgeId);
  assert.equal(targets[0].responseStyle, "constructed");
  assert.match(targets[0].reason, /low-confidence/);
  run(
    "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
    JSON.stringify({ index: 4, unsure: {}, confidence: {} }),
    s.id,
  );
  await answer(f, s.id, s.qids[4], false, 3);
  targets = followupTargets(
    f.course,
    one("SELECT * FROM assessment_sessions WHERE id=?", s.id)!,
  );
  assert.equal(targets[0].purpose, "prerequisite");
  assert.equal(targets[0].conceptId, s.plan.targets[4].conceptId);
  assert.ok(
    !knowledgeProfile(f.course, f.concepts, true).some(
      (p) => p.state === "needs_practice",
    ),
  );
});
test("a diagnostic resumes, adds at most four fresh follow-ups, and next-question retries are idempotent", async () => {
  const f = await fixture(),
    s = start(f);
  for (let i = 0; i < 6; i++) {
    await answer(f, s.id, s.qids[i]);
    if (i < 5) await advanceDiagnostic(f.course, s.id, s.qids[i]);
  }
  for (let i = 0; i < 4; i++) {
    const previous = publicSession(f.course, s.id),
      qid = previous.questions[previous.practiceState.index].id;
    seedNextPool(f, s.id);
    const next = await advanceDiagnostic(f.course, s.id, qid);
    assert.equal(next.questions.length, 7 + i);
    assert.equal(next.practiceState.index, 6 + i);
    const retry = await advanceDiagnostic(f.course, s.id, qid);
    assert.equal(retry.practiceState.index, next.practiceState.index);
    assert.equal(retry.questions.length, next.questions.length);
    await answer(f, s.id, next.questions[next.practiceState.index].id);
  }
  const before = publicSession(f.course, s.id),
    completed = await advanceDiagnostic(f.course, s.id, before.questions[9].id);
  assert.equal(completed.status, "completed");
  assert.equal(completed.questions.length, 10);
  assert.equal(
    all("SELECT * FROM attempts WHERE session_id=?", s.id).length,
    10,
  );
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `import {publicSession} from './lib/assessment/engine.ts';const s=publicSession(${JSON.stringify(f.course)},${JSON.stringify(s.id)});console.log(JSON.stringify({count:s.questions.length,status:s.status,index:s.practiceState.index}));`,
    ],
    { cwd: process.cwd(), env: process.env, encoding: "utf8" },
  );
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), {
    count: 10,
    status: "completed",
    index: 9,
  });
  await assert.rejects(
    advanceDiagnostic(f.other, s.id, s.qids[0]),
    /not found/,
  );
  assert.deepEqual(all("PRAGMA foreign_key_check"), []);
});
test("older broad assessments remain intact and are not guessed into new ability-level evidence", async () => {
  const f = await fixture(),
    check = f.checks[0];
  for (let i = 0; i < 2; i++) {
    const q = input(f, check);
    delete q.knowledgeId;
    delete q.purpose;
    const qid = saveQuestion(f.course, q),
      sid = createAssessment(
        f.course,
        [qid],
        "learning",
        undefined,
        planPractice(f.course, [check.concept_id], 1),
      );
    await answer(f, sid, qid);
  }
  assert.equal(
    all("SELECT * FROM attempts WHERE course_id=?", f.course).length,
    2,
  );
  assert.ok(getConcept(f.course, check.concept_id).mastery.estimate !== null);
  assert.ok(
    knowledgeProfile(f.course, f.concepts).every(
      (check) => check.state === "untested",
    ),
  );
});
test("grading corrections update precise findings while keeping immutable original attempts", async () => {
  const f = await fixture(),
    check = f.checks[0],
    a = await single(f, check, false),
    attempt = one("SELECT * FROM attempts WHERE session_id=?", a.sid)!;
  assert.equal(knowledgeProfile(f.course, f.concepts)[0].state, "possible_gap");
  const corrected = JSON.parse(attempt.grade);
  corrected.criteria[0].earned = 1;
  corrected.criteria[0].feedback =
    "An equivalent valid calculation is accepted.";
  run(
    "INSERT INTO grading_reviews VALUES(?,?,?,?,?,?)",
    id(),
    f.course,
    attempt.id,
    "Accepted equivalent response",
    JSON.stringify(corrected),
    now(),
  );
  assert.equal(
    knowledgeProfile(f.course, f.concepts)[0].state,
    "needs_confirmation",
  );
  assert.equal(
    one("SELECT grade FROM attempts WHERE id=?", attempt.id)!.grade,
    attempt.grade,
  );
});
test("a demonstrated prerequisite is not treated as the presumed cause of an application error", async () => {
  const f = await fixture(),
    prerequisite = f.checks[0],
    application = f.checks[1];
  await single(f, prerequisite, true);
  await single(f, prerequisite, true);
  assert.equal(knowledgeProfile(f.course, f.concepts)[0].state, "strength");
  const session = start(f),
    index = session.plan.targets.findIndex(
      (target) => target.knowledgeId === application.id,
    );
  run(
    "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
    JSON.stringify({ index, unsure: {} }),
    session.id,
  );
  await answer(f, session.id, session.qids[index], false, 3);
  const target = followupTargets(
    f.course,
    one("SELECT * FROM assessment_sessions WHERE id=?", session.id)!,
  )[0];
  assert.equal(target.knowledgeId, application.id);
  assert.equal(target.purpose, "isolate");
});
test("a successful foundation check and a harder error lead to application practice, with explicit untested levels", async () => {
  const f = await fixture(),
    check = f.checks[0];
  await single(f, check, true, { difficulty: "easy" });
  await single(f, check, false);
  const finding = knowledgeProfile(f.course, f.concepts)[0];
  assert.equal(finding.needsApplicationCheck, true);
  assert.deepEqual(
    finding.reasoningLevels.map((level) => [level.attempted, level.successful]),
    [
      [1, 1],
      [1, 0],
      [0, 0],
    ],
  );
  const target = focusedPlan(
    f.course,
    f.concepts,
    1,
    "auto",
    undefined,
    f.lecture,
    [check.id],
  ).targets[0];
  assert.equal(target.difficulty, "medium");
  assert.equal(target.responseStyle, "constructed");
});
test.after(() => {
  sqlite.close();
  fs.rmSync(root, { recursive: true, force: true });
});
