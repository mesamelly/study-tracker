import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { structured } from "../lib/tutor/provider";
const root = fs.mkdtempSync(
  path.join(os.tmpdir(), "studygraph-auto-practice-"),
);
process.env.STUDYGRAPH_DATA_DIR = root;
process.env.STUDYGRAPH_PROVIDER = "openai";
delete process.env.OPENAI_API_KEY;
const { all, id, now, one, run, sqlite, setPreference } =
  await import("../lib/db");
const { createCourse, getConcept } = await import("../lib/store");
const { ingestBuffer } = await import("../lib/ingest");
const { saveCheckInventory, knowledgeProfile } =
  await import("../lib/assessment/knowledge");
const { screeningPlan, focusedPlan, questionsForPlan, completeDiagnostic } =
  await import("../lib/assessment/diagnostic");
const { generateQuestions, createAssessment, publicSession, submitAnswer } =
  await import("../lib/assessment/engine");
const { reviewedQuestionIsCurrent } =
  await import("../lib/assessment/generation");
const {
  startPracticeJob: realStartPracticeJob,
  queuePracticeJob,
  publicPracticeJob,
  nextPracticeJob,
  finishAnsweredSet,
  pausePracticeJob,
  resumePracticeJob,
} = await import("../lib/assessment/jobs");
// Retain the old six-question job shape as an explicit restart/backward-
// compatibility fixture. Current conceptual sessions have separate tests.
function startPracticeJob(courseId: string, raw: any) {
  const jobId = realStartPracticeJob(courseId, raw);
  const job = one("SELECT plan FROM practice_jobs WHERE id=?", jobId)!;
  if (!job.plan && raw.lectureId && (!raw.kind || raw.kind === "diagnostic")) {
    const scope = all(
      "SELECT id FROM concepts WHERE course_id=? AND lecture_id=? ORDER BY rowid",
      courseId,
      raw.lectureId,
    ).map((c) => c.id);
    const plan = screeningPlan(courseId, scope, raw.lectureId);
    run(
      "UPDATE practice_jobs SET plan=?,total=? WHERE id=?",
      JSON.stringify(plan),
      plan.targets.length,
      jobId,
    );
  }
  return jobId;
}

