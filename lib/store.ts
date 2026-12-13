import fs from "node:fs";
import path from "node:path";
import {
  all,
  db,
  id,
  now,
  one,
  owned,
  preference,
  run,
  setPreference,
  workspace,
  resolveConceptId,
} from "./db";
import { courses as coursesTable } from "./db/schema";
import { estimateMastery, defaultConfig } from "./mastery/estimator";
import type { Concept, Evidence, Skill } from "./types";
import { providerStatus } from "./tutor/provider";
export function createCourse(input: {
  title: string;
  code?: string;
  semester?: string;
  color?: string;
  examDate?: string;
}) {
  const courseId = id();
  const count = all("SELECT id FROM courses").length;
  db.insert(coursesTable)
    .values({
      id: courseId,
      title: input.title,
      code: input.code || "",
      semester: input.semester || "",
      color:
        input.color ||
        ["blue", "sage", "lavender", "rose", "sand", "cyan"][count % 6],
      position: count,
      archived: 0,
      examDate: input.examDate || null,
      createdAt: now(),
    })
    .run();
  fs.mkdirSync(path.join(workspace, courseId), { recursive: true });
  fs.writeFileSync(
    path.join(workspace, courseId, "COURSE.md"),
    `# ${input.title}\n\n${input.code || ""}\n${input.semester || ""}\n`,
  );
  return courseId;
}
export function getConcept(courseId: string, conceptId: string): Concept {
  conceptId = resolveConceptId(courseId, conceptId);
  const c = owned("concepts", courseId, conceptId);
  const ev = all<Evidence>(
    "SELECT * FROM assessment_evidence WHERE course_id=? AND concept_id=?",
    courseId,
    conceptId,
  );
  const corrections = all(
    "SELECT r.attempt_id,r.grade,q.rubric FROM grading_reviews r JOIN attempts a ON a.id=r.attempt_id JOIN questions q ON q.id=a.question_id WHERE r.course_id=? ORDER BY r.created_at",
    courseId,
  );
  const latest = new Map(corrections.map((r) => [r.attempt_id, r]));
  for (const e of ev) {
    const correction = latest.get(e.attempt_id);
    if (!correction) continue;
    const rubric = JSON.parse(correction.rubric).filter(
      (r: any) => r.conceptId === conceptId && r.skill === e.skill,
    );
    const grade = JSON.parse(correction.grade);
    const total = rubric.reduce((sum: number, r: any) => sum + r.points, 0);
    if (total)
      e.correctness =
        rubric.reduce(
          (sum: number, r: any) =>
            sum + (grade.criteria.find((g: any) => g.id === r.id)?.earned || 0),
          0,
        ) / total;
  }

  const review = one(
    "SELECT * FROM review_schedule WHERE course_id=? AND concept_id=?",
    courseId,
    conceptId,
  );
  const unresolved = one(
    "SELECT count(*) AS n FROM misconceptions WHERE course_id=? AND concept_id=? AND status NOT IN (?,?)",
    courseId,
    conceptId,
    "Resolved",
    "Withdrawn",
  )!.n;
  return {
    ...c,
    mastery: estimateMastery(
      ev,
      JSON.parse(c.skills) as Skill[],
      !!c.introduced,
      unresolved,
      review as any,
      new Date(),
      { ...defaultConfig, ...preference(`masteryConfig:${courseId}`, {}) },
    ),
  } as Concept;
}
export function snapshot(courseId?: string) {
  const concepts = courseId
    ? all(
        "SELECT id FROM concepts WHERE course_id=? ORDER BY lecture_id,position,created_at,rowid",
        courseId,
      ).map((c) => getConcept(courseId, c.id))
    : [];
  const courses: any[] = all(
    "SELECT c.*, (SELECT count(*) FROM concepts WHERE course_id=c.id) AS concept_count,(SELECT count(*) FROM lectures WHERE course_id=c.id) AS lecture_count,(SELECT count(*) FROM sources WHERE course_id=c.id) AS source_count,(SELECT count(*) FROM attempts a WHERE a.course_id=c.id) AS attempt_count,(SELECT count(DISTINCT k.lecture_id) FROM attempts a JOIN question_concepts qc ON qc.question_id=a.question_id JOIN concepts k ON k.id=qc.concept_id WHERE a.course_id=c.id) AS practised_lecture_count FROM courses c ORDER BY position,created_at",
  ).map((c) => {
    const cc =
      c.id === courseId
        ? concepts
        : all("SELECT id FROM concepts WHERE course_id=?", c.id).map((x) =>
            getConcept(c.id, x.id),
          );
    return {
      ...c,
      assessed: cc.filter((x) => x.mastery.estimate !== null).length,
      mastered: cc.filter((x) =>
        ["Mastered", "Retained"].includes(x.mastery.state),
      ).length,
    };
  });
  return {
    courses,
    concepts,
    conceptAliases: courseId
      ? all(
          "SELECT id,target_id FROM concept_aliases WHERE course_id=?",
          courseId,
        )
      : [],
    lectures: courseId
      ? all(
          "SELECT l.*,(SELECT count(*) FROM source_pages p JOIN sources s ON s.id=p.source_id WHERE s.course_id=l.course_id AND s.lecture_id=l.id AND s.kind='slides' AND s.status='ready') AS slide_count,(SELECT count(DISTINCT a.id) FROM attempts a JOIN question_concepts qc ON qc.question_id=a.question_id JOIN concepts k ON k.id=qc.concept_id WHERE a.course_id=l.course_id AND k.lecture_id=l.id) AS attempt_count FROM lectures l WHERE l.course_id=? ORDER BY l.position,l.title",
          courseId,
        )
      : [],
    sources: courseId
      ? all(
          "SELECT s.id,s.name,s.kind,s.status,s.error,s.lecture_id,count(p.id) AS pages FROM sources s LEFT JOIN source_pages p ON p.source_id=s.id WHERE s.course_id=? GROUP BY s.id ORDER BY s.created_at",
          courseId,
        )
      : [],
    savedReferences: courseId
      ? all(
          "SELECT c.id,c.title,c.lecture_id FROM concepts c WHERE c.course_id=? AND (c.lesson IS NOT NULL OR EXISTS(SELECT 1 FROM notes n WHERE n.course_id=c.course_id AND n.concept_id=c.id) OR EXISTS(SELECT 1 FROM conversations t JOIN messages m ON m.conversation_id=t.id WHERE t.course_id=c.course_id AND t.concept_id=c.id)) ORDER BY c.lecture_id,c.position",
          courseId,
        )
      : [],
    edges: courseId
      ? all("SELECT * FROM concept_edges WHERE course_id=?", courseId)
      : [],
    conversations: courseId
      ? all(
          "SELECT id,title,concept_id,lecture_id,kind,updated_at FROM conversations WHERE course_id=? ORDER BY updated_at DESC",
          courseId,
        )
      : [],
    sessions: courseId
      ? all(
          "SELECT * FROM assessment_sessions WHERE course_id=? ORDER BY created_at DESC",
          courseId,
        )
      : [],
    misconceptions: courseId
      ? all(
          "SELECT * FROM misconceptions WHERE course_id=? ORDER BY last_at DESC",
          courseId,
        )
      : [],
    reviews: courseId
      ? all("SELECT * FROM review_schedule WHERE course_id=?", courseId)
      : [],
    attempts: courseId
      ? all(
          "SELECT a.id,a.session_id,a.question_id,(SELECT json_group_array(DISTINCT e.concept_id) FROM assessment_evidence e WHERE e.attempt_id=a.id) AS concept_ids,a.answer,COALESCE((SELECT grade FROM grading_reviews r WHERE r.attempt_id=a.id ORDER BY r.created_at DESC LIMIT 1),a.grade) AS grade,a.hints,a.solution_viewed,a.created_at,q.prompt FROM attempts a JOIN questions q ON q.id=a.question_id JOIN assessment_sessions s ON s.id=a.session_id WHERE a.course_id=? AND (s.mode='learning' OR s.status='completed') AND NOT(s.status='active' AND s.practice_kind='diagnostic' AND COALESCE(json_extract(s.practice_plan,'$.diagnosticVersion'),0)=2) ORDER BY a.created_at DESC",
          courseId,
        )
      : [],
    history: courseId
      ? all(
          "SELECT * FROM mastery_history WHERE course_id=? ORDER BY created_at",
          courseId,
        )
      : [],
    preferences: Object.fromEntries(
      all("SELECT * FROM user_preferences")
        .filter(
          (p) =>
            ["layout", "navigation", "theme", "bookmarks"].includes(p.key) ||
            p.key.startsWith("recent:") ||
            (!!courseId &&
              (p.key.endsWith(":" + courseId) ||
                (p.key.startsWith("draft:") &&
                  !!one(
                    "SELECT id FROM conversations WHERE course_id=? AND id=?",
                    courseId,
                    p.key.slice(6),
                  )))),
        )
        .map((p) => [p.key, JSON.parse(p.value)]),
    ),
    provider: providerStatus(),
  };
}
export function createConversation(
  courseId: string,
  title = "New conversation",
  conceptId?: string,
  lectureId?: string,
) {
  if (conceptId) owned("concepts", courseId, conceptId);
  if (lectureId) owned("lectures", courseId, lectureId);
  const cid = id();
  run(
    "INSERT INTO conversations(id,course_id,concept_id,lecture_id,title,kind,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
    cid,
    courseId,
    conceptId || null,
    lectureId || null,
    title,
    conceptId ? "concept" : lectureId ? "lecture" : "course",
    now(),
    now(),
  );
  return cid;
}
export function saveLesson(
  courseId: string,
  conceptId: string,
  content: string,
  provenance: string,
) {
  owned("concepts", courseId, conceptId);
  const rid = id();
  run(
    "INSERT INTO concept_revisions VALUES(?,?,?,?,?,?)",
    rid,
    courseId,
    conceptId,
    content,
    provenance,
    now(),
  );
  run(
    "UPDATE concepts SET lesson=? WHERE id=? AND course_id=?",
    content,
    conceptId,
    courseId,
  );
  const dir = path.join(workspace, courseId, "lessons");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${conceptId}-${rid}.md`), content);
}
export function exportCourse(courseId: string) {
  const c = one("SELECT * FROM courses WHERE id=?", courseId);
  if (!c) throw new Error("Course not found");
  const tables = [
    "lectures",
    "sources",
    "source_pages",
    "concepts",
    "concept_sources",
    "concept_edges",
    "concept_revisions",
    "concept_aliases",
    "slide_annotations",
    "conversations",
    "messages",
    "notes",
    "questions",
    "question_concepts",
    "knowledge_checks",
    "knowledge_check_policies",
    "knowledge_prerequisites",
    "question_knowledge",
    "question_reviews",
    "practice_jobs",
    "assessment_sessions",
    "assessment_discussions",
    "attempts",
    "assessment_evidence",
    "grading_reviews",
    "mastery_history",
    "misconceptions",
    "misconception_evidence",
    "review_schedule",
  ];
  return {
    version: 1,
    exportedAt: now(),
    course: c,
    ...Object.fromEntries(
      tables.map((t) => [
        t,
        all(`SELECT * FROM ${t} WHERE course_id=?`, courseId),
      ]),
    ),
  };
}
export function progressMarkdown(courseId: string) {
  const s = snapshot(courseId);
  const course = s.courses.find((c) => c.id === courseId)!;
  const markdown =
    `# ${course.title}: study progress\n\nGenerated from SQLite on ${now()}. Estimates are weighted assessment evidence, not examination probabilities.\n\nExam date: ${course.exam_date || "Unconfirmed"}\n\n| Concept | State | Independent attempts | Next review |\n|---|---|---|---|\n` +
    s.concepts
      .map(
        (c) =>
          `| ${c.title.replace(/\|/g, "\\|")} | ${c.mastery.state} | ${c.mastery.attempts} | ${s.reviews.find((r) => r.concept_id === c.id)?.next_review || "Not scheduled"} |`,
      )
      .join("\n");
  fs.writeFileSync(
    path.join(workspace, courseId, "STUDY_PROGRESS.md"),
    markdown,
  );
  return markdown;
}
