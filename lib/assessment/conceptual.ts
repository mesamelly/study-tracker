import { randomInt } from "node:crypto";
import { all, owned, type Row } from "../db";
import { checksFor, knowledgeProfile } from "./knowledge";
import type {
  PracticePlan,
  PracticeTarget,
  PracticeDifficulty,
} from "./adaptive";

export const conceptualPolicy = 3 as const;
export function diagnosticBudget(topicCount: number) {
  return {
    maxQuestions: Math.min(
      12,
      Math.max(3, topicCount + Math.min(4, Math.ceil(topicCount / 2))),
    ),
    targetMinutes: 6,
  };
}
export function conceptualDiagnosticSnapshot(courseId: string, session: Row) {
  const plan = JSON.parse(session.practice_plan) as PracticePlan,
    state = JSON.parse(session.practice_state);
  const ids: string[] = JSON.parse(session.question_ids);
  const profile = knowledgeProfile(courseId, plan.scope, true, 3);
  const attempts = all(
    "SELECT a.*,k.check_id,q.difficulty,q.family FROM attempts a JOIN questions q ON q.id=a.question_id JOIN question_knowledge k ON k.question_id=q.id WHERE a.course_id=? AND a.session_id=? ORDER BY a.rowid",
    courseId,
    session.id,
  );
  const uncertain = ids.filter((qid) => state.unsure?.[qid]);
  const topics = plan.scope.map((cid) => {
    const checks = profile.filter((check) => check.concept_id === cid);
    const evidence = checks.flatMap((check) =>
      check.evidence.filter((e) => e.sessionId === session.id && e.independent),
    );
    const unsureCount = uncertain.filter((qid) =>
      all(
        "SELECT k.concept_id FROM question_knowledge q JOIN knowledge_checks k ON k.id=q.check_id WHERE q.question_id=? AND k.course_id=?",
        qid,
        courseId,
      ).some((k) => k.concept_id === cid),
    ).length;
    const latest = evidence.sort((a, b) => b.at.localeCompare(a.at))[0];
    const observed = evidence.length + unsureCount;
    const clearApplication =
      !!latest &&
      latest.correctness >= 0.8 &&
      latest.difficulty !== "easy" &&
      latest.confidence !== 1;
    // This is an initial level finding, not a mastery transition. A pair that
    // identifies a gap is enough to move on without teaching it to mastery.
    const informative =
      observed >= 2 ||
      clearApplication ||
      (observed > 0 && checks.some((c) => c.state === "strength"));
    return {
      id: cid,
      title: owned("concepts", courseId, cid).title,
      observed,
      informative,
      latest,
      uncertain: unsureCount > 0,
      independentAnswers: evidence.length,
      confirmed:
        observed >= 2 ||
        (observed > 0 && checks.some((c) => c.state === "strength")),
    };
  });
  const answered = attempts.length + uncertain.length,
    budget = plan.diagnosticBudget || diagnosticBudget(plan.scope.length);
  const confirmationTarget = Math.min(
    2,
    Math.max(1, Math.floor(topics.length / 3)),
  );
  const enough =
    topics.every((topic) => topic.informative) &&
    topics.filter((topic) => topic.confirmed).length >= confirmationTarget;
  const complete = answered >= budget.maxQuestions || enough;
  return {
    answered,
    totalConcepts: topics.length,
    coveredConcepts: topics.filter((t) => t.observed > 0).length,
    maxQuestions: budget.maxQuestions,
    targetMinutes: budget.targetMinutes,
    complete,
    reason: enough ? "initial_profile_ready" : "question_budget",
    topics,
  };
}
function chooseCheck(courseId: string, scope: string[], cid: string) {
  const checks = checksFor(courseId, scope, 3).filter(
    (c) => c.concept_id === cid,
  );
  const profile = knowledgeProfile(courseId, [cid], true, 3);
  return checks.sort(
    (a, b) =>
      profile.find((c) => c.id === a.id)!.independentAttempts -
        profile.find((c) => c.id === b.id)!.independentAttempts ||
      ["conceptual", "application", "derivation", "transfer", "recall"].indexOf(
        a.skill,
      ) -
        [
          "conceptual",
          "application",
          "derivation",
          "transfer",
          "recall",
        ].indexOf(b.skill),
  )[0];
}
export function nextConceptualTarget(
  courseId: string,
  plan: PracticePlan,
  session?: Row,
): PracticeTarget | undefined {
  const snapshot = session
    ? conceptualDiagnosticSnapshot(courseId, session)
    : null;
  if (snapshot?.complete) return;
  const topicEvidence = snapshot?.topics;
  const unobserved = plan.scope.filter(
    (cid) => !topicEvidence?.find((t) => t.id === cid)?.observed,
  );
  const previous = knowledgeProfile(courseId, plan.scope, false, 3);
  unobserved.sort(
    (a, b) =>
      previous
        .filter((c) => c.concept_id === a)
        .reduce((n, c) => n + c.independentAttempts, 0) -
      previous
        .filter((c) => c.concept_id === b)
        .reduce((n, c) => n + c.independentAttempts, 0),
  );
  const topic = unobserved.length
    ? unobserved[0]
    : (
        topicEvidence
          ?.filter((t) => !t.informative)
          .sort((a, b) => a.observed - b.observed)[0] ||
        topicEvidence
          ?.filter((t) => !t.confirmed)
          .sort((a, b) => a.observed - b.observed)[0]
      )?.id;
  if (!topic) return;
  const status = topicEvidence?.find((t) => t.id === topic);
  let check = chooseCheck(courseId, plan.scope, topic);
  if (!check)
    throw new Error("Prepare conceptual abilities for this lecture first.");
  if (status?.latest) {
    const previous = all(
      "SELECT k.* FROM knowledge_checks k JOIN question_knowledge q ON q.check_id=k.id WHERE q.question_id=? AND k.course_id=?",
      status.latest.questionId,
      courseId,
    )[0];
    if (previous) check = previous as typeof check;
  }
  const isolate =
    !!status?.observed &&
    (status.uncertain || (status.latest?.correctness ?? 1) < 0.8);
  const difficulty = isolate
    ? "easy"
    : status?.latest?.difficulty === "easy"
      ? "medium"
      : "medium";
  return {
    knowledgeId: check.id,
    conceptId: topic,
    skill: check.skill,
    focus: check.title,
    purpose: !status?.observed
      ? "screen"
      : isolate
        ? "isolate"
        : status.latest?.difficulty === "easy"
          ? "apply"
          : "confirm",
    responseStyle: !status?.observed || isolate ? "choice" : "constructed",
    difficulty,
    allowedDifficultyLevels: isolate ? ["easy", "medium"] : ["easy", "medium"],
    reason: !status?.observed
      ? "Sample the underlying concept with a self-contained reasoning check."
      : isolate
        ? "Clarify a possible gap with one simpler fresh example."
        : "Check application beyond a foundation answer.",
  };
}
export function conceptualScreeningPlan(
  courseId: string,
  scope: string[],
  lectureId?: string,
): PracticePlan {
  const plan: PracticePlan = {
    diagnosticVersion: 2,
    conceptualPolicy: 3,
    diagnosticBudget: diagnosticBudget(scope.length),
    scope,
    lectureId,
    kind: "diagnostic",
    difficulty: "auto",
    targets: [],
  };
  const target = nextConceptualTarget(courseId, plan);
  if (!target)
    throw new Error("No conceptual check is available for this scope.");
  plan.targets = [target];
  return plan;
}
/** Prepare a bounded buffer without fabricating answers or fixing the next path. */
export function conceptualLookaheadTargets(courseId: string, session: Row) {
  const plan = JSON.parse(session.practice_plan) as PracticePlan;
  const snapshot = conceptualDiagnosticSnapshot(courseId, session);
  if (snapshot.complete) return [];
  const presented = new Set(plan.targets.map((target) => target.conceptId));
  const unseen = plan.scope.filter((cid) => !presented.has(cid));
  const profile = knowledgeProfile(courseId, plan.scope, false, 3);
  unseen.sort(
    (a, b) =>
      profile
        .filter((c) => c.concept_id === a)
        .reduce((n, c) => n + c.independentAttempts, 0) -
      profile
        .filter((c) => c.concept_id === b)
        .reduce((n, c) => n + c.independentAttempts, 0),
  );
  if (unseen.length)
    return unseen
      .slice(0, 2)
      .map((cid) => nextConceptualTarget(courseId, { ...plan, scope: [cid] })!)
      .filter(Boolean);
  const state = JSON.parse(session.practice_state),
    ids = JSON.parse(session.question_ids),
    current = ids[state.index || 0];
  if (!state.unsure?.[current] && !oneAttempt(courseId, session.id, current))
    return [];
  const target = nextConceptualTarget(courseId, plan, session);
  return target ? [target] : [];
}
function oneAttempt(courseId: string, sessionId: string, questionId: string) {
  return (
    all(
      "SELECT id FROM attempts WHERE course_id=? AND session_id=? AND question_id=?",
      courseId,
      sessionId,
      questionId,
    ).length > 0
  );
}
export function randomPracticePlan(
  courseId: string,
  scope: string[],
  count: number,
  difficulty: PracticeDifficulty,
  parentSessionId?: string,
  lectureId?: string,
  choose = randomInt,
): PracticePlan {
  const profile = knowledgeProfile(courseId, scope, false, 3);
  const topics = scope.filter((cid) =>
    profile.some((c) => c.concept_id === cid),
  );
  if (!topics.length)
    throw new Error("Prepare conceptual abilities before random practice.");
  const remaining = [...topics];
  const targets = Array.from({ length: count }, (_, index): PracticeTarget => {
    if (!remaining.length) remaining.push(...topics);
    const cid = remaining.splice(choose(remaining.length), 1)[0];
    const abilities = profile.filter((c) => c.concept_id === cid),
      check = abilities[choose(abilities.length)];
    const level =
      difficulty === "harder"
        ? "hard"
        : difficulty === "easier"
          ? "easy"
          : check.state === "strength" && choose(2)
            ? "hard"
            : "medium";
    return {
      knowledgeId: check.id,
      conceptId: cid,
      skill: check.skill,
      focus: check.title,
      purpose: "apply",
      difficulty: level,
      responseStyle: index % 3 === 2 ? "constructed" : "choice",
      allowedDifficultyLevels:
        difficulty === "auto" ? ["easy", "medium", "hard"] : [level],
      reason:
        "Randomly sample a lecture concept independently of weakness ranking.",
    };
  });
  return {
    diagnosticVersion: 2,
    conceptualPolicy: 3,
    scope,
    lectureId,
    kind: "random",
    difficulty,
    parentSessionId,
    targets,
  };
}
