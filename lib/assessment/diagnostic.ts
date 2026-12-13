import { all, now, one, owned, run, sqlite, type Row } from "../db";
import { checksFor, knowledgeProfile, prepareChecks } from "./knowledge";
import { generateQuestions, publicSession } from "./engine";
import { advancePractice } from "./interactions";
import {
  conceptualScreeningPlan,
  conceptualLookaheadTargets,
  nextConceptualTarget,
  randomPracticePlan,
} from "./conceptual";
import type {
  PracticePlan,
  PracticeTarget,
  PracticeDifficulty,
} from "./adaptive";
import {
  reviewedQuestionIsCurrent,
  type GenerationOptions,
} from "./generation";

function coverage(courseId: string, scope: string[]) {
  const rows = all(
    "SELECT k.id,k.concept_id,count(DISTINCT a.id) AS attempts FROM knowledge_checks k LEFT JOIN question_knowledge q ON q.check_id=k.id LEFT JOIN attempts a ON a.question_id=q.question_id WHERE k.course_id=? GROUP BY k.id",
    courseId,
  );
  const counts = new Map(rows.map((row) => [row.id, Number(row.attempts)]));
  const topics = new Map(
    scope.map((cid) => [
      cid,
      rows
        .filter((row) => row.concept_id === cid)
        .reduce((n, row) => n + Number(row.attempts), 0),
    ]),
  );
  return { counts, topics };
}