async function fixture(topicCount = 6) {
  const course = createCourse({ title: "Automatic practice fixture" }),
    other = createCourse({ title: "Other fixture course" }),
    lecture = id();
  run(
    "INSERT INTO lectures VALUES(?,?,?,?)",
    lecture,
    course,
    "Lecture: Local products",
    0,
  );
  const concepts: string[] = [],
    checks: any[] = [];
  for (let index = 0; index < topicCount; index++) {
    const cid = id();
    concepts.push(cid);
    run(
      "INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)",
      cid,
      course,
      lecture,
      `Local products ${index}`,
      '["conceptual","application"]',
      now(),
    );
    const source = await ingestBuffer(
      course,
      `topic-${index}.md`,
      Buffer.from(
        `Topic ${index}: local factors multiply along a path. Compare one changed factor while keeping the path fixed.`,
      ),
      lecture,
    );
    const page = one(
      "SELECT id FROM source_pages WHERE source_id=?",
      source.id,
    )!.id;
    run("INSERT INTO concept_sources VALUES(?,?,?)", course, cid, page);
    for (const skill of ["conceptual", "application"])
      checks.push({
        key: `${index}-${skill}`,
        conceptId: cid,
        title: `Compute a local product ${index} ${skill}`,
        description:
          "Identify the local factors and compose them using multiplication on the same path.",
        skill,
        pageIds: [page],
        prerequisites: [],
      });
  }
  saveCheckInventory(course, concepts, { checks });
  return { course, other, lecture, concepts };
}
type FakeOptions = {
  conceptualFailure?: boolean;
  reject?: (slot: number, round: number) => boolean;
  actual?: (slot: number, round: number, requested: string) => string;
  wrongNumber?: boolean;
  beforeCall?: (call: number, prompt: string) => void;
};
let fixtureSequence = 0;
function fakeProvider(options: FakeOptions = {}) {
  let calls = 0;
  const rounds = new Map<string, number>();
  const requested = new Map<string, any>();
  const batches: string[][] = [];
  const generate: typeof structured = async (
    _course,
    prompt,
    schema,
    signal,
  ) => {
    calls++;
    options.beforeCall?.(calls, prompt);
    signal?.throwIfAborted();
    if (prompt.includes("\nSlots:\n")) {
      const packets = JSON.parse(
        prompt.slice(prompt.indexOf("\nSlots:\n") + 8),
      );
      const questions: any = {};
      batches.push(packets.map((p: any) => p.slot));
      for (const packet of packets) {
        requested.set(packet.slot, packet);
        fixtureSequence++;
        const n = fixtureSequence + 3,
          constructed = packet.target.responseStyle === "constructed";
        questions[packet.slot] = {
          figurePageId: null,
          prompt: `For synthetic local factors 2 and ${n}, what is their product?`,
          format: constructed ? "numerical" : "single_select",
          options: constructed ? [] : [String(2 * n), String(n + 2), String(n)],
          solution: `Multiply the local factors: 2 times ${n} equals ${2 * n}.`,
          rubric: [
            {
              id: "product",
              description: "Multiply the local factors",
              points: 1,
            },
          ],
          hints: ["Multiply the two factors."],
          citations: [packet.allowedCitations[0]],
          numericAnswer: constructed
            ? options.wrongNumber && calls === 1
              ? 9999
              : 2 * n
            : null,
          answerExpression: constructed ? `2*${n}` : null,
          tolerance: constructed ? 0 : null,
          unit: null,
          correctOptions: constructed ? [] : [0],
        };
      }
      return schema.parse({ questions });
    }
    assert.match(prompt, /^Review each question independently/);
    const candidates = JSON.parse(
      prompt.slice(prompt.indexOf("\nCandidates: ") + 13),
    );
    const reviews: any = {};
    for (const slot of Object.keys(candidates)) {
      const round = (rounds.get(slot) || 0) + 1;
      rounds.set(slot, round);
      const index = Number(slot.slice(5)),
        target = requested.get(slot).target;
      const actual =
        options.actual?.(index, round, target.difficulty) || target.difficulty;
      const rejected = options.reject?.(index, round) || false;
      reviews[slot] = {
        conceptual: !(options.conceptualFailure && index === 1 && round === 1),
        selfContained: true,
        correct: !rejected,
        grounded: true,
        unambiguous: true,
        fairRubric: true,
        short: true,
        novel: true,
        difficulty: actual,
        demand:
          actual === "easy"
            ? "recognition"
            : actual === "medium"
              ? "familiar_application"
              : "controlled_comparison",
        issues: rejected ? ["The candidate needs a corrected solution."] : [],
      };
    }
    return schema.parse({ reviews });
  };
  return {
    generate,
    batches,
    get calls() {
      return calls;
    },
  };
}
function smallPlan(f: Awaited<ReturnType<typeof fixture>>) {
  const plan = screeningPlan(f.course, f.concepts, f.lecture);
  plan.targets = plan.targets.slice(0, 2);
  return plan;
}
async function answerAll(
  course: string,
  sessionId: string,
  wrongFirst = false,
) {
  const session = publicSession(course, sessionId);
  for (const [index, q] of session.questions.entries()) {
    const original = one("SELECT * FROM questions WHERE id=?", q.id)!;
    await submitAnswer(
      course,
      sessionId,
      q.id,
      q.format === "numerical"
        ? String(original.numeric_answer + (wrongFirst && index === 0 ? 1 : 0))
        : wrongFirst && index === 0
          ? "[1]"
          : "[0]",
    );
    if (
      session.practice_kind === "diagnostic" &&
      index < session.questions.length - 1
    )
      run(
        "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
        JSON.stringify({ index: index + 1, unsure: {} }),
        sessionId,
      );
  }
}

