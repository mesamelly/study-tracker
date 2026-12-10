import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "studygraph-adaptive-"));
process.env.STUDYGRAPH_DATA_DIR = temp;
const { all, id, now, one, run, sqlite } = await import("../lib/db");
const { createCourse, getConcept, snapshot } = await import("../lib/store");
const { ingestBuffer } = await import("../lib/ingest");
const { planPractice, practiceInsights } =
  await import("../lib/assessment/adaptive");
const {
  saveQuestion,
  createAssessment,
  publicSession,
  submitAnswer,
  expose,
  validateShortQuestion,
} = await import("../lib/assessment/engine");
const {
  skipPracticeQuestion,
  advancePractice,
  openAssessmentDiscussion,
  assessmentDiscussionContext,
} = await import("../lib/assessment/interactions");
const { separateLessonExercises } = await import("../lib/lesson-content");
const { isUncertainty, removeUncertaintyOptions } =
  await import("../lib/assessment/short-response");
const course = createCourse({ title: "Short practice" }),
  other = createCourse({ title: "Other course" });
const lecture = id(),
  concept = id(),
  prerequisite = id();
run(
  "INSERT INTO lectures VALUES(?,?,?,?)",
  lecture,
  course,
  "Local derivatives",
  0,
);
for (const [cid, title] of [
  [concept, "Backpropagation"],
  [prerequisite, "Chain rule"],
])
  run(
    "INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)",
    cid,
    course,
    lecture,
    title,
    '["conceptual","application","derivation"]',
    now(),
  );
run(
  "INSERT INTO concept_edges VALUES(?,?,?,?,?,?,?)",
  id(),
  course,
  prerequisite,
  concept,
  "Prerequisite of",
  "The chain rule provides local derivative composition.",
  0,
);
const source = await ingestBuffer(
  course,
  "chain-rule.md",
  Buffer.from(
    "Local derivatives multiply along a chain. A branch adds contributions.",
  ),
  lecture,
);
const page = one("SELECT id FROM source_pages WHERE source_id=?", source.id)!;
for (const cid of [concept, prerequisite])
  run("INSERT INTO concept_sources VALUES(?,?,?)", course, cid, page.id);
const citation = `[Source](/?course=${course}&view=sources&source=${source.id}&page=1)`;
function question(overrides: Record<string, unknown> = {}) {
  return {
    prompt: "How do local derivatives combine along a chain?",
    conceptIds: [concept],
    format: "single_select" as const,
    difficulty: "easy" as const,
    family: id(),
    options: ["Multiply", "Add", "Take the maximum"],
    solution: "Multiply the local derivatives along the chain.",
    rubric: [
      {
        id: "core",
        description: "Combine local derivatives correctly",
        points: 1,
        conceptId: concept,
        skill: "conceptual" as const,
      },
    ],
    hints: ["Follow one path through the graph."],
    citations: [citation],
    numericAnswer: null,
    tolerance: null,
    unit: null,
    correctOptions: [0],
    focus: "Combining local derivatives",
    expectedResponse: "choice" as const,
    ...overrides,
  };
}
function session(count = 1, mode = "learning") {
  const plan = planPractice(course, [concept], count);
  const questions = Array.from({ length: count }, () =>
    saveQuestion(course, question()),
  );
  return {
    id: createAssessment(course, questions, mode, undefined, plan),
    questions,
    plan,
  };
}