export function isDiagnostic(session: Row) {
  return (
    session.practice_kind === "diagnostic" &&
    JSON.parse(session.practice_plan || "{}").diagnosticVersion === 2
  );
}
export function screeningPlan(
  courseId: string,
  scope: string[],
  lectureId?: string,
): PracticePlan {
  const checks = checksFor(courseId, scope),
    profile = knowledgeProfile(courseId, scope);
  if (!checks.length)
    throw new Error(
      "Prepare specific knowledge checks before starting the diagnostic",
    );
  const ordered = scope.flatMap((cid) =>
    checks
      .filter((check) => check.concept_id === cid)
      .sort(
        (a, b) =>
          profile.find((p) => p.id === a.id)!.independentAttempts -
          profile.find((p) => p.id === b.id)!.independentAttempts,
      ),
  );
  const preferences = [
    ["conceptual", "recall", "application", "derivation", "transfer"],
    ["application", "derivation", "conceptual", "transfer", "recall"],
    ["conceptual", "recall", "application", "derivation", "transfer"],
    ["application", "derivation", "transfer", "conceptual", "recall"],
    ["application", "derivation", "transfer", "conceptual", "recall"],
    ["transfer", "derivation", "application", "conceptual", "recall"],
  ];
  const usedChecks = new Set<string>(),
    usedConcepts = new Set<string>();
  const history = coverage(courseId, scope);
  const stretchCoverage = new Map(
    scope.map((cid) => [
      cid,
      profile
        .filter((check) => check.concept_id === cid)
        .reduce(
          (n, check) =>
            n +
            check.reasoningLevels.find((level) => level.level === "hard")!
              .attempted,
          0,
        ),
    ]),
  );
  const rounds = all(
    "SELECT practice_plan FROM assessment_sessions WHERE course_id=? AND status='completed'",
    courseId,
  ).filter((s) =>
    JSON.parse(s.practice_plan).scope?.some((cid: string) =>
      scope.includes(cid),
    ),
  ).length;
  const rotation = [
    ...scope.slice(rounds % scope.length),
    ...scope.slice(0, rounds % scope.length),
  ];
  const levels = [
    "easy",
    "medium",
    "easy",
    "medium",
    "medium",
    "hard",
  ] as const;
  return {
    diagnosticVersion: 2,
    baselineCount: 6,
    maxFollowups: 4,
    lectureId,
    scope,
    kind: "diagnostic",
    difficulty: "auto",
    targets: [5, 0, 1, 2, 3, 4]
      .map((index): PracticeTarget & { slot: number } => {
        const difficulty = levels[index];
        let candidates = ordered.filter((check) => !usedChecks.has(check.id));
        if (!candidates.length) candidates = [...ordered];
        const uncovered = candidates.filter(
          (check) => !usedConcepts.has(check.concept_id),
        );
        if (uncovered.length) candidates = uncovered;
        candidates.sort(
          (a, b) =>
            (history.topics.get(a.concept_id) || 0) -
              (history.topics.get(b.concept_id) || 0) ||
            (difficulty === "hard"
              ? (stretchCoverage.get(a.concept_id) || 0) -
                (stretchCoverage.get(b.concept_id) || 0)
              : 0) ||
            (history.counts.get(a.id) || 0) - (history.counts.get(b.id) || 0) ||
            preferences[index].indexOf(a.skill) -
              preferences[index].indexOf(b.skill) ||
            rotation.indexOf(a.concept_id) - rotation.indexOf(b.concept_id),
        );
        const check = candidates[0];
        usedChecks.add(check.id);
        usedConcepts.add(check.concept_id);
        return {
          slot: index,
          knowledgeId: check.id,
          conceptId: check.concept_id,
          skill: check.skill,
          focus: check.title,
          reason: "Sample this specific ability at a distinct reasoning level.",
          difficulty,
          purpose: "screen",
          responseStyle: [1, 4, 5].includes(index) ? "constructed" : "choice",
        };
      })
      .sort((a, b) => a.slot - b.slot)
      .map(({ slot, ...target }) => target),
  };
}
export function followupTargets(
  courseId: string,
  session: Row,
): PracticeTarget[] {
  const plan = JSON.parse(session.practice_plan) as PracticePlan,
    ids = JSON.parse(session.question_ids) as string[],
    state = JSON.parse(session.practice_state);
  if (plan.conceptualPolicy === 3) {
    const target = nextConceptualTarget(courseId, plan, session);
    return target ? [target] : [];
  }
  const profile = knowledgeProfile(courseId, plan.scope, true);
  const asked = all(
    "SELECT k.check_id,q.id FROM question_knowledge k JOIN questions q ON q.id=k.question_id JOIN json_each(?) j ON j.value=q.id WHERE k.course_id=?",
    session.question_ids,
    courseId,
  );
  const candidates = profile
    .map((check) => {
      const inSession = asked.filter((q) => q.check_id === check.id);
      const attempt = check.evidence.find(
        (e) => e.sessionId === session.id && e.independent,
      );
      const unsure = inSession.some((q) => state.unsure?.[q.id]);
      const answered = !!attempt || unsure;
      const followups = plan.targets
        .slice(plan.baselineCount || 6)
        .filter((t) => t.knowledgeId === check.id).length;
      let priority = !answered
        ? 10
        : unsure
          ? 75
          : attempt!.correctness < 0.8
            ? attempt!.confidence === 3
              ? 95
              : 85
            : attempt!.confidence === 1
              ? 70
              : attempt!.difficulty === "easy"
                ? 65
                : 55;
      if (["strength", "needs_practice"].includes(check.state)) priority -= 60;
      priority -= followups * 35;
      const purpose: PracticeTarget["purpose"] =
        unsure || (attempt && attempt.correctness < 0.8)
          ? "isolate"
          : attempt?.difficulty === "easy"
            ? "apply"
            : "confirm";
      return { check, attempt, unsure, priority, purpose, followups };
    })
    .sort((a, b) => b.priority - a.priority);
  const result: PracticeTarget[] = [];
  for (const item of candidates) {
    if (item.followups >= 2 || item.priority < 0) continue;
    let check = item.check;
    let purpose: PracticeTarget["purpose"] = item.purpose;
    if (purpose === "isolate" && item.attempt?.difficulty !== "easy") {
      const prerequisite = one(
        "SELECT k.* FROM knowledge_prerequisites p JOIN knowledge_checks k ON k.id=p.prerequisite_id WHERE p.course_id=? AND p.check_id=? ORDER BY k.rowid LIMIT 1",
        courseId,
        check.id,
      );
      if (
        prerequisite &&
        knowledgeProfile(courseId, [prerequisite.concept_id], true).find(
          (item) => item.id === prerequisite.id,
        )?.state !== "strength" &&
        !plan.targets
          .slice(plan.baselineCount || 6)
          .some((t) => t.knowledgeId === prerequisite.id)
      ) {
        check = { ...check, ...prerequisite };
        purpose = "prerequisite";
      }
    }
    if (result.some((t) => t.knowledgeId === check.id)) continue;
    result.push({
      knowledgeId: check.id,
      conceptId: check.concept_id,
      skill: check.skill,
      focus: check.title,
      purpose,
      responseStyle:
        purpose === "isolate" || purpose === "prerequisite"
          ? "choice"
          : "constructed",
      difficulty:
        purpose === "isolate" || purpose === "prerequisite"
          ? "easy"
          : item.attempt?.difficulty === "hard"
            ? "hard"
            : "medium",
      reason:
        purpose === "prerequisite"
          ? `Check whether ${check.title} explains the difficulty; no weakness is assumed.`
          : item.unsure
            ? "Investigate your reported uncertainty with a fresh short check."
            : item.attempt?.correctness! < 0.8
              ? "Isolate a possible error using a fresh example; one miss is not an established misconception."
              : item.attempt?.confidence === 1
                ? "Verify a low-confidence answer using another example."
                : "Confirm understanding beyond an easy or recognition-only answer.",
    });
  }
  return result.slice(0, 4);
}
export function focusedPlan(
  courseId: string,
  scope: string[],
  count: number,
  difficulty: PracticeDifficulty,
  parentSessionId?: string,
  lectureId?: string,
  knowledgeIds?: string[],
  policyVersion?: number,
): PracticePlan {
  const profile = knowledgeProfile(
    courseId,
    scope,
    false,
    policyVersion,
  ).filter((check) => !knowledgeIds || knowledgeIds.includes(check.id));
  if (!profile.length)
    throw new Error("Prepare specific knowledge checks first");
  const order = {
    needs_practice: 5,
    possible_gap: 4,
    needs_confirmation: 3,
    untested: 2,
    strength: 1,
  };
  profile.sort(
    (a, b) =>
      order[b.state as keyof typeof order] -
      order[a.state as keyof typeof order],
  );
  const history = coverage(courseId, scope);
  const chosen: typeof profile = [];
  const used = new Set<string>();
  for (let index = 0; index < count; index++) {
    let candidates = profile.filter((check) => !used.has(check.id));
    if (!candidates.length) candidates = [...profile];
    // Reserve a coverage slot alongside adaptive remediation. A topic with
    // more ability labels must not crowd other topics out of every set.
    if (!knowledgeIds && index === count - 1 && count > 1)
      candidates.sort(
        (a, b) =>
          Number(chosen.some((c) => c.concept_id === a.concept_id)) -
            Number(chosen.some((c) => c.concept_id === b.concept_id)) ||
          (history.topics.get(a.concept_id) || 0) -
            (history.topics.get(b.concept_id) || 0) ||
          (history.counts.get(a.id) || 0) - (history.counts.get(b.id) || 0),
      );
    const check = candidates[0];
    chosen.push(check);
    used.add(check.id);
  }
  return {
    diagnosticVersion: 2,
    scope,
    kind: "targeted",
    difficulty,
    parentSessionId,
    lectureId,
    targets: chosen.map((check) => {
      const weak = ["needs_practice", "possible_gap"].includes(check.state);
      return {
        knowledgeId: check.id,
        conceptId: check.concept_id,
        skill: check.skill,
        focus: check.title,
        purpose: weak && !check.needsApplicationCheck ? "isolate" : "confirm",
        responseStyle:
          weak && !check.needsApplicationCheck ? "choice" : "constructed",
        difficulty:
          difficulty === "easier" ||
          (difficulty === "auto" &&
            (check.state === "untested" ||
              (weak && !check.needsApplicationCheck)))
            ? "easy"
            : difficulty === "harder"
              ? "hard"
              : check.state === "strength"
                ? "hard"
                : "medium",
        reason:
          check.state === "untested"
            ? "Assess an uncovered ability before inferring its level."
            : check.nextCheck,
      };
    }),
  };
}
function unusedQuestion(
  courseId: string,
  target: PracticeTarget,
  reserved: string[] = [],
) {
  return all(
    "SELECT q.id,q.format,q.difficulty FROM questions q JOIN question_knowledge k ON k.question_id=q.id WHERE k.course_id=? AND k.check_id=? AND (? OR q.difficulty=?) AND json_extract(q.practice_meta,'$.purpose')=? AND NOT EXISTS(SELECT 1 FROM assessment_sessions s,json_each(s.question_ids) j WHERE s.course_id=? AND j.value=q.id) ORDER BY CASE WHEN q.difficulty=? THEN 0 ELSE 1 END,q.validated_at",
    courseId,
    target.knowledgeId,
    Number(!!target.allowedDifficultyLevels),
    target.difficulty,
    target.purpose,
    courseId,
    target.difficulty,
  ).find(
    (q) =>
      !reserved.includes(q.id) &&
      (!target.allowedDifficultyLevels ||
        target.allowedDifficultyLevels.includes(q.difficulty)) &&
      reviewedQuestionIsCurrent(courseId, q.id, target) &&
      (target.responseStyle !== "choice" ||
        ["single_select", "multi_select"].includes(q.format)) &&
      (target.responseStyle !== "constructed" ||
        !["single_select", "multi_select", "true_false"].includes(q.format)),
  )?.id as string | undefined;
}
async function selectQuestionsForPlan(
  courseId: string,
  plan: PracticePlan,
  signal?: AbortSignal,
  options?: GenerationOptions,
) {
  const selected: (string | undefined)[] = [],
    reserved: string[] = [];
  for (const target of plan.targets) {
    const question = unusedQuestion(courseId, target, reserved);
    selected.push(question);
    if (question) reserved.push(question);
  }
  const missing = plan.targets.filter((_, i) => !selected[i]);
  const missingIndices = plan.targets
    .map((_, index) => index)
    .filter((index) => !selected[index]);
  selected.forEach((qid, index) => {
    if (qid) options?.onAccepted?.(index, qid);
  });
  if (missing.length) {
    const generated = await generateQuestions(
      courseId,
      plan.scope,
      missing.length,
      signal,
      { ...plan, targets: missing },
      {
        ...options,
        onAccepted(index, qid) {
          options?.onAccepted?.(missingIndices[index], qid);
        },
      },
    );
    let index = 0;
    for (let i = 0; i < selected.length; i++)
      if (!selected[i]) selected[i] = generated[index++];
  }
  return selected as string[];
}
const bankRuntime = globalThis as typeof globalThis & {
  studygraphBankQueues?: Map<string, Promise<void>>;
};
const bankQueues = (bankRuntime.studygraphBankQueues ||= new Map());
export async function questionsForPlan(
  courseId: string,
  plan: PracticePlan,
  signal?: AbortSignal,
  options?: GenerationOptions,
) {
  signal?.throwIfAborted();
  const previous = bankQueues.get(courseId) || Promise.resolve();
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = previous.catch(() => {}).then(() => held);
  bankQueues.set(courseId, tail);
  void tail.then(() => {
    if (bankQueues.get(courseId) === tail) bankQueues.delete(courseId);
  });
  let stop!: () => void;
  const aborted = new Promise<never>((_, reject) => {
    stop = () => reject(signal?.reason);
    signal?.addEventListener("abort", stop, { once: true });
  });
  try {
    await Promise.race([previous, aborted]);
    signal?.throwIfAborted();
    return await selectQuestionsForPlan(courseId, plan, signal, options);
  } finally {
    signal?.removeEventListener("abort", stop);
    release();
  }
}
const runtime = globalThis as typeof globalThis & {
  studygraphDiagnosticJobs?: Map<string, Promise<void>>;
  studygraphDiagnosticAborts?: Map<string, AbortController>;
};
const jobs = (runtime.studygraphDiagnosticJobs ||= new Map());
const aborts = (runtime.studygraphDiagnosticAborts ||= new Map());
function preparationState(courseId: string, sessionId: string, changes: Row) {
  const session = owned("assessment_sessions", courseId, sessionId);
  run(
    "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
    JSON.stringify({ ...JSON.parse(session.practice_state), ...changes }),
    sessionId,
  );
}
export function queueDiagnosticPreparation(
  courseId: string,
  sessionId: string,
) {
  const session = owned("assessment_sessions", courseId, sessionId);
  if (
    !isDiagnostic(session) ||
    session.status !== "active" ||
    JSON.parse(session.practice_state).paused
  )
    return Promise.resolve();
  const key = `${courseId}:${sessionId}`;
  if (jobs.has(key)) return jobs.get(key)!;
  const controller = new AbortController();
  aborts.set(key, controller);
  const job = (async () => {
    preparationState(courseId, sessionId, {
      preparing: true,
      preparationError: null,
    });
    // Recheck after the first batch: the learner may have answered more while it ran.
    for (let round = 0; round < 2; round++) {
      const current = owned("assessment_sessions", courseId, sessionId);
      if (current.status !== "active") break;
      const plan = JSON.parse(current.practice_plan) as PracticePlan;
      if (
        !plan.conceptualPolicy &&
        JSON.parse(current.question_ids).length >= 10
      )
        break;
      const attempts = one(
        "SELECT count(*) AS n FROM attempts WHERE session_id=?",
        sessionId,
      )!.n;
      if (
        !plan.conceptualPolicy &&
        !attempts &&
        !Object.keys(JSON.parse(current.practice_state).unsure || {}).length
      )
        break;
      const targets = (
        plan.conceptualPolicy === 3
          ? conceptualLookaheadTargets(courseId, current)
          : followupTargets(courseId, current)
      )
        .filter((target) => !unusedQuestion(courseId, target))
        .slice(0, 2);
      if (!targets.length) break;
      await questionsForPlan(courseId, { ...plan, targets }, controller.signal);
    }
  })()
    .catch(() => {
      if (!controller.signal.aborted)
        preparationState(courseId, sessionId, {
          preparationError:
            "The tutor could not prepare a follow-up. Continue to retry, or finish to see your saved results.",
        });
    })
    .finally(() => {
      preparationState(courseId, sessionId, { preparing: false });
      jobs.delete(key);
      aborts.delete(key);
    });
  jobs.set(key, job);
  return job;
}
export function completeDiagnostic(
  courseId: string,
  sessionId: string,
  reason = "finished_early",
) {
  const session = owned("assessment_sessions", courseId, sessionId);
  if (!isDiagnostic(session)) throw new Error("This is not a quick diagnostic");
  aborts.get(`${courseId}:${sessionId}`)?.abort();
  run(
    "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
    JSON.stringify({
      ...JSON.parse(session.practice_state),
      finishReason: reason,
    }),
    sessionId,
  );
  run(
    "UPDATE assessment_sessions SET status='completed',completed_at=? WHERE course_id=? AND id=? AND status='active'",
    now(),
    courseId,
    sessionId,
  );
  return publicSession(courseId, sessionId);
}
export function pauseDiagnosticPreparation(
  courseId: string,
  sessionId: string,
) {
  owned("assessment_sessions", courseId, sessionId);
  aborts.get(`${courseId}:${sessionId}`)?.abort();
}
export async function advanceDiagnostic(
  courseId: string,
  sessionId: string,
  questionId: string,
  signal?: AbortSignal,
) {
  let session = owned("assessment_sessions", courseId, sessionId);
  if (!isDiagnostic(session)) throw new Error("This is not a quick diagnostic");
  if (JSON.parse(session.practice_plan).conceptualPolicy === 3) {
    return advanceConceptualDiagnostic(courseId, sessionId, questionId, signal);
  }
  const ids = JSON.parse(session.question_ids),
    state = JSON.parse(session.practice_state),
    index = state.index || 0;
  if (!ids.includes(questionId))
    throw new Error("Question is outside diagnostic");
  if (session.status !== "active" || ids[index] !== questionId)
    return publicSession(courseId, sessionId);
  if (index < ids.length - 1)
    return sqlite.transaction(() => {
      const latest = owned("assessment_sessions", courseId, sessionId);
      return JSON.parse(latest.question_ids)[
        JSON.parse(latest.practice_state).index || 0
      ] === questionId
        ? advancePractice(courseId, sessionId)
        : publicSession(courseId, sessionId);
    })();
  if (
    !state.unsure?.[questionId] &&
    !one(
      "SELECT id FROM attempts WHERE session_id=? AND question_id=?",
      sessionId,
      questionId,
    )
  )
    throw new Error("Answer or choose ‘I’m not sure’ before continuing");
  const initialCount = JSON.parse(session.practice_plan).baselineCount || 6;
  if (ids.length < initialCount) {
    const { currentPracticeJob, queuePracticeJob } = await import("./jobs");
    const job = currentPracticeJob(courseId, sessionId);
    if (job) {
      await queuePracticeJob(courseId, job.id);
      signal?.throwIfAborted();
      const fresh = owned("assessment_sessions", courseId, sessionId);
      if (JSON.parse(fresh.question_ids).length > index + 1)
        return advancePractice(courseId, sessionId);
      throw new Error(
        "The next question is still being prepared. Your answer is saved; resume preparation to continue or view your results now.",
      );
    }
  }
  if (ids.length >= 10) return completeDiagnostic(courseId, sessionId);
  await queueDiagnosticPreparation(courseId, sessionId);
  signal?.throwIfAborted();
  session = owned("assessment_sessions", courseId, sessionId);
  if (session.status !== "active") return publicSession(courseId, sessionId);
  const target = followupTargets(courseId, session)[0];
  if (!target) return completeDiagnostic(courseId, sessionId);
  const plan = JSON.parse(session.practice_plan) as PracticePlan;
  const [qid] = await questionsForPlan(
    courseId,
    { ...plan, targets: [target] },
    signal,
  );
  signal?.throwIfAborted();
  return sqlite.transaction(() => {
    const current = owned("assessment_sessions", courseId, sessionId),
      currentIds = JSON.parse(current.question_ids),
      currentState = JSON.parse(current.practice_state);
    if (
      current.status !== "active" ||
      currentIds[currentState.index || 0] !== questionId
    )
      return publicSession(courseId, sessionId);
    const currentPlan = JSON.parse(current.practice_plan);
    currentPlan.targets.push(target);
    currentPlan.scope = [...new Set([...currentPlan.scope, target.conceptId])];
    run(
      "UPDATE assessment_sessions SET question_ids=?,practice_plan=?,practice_state=? WHERE id=?",
      JSON.stringify([...currentIds, qid]),
      JSON.stringify(currentPlan),
      JSON.stringify({ ...currentState, index: index + 1 }),
      sessionId,
    );
    return publicSession(courseId, sessionId);
  })();
}
export async function newKnowledgePlan(
  courseId: string,
  scope: string[],
  kind: "diagnostic" | "targeted" | "random",
  count: number,
  difficulty: PracticeDifficulty,
  lectureId?: string,
  parentSessionId?: string,
  signal?: AbortSignal,
  knowledgeIds?: string[],
  policyVersion?: 3,
) {
  for (const checkId of knowledgeIds || []) {
    if (
      !scope.includes(owned("knowledge_checks", courseId, checkId).concept_id)
    )
      throw new Error("Knowledge check is outside the selected scope");
  }
  await prepareChecks(courseId, scope, signal, undefined, policyVersion);
  if (kind === "random")
    return randomPracticePlan(
      courseId,
      scope,
      count,
      difficulty,
      parentSessionId,
      lectureId,
    );
  if (kind === "diagnostic" && policyVersion === 3)
    return conceptualScreeningPlan(courseId, scope, lectureId);
  return kind === "diagnostic"
    ? screeningPlan(courseId, scope, lectureId)
    : {
        ...focusedPlan(
          courseId,
          scope,
          count,
          difficulty,
          parentSessionId,
          lectureId,
          knowledgeIds,
          policyVersion,
        ),
        ...(policyVersion ? { conceptualPolicy: policyVersion } : {}),
      };
}

