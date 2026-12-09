import type { Evidence, Mastery, Skill } from "../types";
export const defaultConfig = {
  alpha: 0.5,
  beta: 0.5,
  proficient: 65,
  mastered: 80,
  minIndependent: 4,
  minFamilies: 3,
  recencyHalfLifeDays: 120,
};
export function evidenceWeight(input: {
  difficulty: string;
  format: string;
  hints?: number;
  solutionViewed?: boolean;
  assistance?: boolean;
  repeated?: boolean;
}) {
  const difficulty =
    ({ easy: 0.6, medium: 1, hard: 1.5 } as Record<string, number>)[
      input.difficulty
    ] ?? 1;
  const format =
    (
      {
        true_false: 0.5,
        single_select: 0.75,
        multi_select: 0.75,
        derivation: 1.3,
        transfer: 1.5,
      } as Record<string, number>
    )[input.format] ?? 1;
  return (
    difficulty *
    format *
    (input.solutionViewed
      ? 0
      : input.assistance
        ? 0.15
        : input.hints
          ? 0.5
          : 1) *
    (input.repeated ? 0.25 : 1)
  );
}
export function estimateMastery(
  evidence: Evidence[],
  applicable: Skill[],
  introduced = false,
  unresolved = 0,
  review?: { retention: string; next_review: string },
  date = new Date(),
  config = defaultConfig,
): Mastery {
  const relevant = evidence.filter(
    (e) => applicable.includes(e.skill) && e.weight > 0,
  );
  const dimensions = applicable.map((skill) => {
    const items = relevant.filter((e) => e.skill === skill);
    const weighted = items.map((e) => ({
      e,
      w:
        e.weight *
        Math.pow(
          0.5,
          Math.max(
            0,
            (date.getTime() - new Date(e.created_at).getTime()) / 86400000,
          ) / config.recencyHalfLifeDays,
        ),
    }));
    const strength = weighted.reduce((s, i) => s + i.w, 0);
    return {
      skill,
      estimate: !strength
        ? null
        : (100 *
            (config.alpha +
              weighted.reduce((s, i) => s + i.w * i.e.correctness, 0))) /
          (config.alpha + config.beta + strength),
      strength,
      independentAttempts: new Set(
        items.filter((e) => e.independent).map((e) => e.attempt_id),
      ).size,
      lastSuccess:
        items
          .filter((e) => e.independent && e.correctness >= 0.8)
          .map((e) => e.created_at)
          .sort()
          .at(-1) ?? null,
    };
  });
  const independent = relevant.filter((e) => e.independent);
  const attempts = new Set(independent.map((e) => e.attempt_id)).size;
  const families = new Set(
    independent.filter((e) => e.correctness >= 0.8).map((e) => e.family),
  ).size;
  const estimated = dimensions.filter((d) => d.estimate !== null);
  const estimate = estimated.length
    ? estimated.reduce((s, d) => s + d.estimate!, 0) / estimated.length
    : null;
  let state = relevant.length
    ? "Developing"
    : introduced
      ? "Introduced"
      : "Not assessed";
  let reason = relevant.length
    ? "Additional independent demonstrations and skill coverage are needed."
    : "No assessment evidence yet. Reading does not establish mastery.";
  const core = dimensions.filter((d) =>
    ["conceptual", "application"].includes(d.skill),
  );
  if (
    attempts >= 2 &&
    !unresolved &&
    core.length > 0 &&
    core.every(
      (d) =>
        d.independentAttempts >= 1 && (d.estimate ?? 0) >= config.proficient,
    )
  ) {
    state = "Proficient";
    reason = "Independent understanding and application demonstrated.";
  }
  if (
    attempts >= config.minIndependent &&
    families >= config.minFamilies &&
    !unresolved &&
    dimensions.every(
      (d) => d.independentAttempts >= 2 && (d.estimate ?? 0) >= config.mastered,
    ) &&
    independent.some((e) => e.difficulty === "hard" && e.correctness >= 0.8)
  ) {
    state = "Mastered";
    reason =
      "Multiple independent demonstrations cover all applicable skills, including a challenging question.";
  }
  if (state === "Mastered" && review?.retention === "confirmed") {
    state = "Retained";
    reason = "Mastery confirmed through a delayed independent reassessment.";
  }
  return {
    state,
    skills: dimensions,
    estimate,
    attempts,
    reason,
    retention: review
      ? new Date(review.next_review) < date
        ? "Review due"
        : review.retention
      : "Not scheduled",
  };
}
