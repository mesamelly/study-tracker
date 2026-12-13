import { all, owned, type Row } from "../db";
import { skillLabels, type Skill } from "../types";

export type PracticeKind = "diagnostic" | "targeted" | "random" | "exam";
export type PracticeDifficulty = "auto" | "easier" | "harder";
export type PracticeTarget = {
  knowledgeId?: string;
  purpose?: "screen" | "confirm" | "apply" | "isolate" | "prerequisite";
  responseStyle?: "choice" | "constructed";
  conceptId: string;
  skill: Skill;
  focus: string;
  reason: string;
  difficulty: "easy" | "medium" | "hard";
  allowedDifficultyLevels?: ("easy" | "medium" | "hard")[];
};
export type PracticePlan = {
  diagnosticVersion?: 2;
  baselineCount?: number;
  maxFollowups?: number;
  lectureId?: string;
  scope: string[];
  kind: PracticeKind;
  difficulty: PracticeDifficulty;
  targets: PracticeTarget[];
  parentSessionId?: string;
  automaticNext?: boolean;
  conceptualPolicy?: 3;
  diagnosticBudget?: { maxQuestions: number; targetMinutes: number };
};

export function supportingMisconceptionAttempts(
  courseId: string,
  conceptId: string,
  skill: Skill,
  description: string,
  family: string,
) {
  return all(
    "SELECT e.attempt_id,q.rubric,COALESCE((SELECT grade FROM grading_reviews r WHERE r.attempt_id=a.id ORDER BY r.created_at DESC LIMIT 1),a.grade) AS grade FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id JOIN questions q ON q.id=a.question_id WHERE e.course_id=? AND e.concept_id=? AND e.skill=? AND e.independent=1 AND e.weight>0 AND e.correctness<0.8 AND e.family<>?",
    courseId,
    conceptId,
    skill,
    family,
  )
    .filter((row) =>
      JSON.parse(row.grade).criteria.some(
        (criterion: any) =>
          criterion.misconception === description &&
          JSON.parse(row.rubric).some(
            (rubric: any) =>
              rubric.id === criterion.id &&
              rubric.conceptId === conceptId &&
              rubric.skill === skill,
          ),
      ),
    )
    .map((row) => row.attempt_id as string);
}
export function practiceInsights(courseId: string, conceptIds: string[]) {
  const uncertainties = new Map<string, Row>();
  for (const session of all(
    "SELECT * FROM assessment_sessions WHERE course_id=? AND practice_kind<>? ORDER BY created_at DESC LIMIT 50",
    courseId,
    "legacy",
  )) {
    for (const qid of Object.keys(
      JSON.parse(session.practice_state).unsure || {},
    )) {
      const q = all(
        "SELECT rubric,practice_meta FROM questions WHERE course_id=? AND id=?",
        courseId,
        qid,
      )[0];
      if (q)
        for (const criterion of JSON.parse(q.rubric)) {
          const key = `${criterion.conceptId}:${criterion.skill}`;
          if (!uncertainties.has(key))
            uncertainties.set(key, {
              at: session.created_at,
              focus: q.practice_meta ? JSON.parse(q.practice_meta).focus : null,
            });
        }
    }
  }
  const items = conceptIds.flatMap((conceptId) => {
    const concept = owned("concepts", courseId, conceptId);
    return (JSON.parse(concept.skills) as Skill[]).map((skill) => {
      const evidence = all(
        "SELECT e.*,q.practice_meta,q.prompt FROM assessment_evidence e JOIN attempts a ON a.id=e.attempt_id JOIN questions q ON q.id=a.question_id WHERE e.course_id=? AND e.concept_id=? AND e.skill=? ORDER BY e.created_at DESC,e.rowid DESC LIMIT 12",
        courseId,
        conceptId,
        skill,
      );
      const independent = evidence.filter((e) => e.independent && e.weight > 0);
      const recent = independent.slice(0, 3);
      const successes = new Set(
        recent.filter((e) => e.correctness >= 0.8).map((e) => e.family),
      ).size;
      const failures = new Set(
        recent.filter((e) => e.correctness < 0.8).map((e) => e.family),
      ).size;
      const latest = independent[0];
      const uncertainty = uncertainties.get(`${conceptId}:${skill}`);
      const selfReported =
        uncertainty && (!latest || uncertainty.at >= latest.created_at);
      const status = selfReported
        ? "self_reported"
        : latest?.correctness < 0.8
          ? failures >= 2
            ? "needs_practice"
            : "check_again"
          : successes >= 2
            ? "demonstrated"
            : successes
              ? "promising"
              : evidence.some((e) => e.weight > 0)
                ? "assisted"
                : "unassessed";
      const focus =
        selfReported && uncertainty.focus
          ? uncertainty.focus
          : latest?.practice_meta
            ? JSON.parse(latest.practice_meta).focus
            : skillLabels[skill];
      const reason =
        status === "self_reported"
          ? "You chose ‘I’m not sure’. This is saved as uncertainty, without an incorrect attempt or mastery penalty."
          : status === "needs_practice"
            ? "More than one independent answer suggests this skill needs practice."
            : status === "check_again"
              ? "One answer suggests a gap. A fresh question can check whether it persists."
              : status === "demonstrated"
                ? "At least two distinct recent independent answers support this skill."
                : status === "promising"
                  ? "A correct independent answer is a promising start; more evidence is needed."
                  : status === "assisted"
                    ? "You have practised with help. Check this independently next."
                    : "This skill has not been checked independently.";
      return {
        conceptId,
        title: concept.title as string,
        skill,
        focus: String(focus),
        status,
        reason,
        independentAttempts: independent.length,
        priority: {
          needs_practice: 5,
          check_again: 4,
          self_reported: 4,
          assisted: 3,
          unassessed: 2,
          promising: 1,
          demonstrated: 0,
        }[status],
      };
    });
  });
  return {
    strengths: items.filter((item) =>
      ["promising", "demonstrated"].includes(item.status),
    ),
    gaps: items.filter((item) =>
      ["needs_practice", "check_again", "assisted", "self_reported"].includes(
        item.status,
      ),
    ),
    unassessed: items.filter((item) => item.status === "unassessed").length,
    checked: items.filter((item) => item.independentAttempts > 0).length,
    total: items.length,
    items,
  };
}

