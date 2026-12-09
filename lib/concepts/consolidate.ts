import { z } from "zod";
import { all, now, owned, run, sqlite } from "../db";

const groupSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(2).max(160),
  description: z.string().min(10),
  memberIds: z.array(z.string().uuid()).min(1),
});
const groupsSchema = z.array(groupSchema).min(1).max(8);
export type ConceptGroup = z.infer<typeof groupSchema>;

/** Explicit, transactional regrouping. Assessment scope and evidence are immutable. */
export function consolidateConcepts(
  courseId: string,
  lectureId: string,
  input: unknown,
) {
  owned("lectures", courseId, lectureId);
  const groups = groupsSchema.parse(input);
  return sqlite.transaction(() => {
    const concepts = all(
      "SELECT * FROM concepts WHERE course_id=? AND lecture_id=?",
      courseId,
      lectureId,
    );
    const members = groups.flatMap((group) => group.memberIds);
    if (
      new Set(members).size !== members.length ||
      members.length !== concepts.length ||
      concepts.some((concept) => !members.includes(concept.id))
    )
      throw new Error(
        "Groups must partition every concept in this lecture exactly once.",
      );
    if (
      new Set(groups.map((group) => group.title.toLowerCase())).size !==
      groups.length
    )
      throw new Error("Group titles must be distinct.");
    const targets = new Map<string, string>();
    for (const group of groups) {
      if (!group.memberIds.includes(group.id))
        throw new Error(
          "Each group must retain one of its existing concept IDs.",
        );
      for (const member of group.memberIds) {
        for (const table of [
          "question_concepts",
          "assessment_evidence",
          "mastery_history",
          "misconceptions",
          "review_schedule",
        ])
          if (
            all(
              `SELECT 1 FROM ${table} WHERE course_id=? AND concept_id=? LIMIT 1`,
              courseId,
              member,
            ).length &&
            group.memberIds.length !== 1
          )
            throw new Error(
              "Assessed concepts must retain their original identity and scope.",
            );
        targets.set(member, group.id);
      }
    }
    const retired = members.filter((member) => targets.get(member) !== member);
    const sources = all(
      "SELECT * FROM concept_sources WHERE course_id=?",
      courseId,
    );
    const edges = all(
      "SELECT * FROM concept_edges WHERE course_id=?",
      courseId,
    ).filter(
      (edge) => retired.includes(edge.from_id) || retired.includes(edge.to_id),
    );
    for (const member of retired) {
      const target = targets.get(member)!;
      const original = concepts.find((concept) => concept.id === member)!;
      run(
        "UPDATE concept_aliases SET target_id=? WHERE course_id=? AND target_id=?",
        target,
        courseId,
        member,
      );
      run(
        "INSERT INTO concept_aliases VALUES(?,?,?,?,?)",
        member,
        courseId,
        target,
        JSON.stringify({
          concept: original,
          originalTarget: concepts.find((concept) => concept.id === target),
          sources: sources.filter((source) => source.concept_id === member),
          edges: edges.filter(
            (edge) => edge.from_id === member || edge.to_id === member,
          ),
        }),
        now(),
      );
      for (const source of sources.filter(
        (source) => source.concept_id === member,
      ))
        run(
          "INSERT OR IGNORE INTO concept_sources VALUES(?,?,?)",
          courseId,
          target,
          source.page_id,
        );
      for (const table of ["notes", "conversations", "concept_revisions"])
        run(
          `UPDATE ${table} SET concept_id=? WHERE course_id=? AND concept_id=?`,
          target,
          courseId,
          member,
        );
      run(
        "DELETE FROM concept_sources WHERE course_id=? AND concept_id=?",
        courseId,
        member,
      );
    }
    for (const edge of edges)
      run(
        "DELETE FROM concept_edges WHERE course_id=? AND id=?",
        courseId,
        edge.id,
      );
    for (const edge of edges) {
      const from = targets.get(edge.from_id) || edge.from_id,
        to = targets.get(edge.to_id) || edge.to_id;
      if (from !== to)
        run(
          "INSERT OR IGNORE INTO concept_edges VALUES(?,?,?,?,?,?,?)",
          edge.id,
          courseId,
          from,
          to,
          edge.type,
          edge.explanation,
          edge.supplementary,
        );
    }
    for (const member of retired)
      run("DELETE FROM concepts WHERE course_id=? AND id=?", courseId, member);
    groups.forEach((group, position) => {
      const originals = concepts.filter((concept) =>
        group.memberIds.includes(concept.id),
      );
      // A singleton keeps its lesson, skill coverage and assessment meaning unchanged.
      if (originals.length === 1)
        run(
          "UPDATE concepts SET position=? WHERE course_id=? AND id=?",
          position,
          courseId,
          group.id,
        );
      else {
        const lessons = originals
          .filter((concept) => concept.lesson)
          .map((concept) => `## ${concept.title}\n\n${concept.lesson}`);
        run(
          "UPDATE concepts SET title=?,description=?,skills=?,introduced=?,lesson=?,position=? WHERE course_id=? AND id=?",
          group.title,
          group.description,
          JSON.stringify([
            ...new Set(
              originals.flatMap((concept) => JSON.parse(concept.skills)),
            ),
          ]),
          Math.max(...originals.map((concept) => concept.introduced)),
          lessons.length ? lessons.join("\n\n") : null,
          position,
          courseId,
          group.id,
        );
      }
    });
    // Only known navigation preferences are rewritten; user-authored text is untouched.
    for (const pref of all("SELECT * FROM user_preferences")) {
      if (
        pref.key !== "navigation" &&
        pref.key !== "bookmarks" &&
        !pref.key.startsWith("recent:")
      )
        continue;
      const value = JSON.parse(pref.value);
      if (Array.isArray(value) && pref.key === "bookmarks")
        run(
          "UPDATE user_preferences SET value=? WHERE key=?",
          JSON.stringify([
            ...new Set(value.map((item) => targets.get(item) || item)),
          ]),
          pref.key,
        );
      else if (
        value &&
        typeof value === "object" &&
        (value.course === courseId || pref.key === `recent:${courseId}`) &&
        targets.has(value.concept)
      )
        run(
          "UPDATE user_preferences SET value=? WHERE key=?",
          JSON.stringify({ ...value, concept: targets.get(value.concept) }),
          pref.key,
        );
    }
    return { before: concepts.length, after: groups.length, retired };
  })();
}