async function advanceConceptualDiagnostic(
  courseId: string,
  sessionId: string,
  questionId: string,
  signal?: AbortSignal,
) {
  let session = owned("assessment_sessions", courseId, sessionId);
  if (session.status !== "active") return publicSession(courseId, sessionId);
  const ids: string[] = JSON.parse(session.question_ids),
    state = JSON.parse(session.practice_state),
    index = state.index || 0;
  if (ids[index] !== questionId) return publicSession(courseId, sessionId);
  if (
    !state.unsure?.[questionId] &&
    !one(
      "SELECT id FROM attempts WHERE session_id=? AND question_id=?",
      sessionId,
      questionId,
    )
  )
    throw new Error("Answer or choose ‘I’m not sure’ before continuing.");
  if (index < ids.length - 1) return advancePractice(courseId, sessionId);
  const { conceptualDiagnosticSnapshot } = await import("./conceptual");
  const snapshot = conceptualDiagnosticSnapshot(courseId, session);
  if (snapshot.complete)
    return completeDiagnostic(courseId, sessionId, snapshot.reason);
  await queueDiagnosticPreparation(courseId, sessionId);
  signal?.throwIfAborted();
  session = owned("assessment_sessions", courseId, sessionId);
  if (session.status !== "active") return publicSession(courseId, sessionId);
  const plan = JSON.parse(session.practice_plan) as PracticePlan,
    target = nextConceptualTarget(courseId, plan, session);
  if (!target)
    return completeDiagnostic(courseId, sessionId, "initial_profile_ready");
  const [qid] = await questionsForPlan(
    courseId,
    { ...plan, targets: [target] },
    signal,
  );
  signal?.throwIfAborted();
  return sqlite.transaction(() => {
    const current = owned("assessment_sessions", courseId, sessionId),
      latest = JSON.parse(current.practice_state);
    if (
      current.status !== "active" ||
      JSON.parse(current.question_ids)[latest.index || 0] !== questionId
    )
      return publicSession(courseId, sessionId);
    const freshPlan = JSON.parse(current.practice_plan);
    freshPlan.targets.push({
      ...target,
      difficulty: owned("questions", courseId, qid).difficulty,
    });
    run(
      "UPDATE assessment_sessions SET question_ids=?,practice_plan=?,practice_state=? WHERE id=?",
      JSON.stringify([...ids, qid]),
      JSON.stringify(freshPlan),
      JSON.stringify({ ...latest, index: index + 1 }),
      sessionId,
    );
    return publicSession(courseId, sessionId);
  })();
}