export function planPractice(
  courseId: string,
  conceptIds: string[],
  count: number,
  kind: PracticeKind = "diagnostic",
  difficulty: PracticeDifficulty = "auto",
  parentSessionId?: string,
): PracticePlan {
  const scope = [...new Set(conceptIds)];
  if (!scope.length) throw new Error("Select at least one concept.");
  if (!Number.isInteger(count) || count < 1 || count > 5)
    throw new Error("Short practice uses 1–5 questions.");
  const insights = practiceInsights(courseId, scope);
  let candidates = insights.items.filter(
    (item) =>
      kind !== "diagnostic" ||
      ["recall", "conceptual", "application"].includes(item.skill),
  );
  if (!candidates.length) candidates = insights.items;
  if (kind === "targeted") candidates.sort((a, b) => b.priority - a.priority);
  else
    candidates.sort(
      (a, b) =>
        [
          "conceptual",
          "application",
          "recall",
          "derivation",
          "transfer",
        ].indexOf(a.skill) -
        [
          "conceptual",
          "application",
          "recall",
          "derivation",
          "transfer",
        ].indexOf(b.skill),
    );
  // Distribute initial checks across selected concepts before repeating one.
  if (kind === "diagnostic")
    candidates = scope
      .flatMap((cid) =>
        candidates.filter((item) => item.conceptId === cid).slice(0, 1),
      )
      .concat(candidates);
  const unique = [
    ...new Map(
      candidates.map((item) => [`${item.conceptId}:${item.skill}`, item]),
    ).values(),
  ];
  const targets: PracticeTarget[] = Array.from(
    { length: count },
    (_, index) => {
      const item =
        unique[
          kind === "targeted" && unique[0].priority >= 4
            ? index % Math.min(2, unique.length)
            : index % unique.length
        ];
      const level =
        difficulty === "easier" ||
        (difficulty === "auto" &&
          (kind === "diagnostic" || item.status !== "demonstrated"))
          ? "easy"
          : difficulty === "harder" && item.status === "demonstrated"
            ? "hard"
            : "medium";
      return {
        conceptId: item.conceptId,
        skill: item.skill,
        focus: item.focus,
        reason: item.reason,
        difficulty: level,
      };
    },
  );
  // A failed answer suggests checking a prerequisite, not diagnosing it as weak.
  if (
    kind === "targeted" &&
    targets.length >= 3 &&
    ["needs_practice", "check_again"].includes(unique[0].status)
  ) {
    const prerequisite = all(
      "SELECT e.from_id FROM concept_edges e WHERE e.course_id=? AND e.to_id=? AND e.type=? ORDER BY e.rowid",
      courseId,
      targets[0].conceptId,
      "Prerequisite of",
    )[0];
    if (prerequisite) {
      const c = owned("concepts", courseId, prerequisite.from_id);
      const applicable = JSON.parse(c.skills) as Skill[];
      targets[targets.length - 1] = {
        conceptId: c.id,
        skill: applicable.includes("conceptual") ? "conceptual" : applicable[0],
        focus: "Prerequisite check",
        reason: `Check whether ${c.title} contributes to the difficulty; no prerequisite weakness is assumed.`,
        difficulty: "easy",
      };
    }
  }
  return {
    scope,
    kind,
    difficulty,
    targets,
    ...(parentSessionId ? { parentSessionId } : {}),
  };
}
