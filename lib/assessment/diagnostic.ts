import { all, now, one, owned, run, sqlite, type Row } from "../db";
import { checksFor, knowledgeProfile, prepareChecks } from "./knowledge";
import { generateQuestions, publicSession } from "./engine";
import { advancePractice } from "./interactions";
import type {
  PracticePlan,
  PracticeTarget,
  PracticeDifficulty,
} from "./adaptive";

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
    targets: levels.map((difficulty, index) => {
      let candidates = ordered.filter((check) => !usedChecks.has(check.id));
      if (!candidates.length) candidates = [...ordered];
      const uncovered = candidates.filter(
        (check) => !usedConcepts.has(check.concept_id),
      );
      if (uncovered.length) candidates = uncovered;
      candidates.sort(
        (a, b) =>
          preferences[index].indexOf(a.skill) -
          preferences[index].indexOf(b.skill),
      );
      const check = candidates[0];
      usedChecks.add(check.id);
      usedConcepts.add(check.concept_id);
      return {
        knowledgeId: check.id,
        conceptId: check.concept_id,
        skill: check.skill,
        focus: check.title,
        reason: "Sample this specific ability at a distinct reasoning level.",
        difficulty,
        purpose: "screen",
        responseStyle: [1, 4, 5].includes(index) ? "constructed" : "choice",
      };
    }),
  };
}
export function followupTargets(
  courseId: string,
  session: Row,
): PracticeTarget[] {
  const plan = JSON.parse(session.practice_plan) as PracticePlan,
    ids = JSON.parse(session.question_ids) as string[],
    state = JSON.parse(session.practice_state);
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
): PracticePlan {
  const profile = knowledgeProfile(courseId, scope).filter(
    (check) => !knowledgeIds || knowledgeIds.includes(check.id),
  );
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
  return {
    diagnosticVersion: 2,
    scope,
    kind: "targeted",
    difficulty,
    parentSessionId,
    lectureId,
    targets: Array.from({ length: count }, (_, index) => {
      const check = profile[index % profile.length],
        weak = ["needs_practice", "possible_gap"].includes(check.state);
      return {
        knowledgeId: check.id,
        conceptId: check.concept_id,
        skill: check.skill,
        focus: check.title,
        purpose: weak && !check.needsApplicationCheck ? "isolate" : "confirm",
        responseStyle:
          weak && !check.needsApplicationCheck ? "choice" : "constructed",
        difficulty:
          difficulty === "easier" || (weak && !check.needsApplicationCheck)
            ? "easy"
            : difficulty === "harder"
              ? "hard"
              : "medium",
        reason: check.nextCheck,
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
    "SELECT q.id,q.format FROM questions q JOIN question_knowledge k ON k.question_id=q.id WHERE k.course_id=? AND k.check_id=? AND q.difficulty=? AND json_extract(q.practice_meta,'$.purpose')=? AND NOT EXISTS(SELECT 1 FROM assessment_sessions s,json_each(s.question_ids) j WHERE s.course_id=? AND j.value=q.id) ORDER BY q.validated_at",
    courseId,
    target.knowledgeId,
    target.difficulty,
    target.purpose,
    courseId,
  ).find(
    (q) =>
      !reserved.includes(q.id) &&
      (target.responseStyle !== "choice" ||
        ["single_select", "multi_select"].includes(q.format)) &&
      (target.responseStyle !== "constructed" ||
        !["single_select", "multi_select", "true_false"].includes(q.format)),
  )?.id as string | undefined;
}
export async function questionsForPlan(
  courseId: string,
  plan: PracticePlan,
  signal?: AbortSignal,
) {
  const selected: (string | undefined)[] = [],
    reserved: string[] = [];
  for (const target of plan.targets) {
    const question = unusedQuestion(courseId, target, reserved);
    selected.push(question);
    if (question) reserved.push(question);
  }
  const missing = plan.targets.filter((_, i) => !selected[i]);
  if (missing.length) {
    const generated = await generateQuestions(
      courseId,
      plan.scope,
      missing.length,
      signal,
      { ...plan, targets: missing },
    );
    let index = 0;
    for (let i = 0; i < selected.length; i++)
      if (!selected[i]) selected[i] = generated[index++];
  }
  return selected as string[];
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
  if (!isDiagnostic(session) || session.status !== "active")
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
      if (JSON.parse(current.question_ids).length >= 10) break;
      const attempts = one(
        "SELECT count(*) AS n FROM attempts WHERE session_id=?",
        sessionId,
      )!.n;
      if (
        !attempts &&
        !Object.keys(JSON.parse(current.practice_state).unsure || {}).length
      )
        break;
      const pool = one(
        "SELECT count(*) AS n FROM questions q JOIN question_knowledge k ON k.question_id=q.id JOIN knowledge_checks c ON c.id=k.check_id WHERE k.course_id=? AND c.concept_id IN (SELECT value FROM json_each(?)) AND NOT EXISTS(SELECT 1 FROM assessment_sessions s,json_each(s.question_ids) j WHERE s.course_id=? AND j.value=q.id)",
        courseId,
        JSON.stringify(plan.scope),
        courseId,
      )!.n;
      if (pool >= 4) break;
      const targets = followupTargets(courseId, current)
        .filter((target) => !unusedQuestion(courseId, target))
        .slice(0, Math.min(2, 4 - pool));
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
export function completeDiagnostic(courseId: string, sessionId: string) {
  const session = owned("assessment_sessions", courseId, sessionId);
  if (!isDiagnostic(session)) throw new Error("This is not a quick diagnostic");
  aborts.get(`${courseId}:${sessionId}`)?.abort();
  run(
    "UPDATE assessment_sessions SET status='completed',completed_at=? WHERE course_id=? AND id=? AND status='active'",
    now(),
    courseId,
    sessionId,
  );
  return publicSession(courseId, sessionId);
}
export async function advanceDiagnostic(
  courseId: string,
  sessionId: string,
  questionId: string,
  signal?: AbortSignal,
) {
  let session = owned("assessment_sessions", courseId, sessionId);
  if (!isDiagnostic(session)) throw new Error("This is not a quick diagnostic");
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
  kind: "diagnostic" | "targeted",
  count: number,
  difficulty: PracticeDifficulty,
  lectureId?: string,
  parentSessionId?: string,
  signal?: AbortSignal,
  knowledgeIds?: string[],
) {
  for (const checkId of knowledgeIds || []) {
    if (
      !scope.includes(owned("knowledge_checks", courseId, checkId).concept_id)
    )
      throw new Error("Knowledge check is outside the selected scope");
  }
  await prepareChecks(courseId, scope, signal);
  return kind === "diagnostic"
    ? screeningPlan(courseId, scope, lectureId)
    : focusedPlan(
        courseId,
        scope,
        count,
        difficulty,
        parentSessionId,
        lectureId,
        knowledgeIds,
      );
}