test("diagnostics begin with short foundation targets without fabricating mastery", () => {
  const plan = planPractice(course, [concept], 3);
  assert.ok(plan.targets.every((t) => t.difficulty === "easy"));
  assert.ok(
    plan.targets.every((t) => ["conceptual", "application"].includes(t.skill)),
  );
  assert.equal(practiceInsights(course, [concept]).checked, 0);
  assert.equal(getConcept(course, concept).mastery.estimate, null);
  assert.throws(() => planPractice(other, [concept], 3), /not found/);
  assert.throws(() => planPractice(course, [concept], 6), /1–5/);
});
test("short question validation rejects long formats, wrong targets and inconsistent answer styles", () => {
  const target = planPractice(course, [concept], 1).targets[0];
  validateShortQuestion(question(), target);
  assert.throws(
    () => validateShortQuestion(question({ format: "derivation" }), target),
    /short response/,
  );
  assert.throws(
    () => validateShortQuestion(question({ prompt: "x".repeat(701) }), target),
    /short response/,
  );
  assert.throws(
    () =>
      validateShortQuestion(
        question({ expectedResponse: "one_sentence" }),
        target,
      ),
    /inconsistent/,
  );
  assert.throws(
    () =>
      validateShortQuestion(question(), { ...target, conceptId: prerequisite }),
    /target/,
  );
});
test("one incorrect diagnostic is provisional; distinct failures guide a scoped prerequisite check", async () => {
  const first = session();
  const initial = publicSession(course, first.id);
  assert.equal(initial.questions[0].solution, null);
  assert.equal("correctOptions" in initial.questions[0], false);
  await submitAnswer(course, first.id, first.questions[0], "[1]");
  assert.equal(
    practiceInsights(course, [concept]).gaps[0].status,
    "check_again",
  );
  assert.equal(
    all("SELECT * FROM misconceptions WHERE course_id=?", course).length,
    0,
  );
  const second = session();
  await submitAnswer(course, second.id, second.questions[0], "[1]");
  assert.equal(
    practiceInsights(course, [concept]).gaps[0].status,
    "needs_practice",
  );
  const targeted = planPractice(course, [concept], 3, "targeted");
  assert.equal(targeted.targets[0].focus, "Combining local derivatives");
  assert.equal(targeted.targets[0].difficulty, "easy");
  assert.ok(
    targeted.targets.some(
      (t) =>
        t.conceptId === prerequisite &&
        t.reason.includes("no prerequisite weakness is assumed"),
    ),
  );
  assert.equal(practiceInsights(course, [prerequisite]).checked, 0);
});
test("uncertainty and the current question persist without an incorrect attempt", () => {
  const practice = session(2);
  assert.throws(
    () => advancePractice(course, practice.id),
    /Answer the current/,
  );
  const before = all("SELECT * FROM attempts WHERE course_id=?", course).length;
  skipPracticeQuestion(course, practice.id, practice.questions[0]);
  const skipped = publicSession(course, practice.id);
  assert.equal(skipped.questions[0].unsure, true);
  assert.ok(skipped.questions[0].solution);
  assert.equal(
    all("SELECT * FROM attempts WHERE course_id=?", course).length,
    before,
  );
  assert.equal(
    practiceInsights(course, [concept]).gaps[0].status,
    "self_reported",
  );
  advancePractice(course, practice.id);
  const child = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `import {publicSession} from './lib/assessment/engine.ts';console.log(JSON.stringify(publicSession('${course}','${practice.id}').practiceState))`,
    ],
    { cwd: process.cwd(), env: process.env, encoding: "utf8" },
  );
  assert.equal(child.status, 0, child.stderr);
  const recovered = JSON.parse(child.stdout);
  assert.equal(recovered.index, 1);
  assert.equal(recovered.unsure[practice.questions[0]], true);
});
test("solution discussions require disclosure, stay course scoped, retain context and create no assessment evidence", async () => {
  const practice = session();
  assert.throws(
    () => openAssessmentDiscussion(course, practice.id, practice.questions[0]),
    /Submit an answer/,
  );
  await submitAnswer(course, practice.id, practice.questions[0], "[0]");
  const evidence = all(
    "SELECT * FROM assessment_evidence WHERE course_id=?",
    course,
  );
  const discussion = openAssessmentDiscussion(
    course,
    practice.id,
    practice.questions[0],
    "Multiply the local derivatives",
  );
  const reopened = openAssessmentDiscussion(
    course,
    practice.id,
    practice.questions[0],
  );
  assert.equal(discussion.id, reopened.id);
  assert.equal(
    snapshot(course).conversations.find(
      (conversation) => conversation.id === discussion.id,
    )?.kind,
    "assessment",
  );
  const context = assessmentDiscussionContext(course, discussion.id)!;
  assert.equal(context.submittedAnswer, "[0]");
  assert.equal(
    context.solution,
    "Multiply the local derivatives along the chain.",
  );
  assert.ok(context.feedback);
  assert.deepEqual(context.citations, [citation]);
  assert.equal(assessmentDiscussionContext(other, discussion.id), null);
  assert.throws(
    () => openAssessmentDiscussion(other, practice.id, practice.questions[0]),
    /not found/,
  );
  assert.deepEqual(
    all("SELECT * FROM assessment_evidence WHERE course_id=?", course),
    evidence,
  );
});
test("revealed or hinted practice is never counted as independent strength", async () => {
  const practice = session();
  expose(course, practice.id, practice.questions[0], "solution");
  const discussion = openAssessmentDiscussion(
    course,
    practice.id,
    practice.questions[0],
  );
  assert.ok(assessmentDiscussionContext(course, discussion.id));
  await submitAnswer(course, practice.id, practice.questions[0], "[0]");
  const evidence = one(
    "SELECT e.* FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id WHERE a.session_id=?",
    practice.id,
  )!;
  assert.equal(evidence.weight, 0);
  assert.equal(evidence.independent, 0);
  const hinted = session();
  expose(course, hinted.id, hinted.questions[0], "hint");
  await submitAnswer(course, hinted.id, hinted.questions[0], "[0]");
  assert.equal(
    one(
      "SELECT e.independent FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id WHERE a.session_id=?",
      hinted.id,
    )!.independent,
    0,
  );
});
test("exam solutions and discussions remain hidden until completion", () => {
  const practice = session(2, "exam");
  assert.throws(
    () => skipPracticeQuestion(course, practice.id, practice.questions[0]),
    /does not support/,
  );
  assert.throws(
    () => openAssessmentDiscussion(course, practice.id, practice.questions[0]),
    /Submit an answer/,
  );
  run(
    "UPDATE assessment_sessions SET responses=? WHERE id=?",
    JSON.stringify({ [practice.questions[0]]: "[0]" }),
    practice.id,
  );
  assert.equal(advancePractice(course, practice.id).practiceState.index, 1);
  assert.equal(publicSession(course, practice.id).questions[0].solution, null);
});
test("uncertainty choices are removed with correct answer indices preserved", () => {
  const cleaned = removeUncertaintyOptions({
    options: ["I’m not sure.", "Multiply", "Add"],
    correctOptions: [1],
  });
  assert.deepEqual(cleaned, {
    options: ["Multiply", "Add"],
    correctOptions: [0],
  });
  assert.equal(isUncertainty("I don't know"), true);
  assert.equal(isUncertainty("Cannot be determined"), false);
  assert.throws(
    () =>
      removeUncertaintyOptions({
        options: ["I’m not sure", "Multiply"],
        correctOptions: [0],
      }),
    /cannot be a correct/,
  );
});
test("typed uncertainty and a legacy uncertainty choice never create a failed short-practice attempt", async () => {
  const practice = session();
  const before = all(
    "SELECT id FROM attempts WHERE course_id=?",
    course,
  ).length;
  const result = await submitAnswer(
    course,
    practice.id,
    practice.questions[0],
    "I'm not sure",
  );
  assert.equal(result.questions[0].unsure, true);
  assert.equal(
    all("SELECT id FROM attempts WHERE course_id=?", course).length,
    before,
  );
  const qid = saveQuestion(
    course,
    question({ options: ["Multiply", "Add", "I’m not sure."] }),
  );
  const sid = createAssessment(
    course,
    [qid],
    "learning",
    undefined,
    planPractice(course, [concept], 1),
  );
  assert.equal(
    (await submitAnswer(course, sid, qid, "[2]")).questions[0].unsure,
    true,
  );
  assert.equal(
    all("SELECT id FROM attempts WHERE session_id=?", sid).length,
    0,
  );
});
test("earlier written exercises remain accessible without changing the saved lesson", () => {
  const original =
    "## Main argument\n\nThe reasoning.\n\n## Independent practice\n\nAn earlier proof exercise.";
  const parts = separateLessonExercises(original);
  assert.match(parts.body, /The reasoning/);
  assert.ok(!parts.body.includes("proof exercise"));
  assert.match(parts.exercises, /proof exercise/);
  const withMoreContent =
    original + "\n\n## Further explanation\n\nKeep this visible.";
  assert.equal(separateLessonExercises(withMoreContent).body, withMoreContent);
});
test("parallel app workers apply database migrations once without losing stored records", async () => {
  const Database = (await import("better-sqlite3")).default;
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "studygraph-migration-"),
  );
  fs.mkdirSync(path.join(directory, "data"));
  const original = new Database(path.join(directory, "data", "studygraph.db"));
  for (const file of [
    "migration.sql",
    "002_misconception_ownership.sql",
    "003_concept_consolidation.sql",
  ])
    original.exec(
      fs.readFileSync(path.join(process.cwd(), "lib/db", file), "utf8"),
    );
  original
    .prepare("INSERT INTO user_preferences VALUES(?,?)")
    .run("migration-sentinel", '"saved"');
  original.close();
  const childScript =
    "import {one} from './lib/db/index.ts';const value=one('SELECT value FROM user_preferences WHERE key=?','migration-sentinel');console.log(JSON.stringify(value));";
  const outputs = await Promise.all(
    Array.from(
      { length: 4 },
      () =>
        new Promise<{ code: number | null; output: string }>((resolve) => {
          const child = spawn(
            process.execPath,
            ["--import", "tsx", "--input-type=module", "-e", childScript],
            {
              cwd: process.cwd(),
              env: { ...process.env, STUDYGRAPH_DATA_DIR: directory },
            },
          );
          let output = "";
          child.stdout.on("data", (chunk) => (output += String(chunk)));
          child.stderr.on("data", (chunk) => (output += String(chunk)));
          child.on("exit", (code) => resolve({ code, output }));
        }),
    ),
  );
  for (const result of outputs) {
    assert.equal(result.code, 0, result.output);
    assert.match(result.output, /saved/);
  }
  const migrated = new Database(path.join(directory, "data", "studygraph.db"));
  assert.equal(
    (
      migrated
        .prepare("SELECT COUNT(*) AS n FROM migrations WHERE version=4")
        .get() as { n: number }
    ).n,
    1,
  );
  migrated.close();
  fs.rmSync(directory, { recursive: true, force: true });
});
test.after(() => {
  sqlite.close();
  fs.rmSync(temp, { recursive: true, force: true });
});
