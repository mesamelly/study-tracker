import { z } from "zod";
import { all, id, now, one, owned, run, setPreference, sqlite } from "@/lib/db";
import {
  createConversation,
  createCourse,
  exportCourse,
  getConcept,
  progressMarkdown,
  saveLesson,
  snapshot,
} from "@/lib/store";
import { ingestBuffer } from "@/lib/ingest";
import {
  acceptInventory,
  edgeTypes,
  extractConcepts,
  generateLesson,
} from "@/lib/tutor/generation";
import {
  createAssessment,
  evaluate,
  expose,
  generateQuestions,
  publicSession,
  submitAnswer,
} from "@/lib/assessment/engine";
import { searchSources, validateCitations } from "@/lib/retrieval";
import { requireLocal } from "@/lib/security";
import { skills } from "@/lib/types";
import { buildSlidePlan, publicSlidePlan } from "@/lib/tutor/slide-notes";
import { planPractice } from "@/lib/assessment/adaptive";
import { lecturePracticeScope } from "@/lib/assessment/lecture-scope";
import {
  advanceDiagnostic,
  completeDiagnostic,
  isDiagnostic,
  newKnowledgePlan,
  questionsForPlan,
  queueDiagnosticPreparation,
  pauseDiagnosticPreparation,
} from "@/lib/assessment/diagnostic";
import { conceptualDiagnosticSnapshot } from "@/lib/assessment/conceptual";
import { saveAssessmentDraft } from "@/lib/assessment/drafts";
import { knowledgeProfile } from "@/lib/assessment/knowledge";
import {
  startPracticeJob,
  queuePracticeJob,
  publicPracticeJob,
  resumePracticeJob,
  pausePracticeJob,
  completedSet,
  finishAnsweredSet,
  currentPracticeJob,
} from "@/lib/assessment/jobs";
import {
  advancePractice,
  openAssessmentDiscussion,
  skipPracticeQuestion,
} from "@/lib/assessment/interactions";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const uuid = z.string().uuid();
export async function POST(request: Request) {
  try {
    requireLocal(request);
    if (request.headers.get("content-type")?.includes("multipart/form-data")) {
      const form = await request.formData();
      const courseId = uuid.parse(form.get("courseId"));
      const files = form.getAll("files") as File[];
      const fileKeys = z
        .array(z.string().max(1000))
        .parse(JSON.parse(String(form.get("fileKeys") || "[]")));
      const associations = JSON.parse(String(form.get("associations") || "{}"));
      const results = [];
      for (const [index, f] of files.entries()) {
        if (!(f instanceof File)) continue;
        const fileKey = fileKeys[index] || f.name;
        const assoc = associations[fileKey];
        let lectureId = assoc?.lectureId;
        if (assoc?.title) {
          const { ensureLecture } = await import("@/lib/ingest");
          lectureId = ensureLecture(
            courseId,
            z.string().max(200).parse(assoc.title),
            Number(assoc.position) || 500,
          );
        }
        try {
          results.push({
            name: f.name,
            ...(await ingestBuffer(
              courseId,
              fileKey,
              Buffer.from(await f.arrayBuffer()),
              lectureId,
            )),
          });
        } catch (e) {
          results.push({ name: f.name, error: String(e) });
        }
      }
      return Response.json({ results });
    }
    const body = await request.json();
    const action = z.string().parse(body.action);
    const p = body.payload || {};
    const courseId = p.courseId ? uuid.parse(p.courseId) : undefined;
    const course = () => {
      if (!courseId || !one("SELECT id FROM courses WHERE id=?", courseId))
        throw new Error("Course not found");
      return courseId;
    };
    let data: unknown;
    switch (action) {
      case "snapshot":
        data = snapshot(courseId);
        break;
      case "createCourse":
        data = {
          id: createCourse(
            z
              .object({
                title: z.string().trim().min(1).max(200),
                code: z.string().max(40).optional(),
                semester: z.string().max(80).optional(),
                color: z
                  .enum(["blue", "sage", "lavender", "rose", "sand", "cyan"])
                  .optional(),
                examDate: z.string().optional(),
              })
              .parse(p),
          ),
        };
        break;
      case "updateCourse": {
        course();
        const updates = z
          .object({
            title: z.string().trim().min(1).max(200).optional(),
            code: z.string().max(40).optional(),
            semester: z.string().max(80).optional(),
            color: z
              .enum(["blue", "sage", "lavender", "rose", "sand", "cyan"])
              .optional(),
            archived: z.boolean().optional(),
            exam_date: z.string().nullable().optional(),
            position: z.number().int().optional(),
          })
          .parse(p.changes);
        for (const [key, value] of Object.entries(updates))
          run(
            `UPDATE courses SET ${key}=? WHERE id=?`,
            typeof value === "boolean" ? Number(value) : value,
            courseId,
          );
        data = true;
        break;
      }
      case "reorderCourse": {
        const c = course();
        const direction = z.enum(["earlier", "later"]).parse(p.direction);
        const ordered = all(
          "SELECT id FROM courses ORDER BY position,created_at",
        );
        const index = ordered.findIndex((x) => x.id === c);
        const target = index + (direction === "earlier" ? -1 : 1);
        if (target >= 0 && target < ordered.length) {
          [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
          sqlite.transaction(() =>
            ordered.forEach((item, i) =>
              run("UPDATE courses SET position=? WHERE id=?", i, item.id),
            ),
          )();
        }
        data = true;
        break;
      }
      case "preference": {
        const key = z.string().max(200).parse(p.key);
        if (
          !/^(layout|navigation|theme|bookmarks|lectureBookmarks:|recent|draft:|masteryConfig:|graph:)/.test(
            key,
          )
        )
          throw new Error("Invalid preference");
        if (key.startsWith("masteryConfig:")) {
          uuid.parse(key.split(":")[1]);
          z.object({
            alpha: z.number().positive(),
            beta: z.number().positive(),
            proficient: z.number().min(0).max(100),
            mastered: z.number().min(0).max(100),
            minIndependent: z.number().int().min(3),
            minFamilies: z.number().int().min(2),
            recencyHalfLifeDays: z.number().positive(),
          }).parse(p.value);
        }
        setPreference(key, p.value);
        data = true;
        break;
      }
      case "createLecture": {
        const lid = id();
        run(
          "INSERT INTO lectures VALUES(?,?,?,?)",
          lid,
          course(),
          z.string().min(1).max(200).parse(p.title),
          Number(p.position) || 500,
        );
        data = { id: lid };
        break;
      }
      case "updateLecture": {
        owned("lectures", course(), uuid.parse(p.id));
        if (p.title)
          run(
            "UPDATE lectures SET title=? WHERE id=?",
            z.string().min(1).max(200).parse(p.title),
            p.id,
          );
        if (p.position !== undefined)
          run(
            "UPDATE lectures SET position=? WHERE id=?",
            z.number().int().parse(p.position),
            p.id,
          );
        data = true;
        break;
      }
      case "associateSource": {
        const s = owned("sources", course(), uuid.parse(p.sourceId));
        owned("lectures", courseId!, uuid.parse(p.lectureId));
        run("UPDATE sources SET lecture_id=? WHERE id=?", p.lectureId, s.id);
        data = true;
        break;
      }
      case "sourcePages": {
        const source = owned("sources", course(), uuid.parse(p.sourceId));
        if (source.kind === "solution" && p.reveal !== true)
          throw new Error("Solution document requires an explicit reveal");
        data = all(
          "SELECT id,page,text,image IS NOT NULL AS has_image FROM source_pages WHERE course_id=? AND source_id=? ORDER BY page",
          courseId,
          p.sourceId,
        );
        break;
      }
      case "createConcept": {
        const c = course();
        owned("lectures", c, uuid.parse(p.lectureId));
        const cid = id();
        run(
          "INSERT INTO concepts(id,course_id,lecture_id,title,description,skills,created_at,position) VALUES(?,?,?,?,?,?,?,?)",
          cid,
          c,
          p.lectureId,
          z.string().min(1).max(160).parse(p.title),
          z
            .string()
            .max(5000)
            .parse(p.description || ""),
          JSON.stringify(
            z
              .array(z.enum(skills))
              .min(1)
              .parse(p.skills || skills),
          ),
          now(),
          (one(
            "SELECT MAX(position) AS position FROM concepts WHERE course_id=? AND lecture_id=?",
            c,
            p.lectureId,
          )?.position ?? -1) + 1,
        );
        for (const page of all(
          "SELECT p.id FROM source_pages p JOIN sources s ON s.id=p.source_id WHERE p.course_id=? AND s.lecture_id=? AND s.kind<>?",
          c,
          p.lectureId,
          "solution",
        ))
          run(
            "INSERT OR IGNORE INTO concept_sources VALUES(?,?,?)",
            c,
            cid,
            page.id,
          );
        data = { id: cid };
        break;
      }
      case "updateConcept": {
        const c = course();
        const concept = owned("concepts", c, uuid.parse(p.id));
        owned("lectures", c, uuid.parse(p.lectureId));
        run(
          "UPDATE concepts SET title=?,description=?,skills=?,lecture_id=? WHERE id=? AND course_id=?",
          z.string().trim().min(1).max(160).parse(p.title),
          z
            .string()
            .max(5000)
            .parse(p.description || ""),
          JSON.stringify(z.array(z.enum(skills)).min(1).parse(p.skills)),
          p.lectureId,
          concept.id,
          c,
        );
        data = { id: concept.id };
        break;
      }
      case "extractConcepts":
        data = await extractConcepts(
          course(),
          uuid.parse(p.lectureId),
          request.signal,
        );
        break;
      case "acceptInventory":
        data = {
          count: acceptInventory(
            course(),
            uuid.parse(p.lectureId),
            p.inventory,
          ),
        };
        break;
      case "generateLesson":
        data = {
          markdown: await generateLesson(
            course(),
            uuid.parse(p.conceptId),
            request.signal,
          ),
        };
        break;
      case "saveLesson":
        saveLesson(
          course(),
          uuid.parse(p.conceptId),
          validateCitations(
            courseId!,
            z.string().max(500000).parse(p.markdown),
          ),
          "User revision",
        );
        data = true;
        break;
      case "introduced":
        owned("concepts", course(), uuid.parse(p.conceptId));
        run("UPDATE concepts SET introduced=1 WHERE id=?", p.conceptId);
        data = true;
        break;
      case "revisions":
        owned("concepts", course(), uuid.parse(p.conceptId));
        data = all(
          "SELECT * FROM concept_revisions WHERE course_id=? AND concept_id=? ORDER BY created_at DESC",
          courseId,
          p.conceptId,
        );
        break;
      case "notes":
        owned("concepts", course(), uuid.parse(p.conceptId));
        data = all(
          "SELECT * FROM notes WHERE course_id=? AND concept_id=? ORDER BY created_at",
          courseId,
          p.conceptId,
        );
        break;
      case "saveNote":
        owned("concepts", course(), uuid.parse(p.conceptId));
        run(
          "INSERT INTO notes VALUES(?,?,?,?,?,?)",
          id(),
          courseId,
          p.conceptId,
          z.string().trim().min(1).max(100000).parse(p.content),
          p.kind === "explanation" ? "explanation" : "annotation",
          now(),
        );
        data = true;
        break;
      case "createConversation":
        data = {
          id: createConversation(
            course(),
            z
              .string()
              .min(1)
              .max(160)
              .parse(p.title || "New conversation"),
            p.conceptId ? uuid.parse(p.conceptId) : undefined,
            p.lectureId ? uuid.parse(p.lectureId) : undefined,
          ),
        };
        break;
      case "messages":
        owned("conversations", course(), uuid.parse(p.conversationId));
        data = all(
          "SELECT * FROM messages WHERE course_id=? AND conversation_id=? ORDER BY created_at,rowid",
          courseId,
          p.conversationId,
        );
        break;
      case "renameConversation":
        owned("conversations", course(), uuid.parse(p.conversationId));
        run(
          "UPDATE conversations SET title=? WHERE id=?",
          z.string().min(1).max(160).parse(p.title),
          p.conversationId,
        );
        data = true;
        break;
      case "search": {
        const query = z.string().max(500).parse(p.query);
        const c = course();
        data = {
          sources: searchSources(c, query),
          lectures: all(
            "SELECT id,title FROM lectures WHERE course_id=? AND title LIKE ? ORDER BY position",
            c,
            `%${query}%`,
          ),
          concepts: all(
            "SELECT id,title,lecture_id FROM concepts WHERE course_id=? AND (title LIKE ? OR description LIKE ?)",
            c,
            `%${query}%`,
            `%${query}%`,
          ),
          messages: all(
            "SELECT m.conversation_id,m.content,c.title FROM messages m JOIN conversations c ON c.id=m.conversation_id WHERE m.course_id=? AND m.content LIKE ? LIMIT 15",
            c,
            `%${query}%`,
          ),
        };
        break;
      }
      case "saveEdge": {
        const c = course();
        owned("concepts", c, uuid.parse(p.fromId));
        owned("concepts", c, uuid.parse(p.toId));
        const relationType = z.enum(edgeTypes).parse(p.type);
        const explanation = z.string().min(5).max(5000).parse(p.explanation);
        if (p.edgeId) {
          const edgeId = uuid.parse(p.edgeId);
          if (
            !one(
              "SELECT id FROM concept_edges WHERE id=? AND course_id=?",
              edgeId,
              c,
            )
          )
            throw new Error("Relationship not found in this course");
          run(
            "UPDATE concept_edges SET from_id=?,to_id=?,type=?,explanation=?,supplementary=? WHERE id=? AND course_id=?",
            p.fromId,
            p.toId,
            relationType,
            explanation,
            Number(!!p.supplementary),
            edgeId,
            c,
          );
        } else
          run(
            "INSERT INTO concept_edges VALUES(?,?,?,?,?,?,?)",
            id(),
            c,
            p.fromId,
            p.toId,
            relationType,
            explanation,
            Number(!!p.supplementary),
          );
        data = true;
        break;
      }
      case "deleteEdge": {
        course();
        run(
          "DELETE FROM concept_edges WHERE id=? AND course_id=?",
          uuid.parse(p.edgeId),
          courseId,
        );
        data = true;
        break;
      }
      case "generateAssessment": {
        const c = course();
        const mode = z.enum(["learning", "exam"]).parse(p.mode || "learning");
        const kind =
          mode === "exam"
            ? "exam"
            : z.enum(["diagnostic", "targeted"]).parse(p.kind || "diagnostic");
        const requestedVersion = z
          .literal(2)
          .optional()
          .parse(p.diagnosticVersion);
        const count = z
          .number()
          .int()
          .min(1)
          .max(requestedVersion && kind === "diagnostic" ? 6 : 5)
          .parse(p.count ?? 3);
        const difficulty = z
          .enum(["auto", "easier", "harder"])
          .parse(p.difficulty || "auto");
        const minutes = p.minutes
          ? z.number().positive().max(600).parse(p.minutes)
          : undefined;
        let lectureId = p.lectureId ? uuid.parse(p.lectureId) : undefined;
        let scope: string[] = [];
        let parentVersion: number | undefined;
        if (lectureId) owned("lectures", c, lectureId);
        if (p.parentSessionId) {
          const parent = owned(
            "assessment_sessions",
            c,
            uuid.parse(p.parentSessionId),
          );
          if (parent.status !== "completed")
            throw new Error(
              "Complete your current practice before starting a fresh set.",
            );
          const saved = JSON.parse(parent.practice_plan);
          parentVersion = saved.diagnosticVersion;
          if (saved.scope?.length) scope = saved.scope;
          lectureId = saved.lectureId;
        }
        if (!scope.length)
          scope = lectureId
            ? await lecturePracticeScope(c, lectureId, request.signal)
            : z.array(uuid).min(1).max(100).parse(p.conceptIds);
        const knowledgeVersion =
          mode === "learning" &&
          (requestedVersion === 2 || parentVersion === 2);
        const plan = knowledgeVersion
          ? await newKnowledgePlan(
              c,
              scope,
              kind as "diagnostic" | "targeted",
              count,
              difficulty,
              lectureId,
              p.parentSessionId,
              request.signal,
              p.knowledgeIds
                ? z.array(uuid).min(1).max(32).parse(p.knowledgeIds)
                : undefined,
            )
          : planPractice(c, scope, count, kind, difficulty, p.parentSessionId);
        if (lectureId) plan.lectureId = lectureId;
        const qids = knowledgeVersion
          ? await questionsForPlan(c, plan, request.signal)
          : await generateQuestions(c, scope, count, request.signal, plan);
        data = {
          id: createAssessment(c, qids, mode, minutes, plan),
        };
        break;
      }
      case "startPractice": {
        const c = course(),
          jobId = startPracticeJob(c, p);
        void queuePracticeJob(c, jobId);
        data = publicPracticeJob(c, jobId);
        break;
      }
      case "practiceJob": {
        const c = course(),
          jobId = uuid.parse(p.jobId);
        const job = publicPracticeJob(c, jobId);
        data = job;
        if (["queued", "running"].includes(job.status))
          void queuePracticeJob(c, jobId);
        break;
      }
      case "resumePracticeJob": {
        const c = course(),
          jobId = resumePracticeJob(c, uuid.parse(p.jobId));
        void queuePracticeJob(c, jobId);
        data = publicPracticeJob(c, jobId);
        break;
      }
      case "pausePracticeJob":
        data = pausePracticeJob(course(), uuid.parse(p.jobId));
        break;
      case "automaticPractice": {
        const c = course(),
          enabled = z.boolean().parse(p.enabled);
        setPreference(`automaticPractice:${c}`, enabled);
        if (!enabled)
          for (const job of all(
            "SELECT id FROM practice_jobs WHERE course_id=? AND parent_session_id IS NOT NULL AND status IN ('queued','running')",
            c,
          ))
            pausePracticeJob(c, job.id);
        if (enabled && p.sessionId) {
          const { nextPracticeJob } = await import("@/lib/assessment/jobs");
          const jobId = nextPracticeJob(c, uuid.parse(p.sessionId));
          if (jobId) {
            resumePracticeJob(c, jobId);
            void queuePracticeJob(c, jobId);
            data = publicPracticeJob(c, jobId);
          }
        }
        break;
      }
      case "assessment":
        data = publicSession(course(), uuid.parse(p.sessionId));
        break;
      case "knowledgeProfile": {
        const c = course();
        const scope = p.lectureId
          ? all<{ id: string }>(
              "SELECT id FROM concepts WHERE course_id=? AND lecture_id=?",
              c,
              owned("lectures", c, uuid.parse(p.lectureId)).id,
            ).map((row) => row.id)
          : z
              .array(uuid)
              .max(100)
              .parse(p.conceptIds || []);
        data = knowledgeProfile(c, scope, false, 3);
        break;
      }
      case "prepareDiagnostic": {
        const c = course(),
          sid = uuid.parse(p.sessionId);
        const job = currentPracticeJob(c, sid);
        if (job && ["queued", "running"].includes(job.status))
          void queuePracticeJob(c, job.id);
        else if (!job || job.status === "ready")
          void queueDiagnosticPreparation(c, sid);
        data = publicSession(c, sid);
        break;
      }
      case "slideNotes":
        data = publicSlidePlan(
          buildSlidePlan(course(), uuid.parse(p.lectureId), {
            conceptId: p.conceptId ? uuid.parse(p.conceptId) : undefined,
            transcriptIds: p.transcriptIds
              ? z.array(uuid).max(20).parse(p.transcriptIds)
              : undefined,
          }),
        );
        break;
      case "skipPractice": {
        const c = course(),
          sid = uuid.parse(p.sessionId);
        data = skipPracticeQuestion(c, sid, uuid.parse(p.questionId));
        if (isDiagnostic(owned("assessment_sessions", c, sid))) {
          const current = owned("assessment_sessions", c, sid);
          if (JSON.parse(current.practice_plan).conceptualPolicy === 3) {
            const snapshot = conceptualDiagnosticSnapshot(c, current);
            if (snapshot.complete) {
              completeDiagnostic(c, sid, snapshot.reason);
              completedSet(c, sid);
              data = publicSession(c, sid);
              break;
            }
          }
          const initial = currentPracticeJob(c, sid);
          if (!initial || initial.status === "ready")
            void queueDiagnosticPreparation(c, sid);
        } else finishAnsweredSet(c, sid);
        data = publicSession(c, sid);
        break;
      }
      case "advancePractice": {
        const c = course(),
          sid = uuid.parse(p.sessionId);
        data = isDiagnostic(owned("assessment_sessions", c, sid))
          ? await advanceDiagnostic(
              c,
              sid,
              uuid.parse(p.questionId),
              request.signal,
            )
          : advancePractice(c, sid);
        if (owned("assessment_sessions", c, sid).status === "completed") {
          completedSet(c, sid);
          data = publicSession(c, sid);
        }
        break;
      }
      case "discussSolution":
        data = openAssessmentDiscussion(
          course(),
          uuid.parse(p.sessionId),
          uuid.parse(p.questionId),
          z
            .string()
            .max(5000)
            .parse(p.selection || ""),
        );
        break;
      case "reuseQuestion":
        data = { id: createAssessment(course(), [uuid.parse(p.questionId)]) };
        break;
      case "draftAnswers": {
        saveAssessmentDraft(course(), uuid.parse(p.sessionId), p);
        data = true;
        break;
      }
      case "pauseAssessment": {
        const c = course(),
          s = owned("assessment_sessions", c, uuid.parse(p.sessionId));
        if (s.status === "active") {
          run(
            "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
            JSON.stringify({ ...JSON.parse(s.practice_state), paused: true }),
            s.id,
          );
          pauseDiagnosticPreparation(c, s.id);
          const initial = currentPracticeJob(c, s.id);
          if (initial && initial.status !== "ready")
            pausePracticeJob(c, initial.id);
        }
        data = publicSession(c, s.id);
        break;
      }
      case "resumeAssessment": {
        const c = course(),
          s = owned("assessment_sessions", c, uuid.parse(p.sessionId));
        if (s.status === "active")
          run(
            "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
            JSON.stringify({ ...JSON.parse(s.practice_state), paused: false }),
            s.id,
          );
        data = publicSession(c, s.id);
        break;
      }
      case "expose":
        data = expose(
          course(),
          uuid.parse(p.sessionId),
          uuid.parse(p.questionId),
          z.enum(["hint", "solution"]).parse(p.kind),
        );
        break;
      case "submit": {
        const c = course();
        const s = owned("assessment_sessions", c, uuid.parse(p.sessionId));
        if (s.mode === "exam")
          throw new Error("Complete the exam to receive feedback");
        data = await submitAnswer(
          c,
          s.id,
          uuid.parse(p.questionId),
          z.string().trim().min(1).max(100000).parse(p.answer),
          z.number().int().min(1).max(3).optional().parse(p.confidence),
          request.signal,
        );
        if (isDiagnostic(s)) {
          if (JSON.parse(s.practice_plan).conceptualPolicy === 3) {
            const snapshot = conceptualDiagnosticSnapshot(
              c,
              owned("assessment_sessions", c, s.id),
            );
            if (snapshot.complete) {
              completeDiagnostic(c, s.id, snapshot.reason);
              completedSet(c, s.id);
              data = publicSession(c, s.id);
              break;
            }
          }
          const initial = currentPracticeJob(c, s.id);
          if (!initial || initial.status === "ready")
            void queueDiagnosticPreparation(c, s.id);
          data = publicSession(c, s.id);
        } else {
          finishAnsweredSet(c, s.id);
          data = publicSession(c, s.id);
        }
        break;
      }
      case "finishAssessment": {
        const c = course();
        const s = owned("assessment_sessions", c, uuid.parse(p.sessionId));
        if (s.status === "completed") {
          completedSet(c, s.id);
          data = publicSession(c, s.id);
          break;
        }
        if (isDiagnostic(s)) {
          completeDiagnostic(c, s.id);
          completedSet(c, s.id);
          data = publicSession(c, s.id);
          break;
        }
        const answers = JSON.parse(s.responses);
        const practiceState = JSON.parse(s.practice_state);
        for (const qid of JSON.parse(s.question_ids))
          if (
            !one(
              "SELECT id FROM attempts WHERE session_id=? AND question_id=?",
              s.id,
              qid,
            )
          ) {
            if (practiceState.unsure?.[qid]) continue;
            if (!answers[qid]?.trim())
              throw new Error(
                "Answer every question before completing the assessment",
              );
            await submitAnswer(
              c,
              s.id,
              qid,
              answers[qid],
              practiceState.confidence?.[qid],
              request.signal,
            );
          }
        run(
          "UPDATE assessment_sessions SET status=?,completed_at=? WHERE id=?",
          "completed",
          now(),
          s.id,
        );
        completedSet(c, s.id);
        data = publicSession(c, s.id);
        break;
      }
      case "reevaluate": {
        const a = owned("attempts", course(), uuid.parse(p.attemptId));
        const q = owned("questions", courseId!, a.question_id);
        const reason = z.string().trim().min(5).max(5000).parse(p.reason);
        const grade = await evaluate(
          courseId!,
          {
            ...q,
            prompt: `${q.prompt}\nThe learner challenges previous grading: ${reason}. Independently reevaluate the original answer.`,
          },
          a.answer,
          request.signal,
        );
        run(
          "INSERT INTO grading_reviews VALUES(?,?,?,?,?,?)",
          id(),
          courseId,
          a.id,
          reason,
          JSON.stringify(grade),
          now(),
        );
        for (const c of all(
          "SELECT concept_id FROM question_concepts WHERE course_id=? AND question_id=?",
          courseId,
          q.id,
        )) {
          for (const m of all(
            "SELECT m.* FROM misconceptions m JOIN misconception_evidence e ON e.misconception_id=m.id WHERE e.attempt_id=? AND e.kind=? AND m.course_id=?",
            a.id,
            "support",
            courseId,
          )) {
            const supporting = all(
              "SELECT a.grade,COALESCE((SELECT grade FROM grading_reviews r WHERE r.attempt_id=a.id ORDER BY r.created_at DESC LIMIT 1),a.grade) AS corrected FROM misconception_evidence e JOIN attempts a ON a.id=e.attempt_id WHERE e.misconception_id=? AND e.kind=?",
              m.id,
              "support",
            );
            if (
              supporting.every(
                (s) =>
                  !JSON.parse(s.corrected).criteria.some(
                    (g: any) => g.misconception === m.description,
                  ),
              )
            )
              run(
                "UPDATE misconceptions SET status=? WHERE id=?",
                "Withdrawn",
                m.id,
              );
          }
          if (grade.score / grade.total < 0.8)
            run(
              "UPDATE review_schedule SET retention=?,next_review=? WHERE concept_id=?",
              "reassessment needed",
              now(),
              c.concept_id,
            );
          run(
            "INSERT INTO mastery_history VALUES(?,?,?,?,?)",
            id(),
            courseId,
            c.concept_id,
            JSON.stringify(getConcept(courseId!, c.concept_id).mastery),
            now(),
          );
        }
        progressMarkdown(courseId!);
        data = grade;
        break;
      }
      case "addressMisconception": {
        const m = owned(
          "misconceptions",
          course(),
          uuid.parse(p.misconceptionId),
        );
        if (m.status === "Identified")
          run(
            "UPDATE misconceptions SET status=? WHERE id=?",
            "Addressed",
            m.id,
          );
        data = true;
        break;
      }
      case "export": {
        const c = course();
        data = p.format === "markdown" ? progressMarkdown(c) : exportCourse(c);
        break;
      }
      default:
        throw new Error("Unknown action");
    }
    return Response.json({ data });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : String(error) },
      { status: 400 },
    );
  }
}