test("a rejected item repairs alone while the other reviewed question is already saved", async () => {
  const f = await fixture(),
    plan = smallPlan(f);
  let savedBeforeRepair = false;
  const provider = fakeProvider({
    reject: (slot, round) => slot === 1 && round === 1,
    beforeCall(call) {
      if (call === 3)
        savedBeforeRepair =
          all("SELECT id FROM questions WHERE course_id=?", f.course).length ===
          1;
    },
  });
  const ids = await generateQuestions(
    f.course,
    f.concepts,
    2,
    undefined,
    plan,
    provider,
  );
  assert.equal(provider.calls, 4);
  assert.deepEqual(provider.batches, [["slot_0", "slot_1"], ["slot_1"]]);
  assert.ok(savedBeforeRepair);
  assert.equal(ids.length, 2);
  assert.equal(
    all("SELECT question_id FROM question_reviews WHERE course_id=?", f.course)
      .length,
    2,
  );
});
test("a conceptual-focus rejection repairs only that item even when its mathematical checks pass", async () => {
  const f = await fixture(),
    plan = smallPlan(f),
    provider = fakeProvider({ conceptualFailure: true });
  const ids = await generateQuestions(
    f.course,
    f.concepts,
    2,
    undefined,
    plan,
    provider,
  );
  assert.equal(ids.length, 2);
  assert.deepEqual(provider.batches, [["slot_0", "slot_1"], ["slot_1"]]);
});
test("an informative foundation question can calibrate the diagnostic without repeated difficulty repairs", async () => {
  const f = await fixture(),
    { conceptualScreeningPlan } = await import("../lib/assessment/conceptual");
  const plan = conceptualScreeningPlan(f.course, f.concepts, f.lecture),
    provider = fakeProvider({ actual: () => "easy" });
  const ids = await generateQuestions(
    f.course,
    f.concepts,
    1,
    undefined,
    plan,
    provider,
  );
  assert.equal(provider.calls, 2);
  assert.equal(
    one("SELECT difficulty FROM questions WHERE id=?", ids[0])!.difficulty,
    "easy",
  );
});
test("exhausted repairs preserve accepted work and a later request fills only missing slots", async () => {
  const f = await fixture(),
    plan = smallPlan(f),
    bad = fakeProvider({ reject: (slot) => slot === 1 });
  await assert.rejects(
    questionsForPlan(f.course, plan, undefined, bad),
    /Reviewed questions are saved/,
  );
  const accepted = one(
    "SELECT id FROM questions WHERE course_id=?",
    f.course,
  )!.id;
  assert.equal(
    all("SELECT id FROM questions WHERE course_id=?", f.course).length,
    1,
  );
  const good = fakeProvider();
  const ids = await questionsForPlan(f.course, plan, undefined, good);
  assert.equal(ids[0], accepted);
  assert.deepEqual(good.batches, [["slot_0"]]);
});
test("a sound easier item is stored at its actual level while the stretch slot receives a fresh replacement", async () => {
  const f = await fixture(),
    plan = smallPlan(f);
  plan.targets[1].difficulty = "hard";
  const provider = fakeProvider({
    actual: (slot, round, requested) =>
      slot === 1 && round === 1 ? "easy" : requested,
  });
  const ids = await generateQuestions(
    f.course,
    f.concepts,
    2,
    undefined,
    plan,
    provider,
  );
  assert.equal(
    one("SELECT difficulty FROM questions WHERE id=?", ids[1])!.difficulty,
    "hard",
  );
  assert.equal(
    all(
      "SELECT id FROM questions WHERE course_id=? AND difficulty='easy'",
      f.course,
    ).length,
    2,
  );
  assert.equal(
    all("SELECT id FROM attempts WHERE course_id=?", f.course).length,
    0,
  );
});
test("incorrect numerical keys fail deterministic arithmetic checking and repair only that item", async () => {
  const f = await fixture(),
    plan = smallPlan(f),
    provider = fakeProvider({ wrongNumber: true });
  const ids = await generateQuestions(
    f.course,
    f.concepts,
    2,
    undefined,
    plan,
    provider,
  );
  assert.deepEqual(provider.batches[1], ["slot_1"]);
  assert.ok(
    ids.every(
      (qid) =>
        one("SELECT numeric_answer FROM questions WHERE id=?", qid)!
          .numeric_answer !== 9999,
    ),
  );
});
test("source changes invalidate unused bank questions without rewriting earlier assessment records", async () => {
  const f = await fixture(),
    plan = smallPlan(f),
    provider = fakeProvider();
  const ids = await questionsForPlan(f.course, plan, undefined, provider);
  const sid = createAssessment(f.course, ids, "learning", undefined, plan);
  const original = publicSession(f.course, sid).questions.map((q) => q.prompt);
  assert.ok(reviewedQuestionIsCurrent(f.course, ids[0], plan.targets[0]));
  const check = one(
      "SELECT page_ids FROM knowledge_checks WHERE id=?",
      plan.targets[0].knowledgeId,
    )!,
    pageId = JSON.parse(check.page_ids)[0];
  run(
    "UPDATE source_pages SET text=text||? WHERE id=?",
    " Additional source explanation.",
    pageId,
  );
  assert.equal(
    reviewedQuestionIsCurrent(f.course, ids[0], plan.targets[0]),
    false,
  );
  assert.deepEqual(
    publicSession(f.course, sid).questions.map((q) => q.prompt),
    original,
  );
});
test("a source changing during review cannot certify the old candidate against the new source", async () => {
  const f = await fixture(),
    plan = smallPlan(f);
  const provider = fakeProvider({
    beforeCall(call) {
      if (call === 2)
        run(
          "UPDATE source_pages SET text=text||? WHERE id IN (SELECT page_id FROM concept_sources WHERE concept_id=?)",
          " Changed now.",
          plan.targets[0].conceptId,
        );
    },
  });
  await assert.rejects(
    generateQuestions(f.course, f.concepts, 2, undefined, plan, provider),
    /Source material changed/,
  );
  assert.equal(
    all("SELECT id FROM questions WHERE course_id=?", f.course).length,
    0,
  );
});
test("initial preparation publishes the first reviewed pair, hides keys, and completes a persistent six-question set", async () => {
  const f = await fixture(),
    jobId = startPracticeJob(f.course, { lectureId: f.lecture });
  let early = false;
  const provider = fakeProvider({
    beforeCall(call) {
      if (call === 3) {
        const job = publicPracticeJob(f.course, jobId);
        assert.ok(job.sessionId);
        const session = publicSession(f.course, job.sessionId);
        assert.equal(session.questions.length, 2);
        assert.ok(
          session.questions.every(
            (q) =>
              q.solution === null &&
              q.feedback === null &&
              q.citations.length === 0,
          ),
        );
        early = true;
      }
    },
  });
  await Promise.all([
    queuePracticeJob(f.course, jobId, provider),
    queuePracticeJob(f.course, jobId, provider),
  ]);
  const job = publicPracticeJob(f.course, jobId);
  assert.equal(job.status, "ready");
  assert.ok(early);
  assert.equal(provider.calls, 6);
  assert.equal(publicSession(f.course, job.sessionId).questions.length, 6);
  assert.equal(startPracticeJob(f.course, { lectureId: f.lecture }), jobId);
  assert.throws(() => publicPracticeJob(f.other, jobId), /not found/);
  assert.equal(getConcept(f.course, f.concepts[0]).mastery.estimate, null);
});
test("completion evaluates evidence and prepares exactly one fresh adaptive next set without advancing away from results", async () => {
  const f = await fixture(),
    provider = fakeProvider(),
    initial = startPracticeJob(f.course, { lectureId: f.lecture });
  await queuePracticeJob(f.course, initial, provider);
  const parentId = publicPracticeJob(f.course, initial).sessionId;
  await answerAll(f.course, parentId, true);
  completeDiagnostic(f.course, parentId);
  const next = nextPracticeJob(f.course, parentId)!;
  assert.equal(nextPracticeJob(f.course, parentId), next);
  await queuePracticeJob(f.course, next, provider);
  const job = publicPracticeJob(f.course, next),
    parent = publicSession(f.course, parentId),
    child = publicSession(f.course, job.sessionId);
  assert.equal(parent.status, "completed");
  assert.ok(parent.questions[0].solution);
  assert.equal(child.status, "active");
  assert.equal(child.questions.length, 3);
  assert.ok(
    child.questions.every(
      (q) =>
        !parent.questions.some((p) => p.id === q.id) && q.solution === null,
    ),
  );
  assert.ok(
    child.practicePlan.targets.some(
      (t: any) => t.reason.includes("gap") || t.reason.includes("prerequisite"),
    ),
  );
  assert.equal(
    one(
      "SELECT count(*) AS n FROM practice_jobs WHERE parent_session_id=?",
      job.sessionId,
    )!.n,
    0,
    "No endless background chain",
  );
  assert.equal(
    one("SELECT count(*) AS n FROM attempts WHERE session_id=?", parentId)!.n,
    6,
  );
  await answerAll(f.course, job.sessionId);
  finishAnsweredSet(f.course, job.sessionId, provider);
  const follow = one(
    "SELECT id FROM practice_jobs WHERE parent_session_id=?",
    job.sessionId,
  )!.id;
  await queuePracticeJob(f.course, follow, provider);
  assert.equal(publicSession(f.course, job.sessionId).status, "completed");
  finishAnsweredSet(f.course, job.sessionId, provider);
  assert.equal(
    one(
      "SELECT count(*) AS n FROM practice_jobs WHERE parent_session_id=?",
      job.sessionId,
    )!.n,
    1,
  );
});
test("paused and interrupted jobs resume saved pairs, including a stale process lease", async () => {
  const f = await fixture(),
    jobId = startPracticeJob(f.course, { lectureId: f.lecture });
  const provider = fakeProvider({
    beforeCall(call) {
      if (call === 3) pausePracticeJob(f.course, jobId);
    },
  });
  await queuePracticeJob(f.course, jobId, provider);
  const paused = publicPracticeJob(f.course, jobId),
    saved = publicSession(f.course, paused.sessionId).questions.map(
      (q) => q.id,
    );
  assert.equal(paused.status, "paused");
  assert.equal(saved.length, 2);
  resumePracticeJob(f.course, jobId);
  run(
    "UPDATE practice_jobs SET status='running',worker='exited-process',lease_until=? WHERE id=?",
    new Date(0).toISOString(),
    jobId,
  );
  const fresh = fakeProvider();
  await queuePracticeJob(f.course, jobId, fresh);
  const ready = publicPracticeJob(f.course, jobId);
  assert.equal(ready.status, "ready");
  assert.equal(fresh.calls, 4);
  assert.deepEqual(
    publicSession(f.course, ready.sessionId)
      .questions.slice(0, 2)
      .map((q) => q.id),
    saved,
  );
});
test("a failing sixth question preserves five usable questions and resumes only the sixth", async () => {
  const f = await fixture(),
    jobId = startPracticeJob(f.course, { lectureId: f.lecture });
  const bad = fakeProvider({
    reject: (slot, round) => slot === 1 && round >= 3,
  });
  await queuePracticeJob(f.course, jobId, bad);
  const interrupted = publicPracticeJob(f.course, jobId);
  assert.equal(interrupted.status, "error");
  const five = publicSession(f.course, interrupted.sessionId).questions.map(
    (q) => q.id,
  );
  assert.equal(five.length, 5);
  resumePracticeJob(f.course, jobId);
  const fresh = fakeProvider();
  await queuePracticeJob(f.course, jobId, fresh);
  const resumed = publicPracticeJob(f.course, jobId);
  assert.equal(resumed.status, "ready");
  assert.equal(fresh.calls, 2);
  assert.deepEqual(
    publicSession(f.course, resumed.sessionId)
      .questions.slice(0, 5)
      .map((q) => q.id),
    five,
  );
});
test("provider failures become persistent actionable job errors without fabricated questions or repeated polling calls", async () => {
  const f = await fixture(),
    jobId = startPracticeJob(f.course, { lectureId: f.lecture });
  let calls = 0;
  const generate: typeof structured = async () => {
    calls++;
    throw new Error("Sign in to the tutor provider");
  };
  await queuePracticeJob(f.course, jobId, { generate });
  assert.equal(publicPracticeJob(f.course, jobId).status, "error");
  await queuePracticeJob(f.course, jobId, { generate });
  assert.equal(calls, 1);
  assert.equal(
    all("SELECT id FROM questions WHERE course_id=?", f.course).length,
    0,
  );
  assert.equal(
    all("SELECT id FROM attempts WHERE course_id=?", f.course).length,
    0,
  );
});
test("automatic preparation respects pause preference and never fabricates evidence for an empty completion", async () => {
  const f = await fixture(),
    plan = smallPlan(f),
    provider = fakeProvider();
  const ids = await questionsForPlan(f.course, plan, undefined, provider),
    sid = createAssessment(f.course, ids, "learning", undefined, plan);
  completeDiagnostic(f.course, sid);
  assert.equal(nextPracticeJob(f.course, sid), null);
  const sid2 = createAssessment(f.course, ids, "learning", undefined, plan);
  await answerAll(f.course, sid2);
  completeDiagnostic(f.course, sid2);
  setPreference(`automaticPractice:${f.course}`, false);
  assert.equal(nextPracticeJob(f.course, sid2), null);
});
test("balanced diagnostics rotate omitted topics and focused sets retain a topic coverage slot", async () => {
  const f = await fixture(8),
    plan = screeningPlan(f.course, f.concepts, f.lecture),
    provider = fakeProvider();
  const first = new Set(plan.targets.map((t) => t.conceptId));
  assert.equal(first.size, 6);
  const missing = f.concepts.filter((cid) => !first.has(cid));
  const ids = await questionsForPlan(f.course, plan, undefined, provider),
    sid = createAssessment(f.course, ids, "learning", undefined, plan);
  await answerAll(f.course, sid);
  completeDiagnostic(f.course, sid);
  const second = screeningPlan(f.course, f.concepts, f.lecture);
  assert.ok(
    missing.every((cid) => second.targets.some((t) => t.conceptId === cid)),
  );
  const focused = focusedPlan(f.course, f.concepts, 3, "auto");
  assert.ok(new Set(focused.targets.map((t) => t.conceptId)).size >= 2);
  assert.ok(
    knowledgeProfile(f.course, f.concepts).some(
      (item) => item.state === "untested",
    ),
  );
});
test("stretch checks rotate across topics over completed diagnostics", async () => {
  const f = await fixture(),
    provider = fakeProvider(),
    stretchTopics = new Set<string>();
  for (let round = 0; round < 3; round++) {
    const plan = screeningPlan(f.course, f.concepts, f.lecture);
    stretchTopics.add(
      plan.targets.find((target) => target.difficulty === "hard")!.conceptId,
    );
    const ids = await questionsForPlan(f.course, plan, undefined, provider),
      sid = createAssessment(f.course, ids, "learning", undefined, plan);
    await answerAll(f.course, sid);
    completeDiagnostic(f.course, sid);
  }
  assert.equal(stretchTopics.size, 3);
});
test.after(() => {
  sqlite.close();
  fs.rmSync(root, { recursive: true, force: true });
});
