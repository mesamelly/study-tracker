import { z } from "zod";
import {
  all,
  id,
  now,
  one,
  owned,
  preference,
  run,
  sqlite,
  type Row,
} from "../db";
import { newKnowledgePlan, questionsForPlan } from "./diagnostic";
import { lecturePracticeScope } from "./lecture-scope";
import { createAssessment } from "./engine";
import type { PracticePlan } from "./adaptive";
import type { GenerationOptions } from "./generation";

export const practiceInputSchema = z.object({
  lectureId: z.string().uuid().optional(),
  conceptIds: z
    .array(z.string().uuid())
    .max(100)
    .transform((ids) => (ids.length ? ids : undefined))
    .optional(),
  knowledgeIds: z.array(z.string().uuid()).min(1).max(32).optional(),
  kind: z.enum(["diagnostic", "targeted", "random"]).default("diagnostic"),
  policyVersion: z.literal(3).default(3),
  count: z.number().int().min(1).max(6).default(3),
  difficulty: z.enum(["auto", "easier", "harder"]).default("auto"),
  parentSessionId: z.string().uuid().optional(),
});
type PracticeInput = z.infer<typeof practiceInputSchema>;
const runtime = globalThis as typeof globalThis & {
  studygraphPracticeWorkers?: Map<
    string,
    { promise: Promise<void>; abort: AbortController }
  >;
  studygraphPracticeWorkerId?: string;
};
const workers = (runtime.studygraphPracticeWorkers ||= new Map());
const workerId = (runtime.studygraphPracticeWorkerId ||= id());
function jobFor(courseId: string, jobId: string) {
  const job = one(
    "SELECT * FROM practice_jobs WHERE id=? AND course_id=?",
    jobId,
    courseId,
  );
  if (!job) throw new Error("Preparation was not found in this course.");
  return job;
}
export function publicPracticeJob(courseId: string, jobId: string) {
  const job = jobFor(courseId, jobId);
  return {
    id: job.id,
    status: job.status,
    stage: job.stage,
    completed: job.completed,
    total: job.total,
    sessionId: job.session_id,
    parentSessionId: job.parent_session_id,
    kind: JSON.parse(job.input).kind,
    error: job.error,
    elapsedSeconds: Math.max(
      0,
      Math.floor(
        (new Date(job.updated_at).getTime() -
          new Date(job.created_at).getTime()) /
          1000,
      ),
    ),
    timings: JSON.parse(job.timings),
  };
}
export function startPracticeJob(
  courseId: string,
  raw: unknown,
  requestKey?: string,
) {
  ownedCourse(courseId);
  const input = practiceInputSchema.parse(raw);
  if (input.lectureId) owned("lectures", courseId, input.lectureId);
  for (const cid of input.conceptIds || []) owned("concepts", courseId, cid);
  for (const kid of input.knowledgeIds || [])
    owned("knowledge_checks", courseId, kid);
  if (input.kind === "diagnostic") input.count = 1;
  if (input.lectureId && input.kind !== "targeted")
    input.conceptIds = undefined;
  let linkedParent = input.parentSessionId || null;
  if (!input.lectureId && !input.conceptIds?.length && !input.parentSessionId)
    throw new Error("Choose a lecture or topic first.");
  if (input.parentSessionId) {
    const parent = owned(
      "assessment_sessions",
      courseId,
      input.parentSessionId,
    );
    if (parent.status !== "completed")
      throw new Error("Complete the current set first.");
    const previous = one(
      "SELECT * FROM practice_jobs WHERE course_id=? AND parent_session_id=?",
      courseId,
      parent.id,
    );
    if (previous) {
      const prior = JSON.parse(previous.input),
        parentPlan = JSON.parse(parent.practice_plan);
      const sameScope =
        !input.conceptIds ||
        JSON.stringify([...input.conceptIds].sort()) ===
          JSON.stringify([...parentPlan.scope].sort());
      const reusable =
        !previous.session_id ||
        owned("assessment_sessions", courseId, previous.session_id).status ===
          "active";
      if (
        reusable &&
        prior.kind === input.kind &&
        prior.difficulty === input.difficulty &&
        prior.count === input.count &&
        sameScope &&
        !input.knowledgeIds
      )
        return previous.id as string;
      linkedParent = null;
      if (["queued", "running"].includes(previous.status))
        pausePracticeJob(courseId, previous.id);
    }
  }
  const key = requestKey || `initial:${JSON.stringify(input)}`;
  const old = one(
    "SELECT * FROM practice_jobs WHERE course_id=? AND input=? ORDER BY rowid DESC LIMIT 1",
    courseId,
    JSON.stringify(input),
  );
  if (
    old &&
    (!old.session_id ||
      owned("assessment_sessions", courseId, old.session_id).status ===
        "active")
  )
    return old.id as string;
  const jobId = id();
  const inserted = run(
    "INSERT OR IGNORE INTO practice_jobs(id,course_id,request_key,parent_session_id,input,total,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)",
    jobId,
    courseId,
    old ? `${key}:${jobId}` : key,
    linkedParent,
    JSON.stringify(input),
    input.kind === "diagnostic" ? 1 : input.count,
    now(),
    now(),
  );
  if (!inserted.changes)
    return one(
      "SELECT id FROM practice_jobs WHERE course_id=? AND (request_key=? OR parent_session_id=?)",
      courseId,
      old ? `${key}:${jobId}` : key,
      linkedParent,
    )!.id as string;
  return jobId;
}
function ownedCourse(courseId: string) {
  if (!one("SELECT id FROM courses WHERE id=?", courseId))
    throw new Error("Course not found");
}
function update(courseId: string, jobId: string, fields: Row) {
  const keys = Object.keys(fields);
  run(
    `UPDATE practice_jobs SET ${keys.map((key) => `${key}=?`).join(",")},updated_at=? WHERE id=? AND course_id=?`,
    ...Object.values(fields),
    now(),
    jobId,
    courseId,
  );
}

/** One job per completion. Merely opening historical results never starts model work. */
export function nextPracticeJob(courseId: string, sessionId: string) {
  const parent = owned("assessment_sessions", courseId, sessionId),
    plan = JSON.parse(parent.practice_plan);
  if (
    parent.status !== "completed" ||
    parent.mode !== "learning" ||
    plan.diagnosticVersion !== 2
  )
    return null;
  const existing = one(
    "SELECT id FROM practice_jobs WHERE parent_session_id=? AND course_id=?",
    sessionId,
    courseId,
  );
  if (existing) return existing.id as string;
  if (!preference(`automaticPractice:${courseId}`, true)) return null;
  if (
    !one("SELECT id FROM attempts WHERE session_id=? LIMIT 1", sessionId) &&
    !Object.keys(JSON.parse(parent.practice_state).unsure || {}).length
  )
    return null;
  return startPracticeJob(
    courseId,
    {
      parentSessionId: sessionId,
      kind: plan.kind === "random" ? "random" : "targeted",
      count: 3,
      difficulty: "auto",
    },
    `next:${sessionId}`,
  );
}
export function pausePracticeJob(courseId: string, jobId: string) {
  const job = jobFor(courseId, jobId);
  if (job.status !== "ready") {
    update(courseId, jobId, {
      status: "paused",
      stage: "Preparation paused",
      worker: null,
      lease_until: null,
    });
    workers.get(jobId)?.abort.abort();
  }
  return publicPracticeJob(courseId, jobId);
}
export function resumePracticeJob(courseId: string, jobId: string) {
  const job = jobFor(courseId, jobId);
  if (["error", "paused"].includes(job.status))
    update(courseId, jobId, {
      status: "queued",
      error: null,
      stage: "Resuming saved questions",
      worker: null,
      lease_until: null,
    });
  return jobId;
}
export async function preparePracticeJob(
  courseId: string,
  jobId: string,
  options: GenerationOptions = {},
) {
  const initial = jobFor(courseId, jobId);
  if (["ready", "paused", "error"].includes(initial.status)) return;
  const claimed = run(
    "UPDATE practice_jobs SET status='running',worker=?,lease_until=?,updated_at=? WHERE id=? AND course_id=? AND (status='queued' OR (status='running' AND (lease_until IS NULL OR lease_until<?)))",
    workerId,
    new Date(Date.now() + 20000).toISOString(),
    now(),
    jobId,
    courseId,
    now(),
  );
  if (!claimed.changes) return;
  const abort = workers.get(jobId)?.abort || new AbortController();
  const heartbeat = setInterval(() => {
    const current = jobFor(courseId, jobId);
    if (current.status !== "running" || current.worker !== workerId)
      abort.abort();
    else
      update(courseId, jobId, {
        lease_until: new Date(Date.now() + 20000).toISOString(),
      });
  }, 5000);
  heartbeat.unref();
  const started = Date.now();
  try {
    const input = practiceInputSchema.parse(JSON.parse(initial.input));
    let plan: PracticePlan | undefined = initial.plan
      ? JSON.parse(initial.plan)
      : undefined;
    if (!plan) {
      const parent = input.parentSessionId
        ? owned("assessment_sessions", courseId, input.parentSessionId)
        : null;
      const parentPlan = parent ? JSON.parse(parent.practice_plan) : null;
      const scope =
        input.conceptIds ||
        (input.kind === "random" && input.lectureId
          ? await lecturePracticeScope(courseId, input.lectureId, abort.signal)
          : parentPlan?.scope) ||
        (input.lectureId
          ? await lecturePracticeScope(courseId, input.lectureId, abort.signal)
          : input.conceptIds!);
      plan = await newKnowledgePlan(
        courseId,
        scope,
        input.kind,
        input.count,
        input.difficulty,
        parentPlan?.lectureId || input.lectureId,
        input.parentSessionId,
        abort.signal,
        input.knowledgeIds,
        3,
      );
      plan.automaticNext = true;
      update(courseId, jobId, {
        plan: JSON.stringify(plan),
        total: plan.targets.length,
        stage: "Choosing questions across topics",
        timings: JSON.stringify({
          metadataMs: Date.now() - started,
          modelCalls: 0,
        }),
      });
    }
    const ids: string[] = JSON.parse(jobFor(courseId, jobId).question_ids);
    const publish = (readyIds: string[]) =>
      sqlite.transaction(() => {
        const job = jobFor(courseId, jobId);
        if (!["running", "ready"].includes(job.status)) {
          abort.abort();
          abort.signal.throwIfAborted();
        }
        let sessionId = job.session_id;
        readyIds.forEach((qid, index) => {
          plan!.targets[index].difficulty = owned(
            "questions",
            courseId,
            qid,
          ).difficulty;
        });
        const done = readyIds.length === plan!.targets.length;
        if (
          !sessionId &&
          (done || (plan!.kind === "diagnostic" && readyIds.length >= 2))
        )
          sessionId = createAssessment(
            courseId,
            readyIds,
            "learning",
            undefined,
            plan,
          );
        else if (sessionId) {
          const session = owned("assessment_sessions", courseId, sessionId);
          if (session.status === "active")
            run(
              "UPDATE assessment_sessions SET question_ids=? WHERE id=?",
              JSON.stringify(readyIds),
              sessionId,
            );
        }
        update(courseId, jobId, {
          session_id: sessionId,
          plan: JSON.stringify(plan),
          question_ids: JSON.stringify(readyIds),
          completed: readyIds.length,
          status: done ? "ready" : "running",
          stage: done
            ? "Your next questions are ready"
            : "Preparing the remaining questions",
          error: null,
        });
      })();
    for (let offset = ids.length; offset < plan.targets.length; offset += 2) {
      abort.signal.throwIfAborted();
      const current = jobFor(courseId, jobId);
      if (
        current.session_id &&
        owned("assessment_sessions", courseId, current.session_id).status ===
          "completed"
      ) {
        update(courseId, jobId, {
          status: "paused",
          stage: "Set finished early; reviewed questions saved",
        });
        return;
      }
      const prefix = [...ids],
        slots: (string | undefined)[] = [];
      const previousTimings = JSON.parse(jobFor(courseId, jobId).timings);
      const next = await questionsForPlan(
        courseId,
        { ...plan, targets: plan.targets.slice(offset, offset + 2) },
        abort.signal,
        {
          ...options,
          onAccepted(index, qid) {
            options.onAccepted?.(offset + index, qid);
            slots[index] = qid;
            const ready = [...prefix];
            for (const slot of slots) {
              if (!slot) break;
              ready.push(slot);
            }
            if (ready.length > prefix.length) publish(ready);
          },
          onProgress(event) {
            options.onProgress?.(event);
            const job = jobFor(courseId, jobId);
            if (["running", "ready"].includes(job.status))
              update(courseId, jobId, {
                ...(job.status === "running"
                  ? { stage: event.stage, completed: offset + event.accepted }
                  : {}),
                timings: JSON.stringify({
                  ...JSON.parse(job.timings),
                  lastBatchMs: event.elapsedMs,
                  lastBatchModelCalls: event.modelCalls,
                  modelCalls:
                    (previousTimings.modelCalls || 0) + event.modelCalls,
                  phaseMs: Object.fromEntries(
                    Object.entries(event.phaseMs).map(([phase, elapsed]) => [
                      phase,
                      (previousTimings.phaseMs?.[phase] || 0) + elapsed,
                    ]),
                  ),
                  totalMs: Date.now() - started,
                }),
              });
          },
        },
      );
      abort.signal.throwIfAborted();
      ids.push(...next);
      publish(ids);
    }
  } catch (error) {
    const job = jobFor(courseId, jobId);
    if (job.status === "running")
      update(courseId, jobId, {
        status: abort.signal.aborted ? "paused" : "error",
        stage: abort.signal.aborted
          ? "Preparation paused"
          : "Reviewed questions saved; preparation needs attention",
        error: abort.signal.aborted
          ? null
          : error instanceof Error &&
              /API.?KEY|sign in|log.?in|authentication/i.test(error.message)
            ? "The tutor is not connected. Check the tutor provider in Settings, then resume preparation. Your reviewed questions are saved."
            : "The next questions could not all be prepared. Resume to reuse saved reviewed questions and fill the remaining slots.",
      });
    // Keep diagnostic detail server-side. Never send draft answers or review notes.
    if (!abort.signal.aborted)
      console.warn(
        "StudyGraph practice preparation failed",
        error instanceof Error ? error.name : "Unknown error",
      );
  } finally {
    clearInterval(heartbeat);
    const job = jobFor(courseId, jobId);
    if (job.worker === workerId)
      update(courseId, jobId, { worker: null, lease_until: null });
  }
}
export function queuePracticeJob(
  courseId: string,
  jobId: string,
  options: GenerationOptions = {},
) {
  jobFor(courseId, jobId);
  const existing = workers.get(jobId);
  if (existing) return existing.promise;
  const abort = new AbortController();
  // Register before beginning so cancellation always reaches the worker.
  const promise = Promise.resolve()
    .then(() => preparePracticeJob(courseId, jobId, options))
    .finally(() => workers.delete(jobId));
  workers.set(jobId, { promise, abort });
  return promise;
}
export function currentPracticeJob(courseId: string, sessionId: string) {
  owned("assessment_sessions", courseId, sessionId);
  const job = one(
    "SELECT id FROM practice_jobs WHERE course_id=? AND session_id=?",
    courseId,
    sessionId,
  );
  return job ? publicPracticeJob(courseId, job.id) : null;
}
export function completedSet(
  courseId: string,
  sessionId: string,
  options: GenerationOptions = {},
) {
  const current = currentPracticeJob(courseId, sessionId);
  if (current && current.status !== "ready")
    pausePracticeJob(courseId, current.id);
  const jobId = nextPracticeJob(courseId, sessionId);
  if (jobId) void queuePracticeJob(courseId, jobId, options);
}
export function finishAnsweredSet(
  courseId: string,
  sessionId: string,
  options: GenerationOptions = {},
) {
  const session = owned("assessment_sessions", courseId, sessionId),
    plan = JSON.parse(session.practice_plan);
  if (
    session.status !== "active" ||
    plan.diagnosticVersion !== 2 ||
    session.mode !== "learning" ||
    session.practice_kind === "diagnostic"
  )
    return;
  const ids: string[] = JSON.parse(session.question_ids),
    state = JSON.parse(session.practice_state);
  if (
    ids.every(
      (qid) =>
        state.unsure?.[qid] ||
        one(
          "SELECT id FROM attempts WHERE session_id=? AND question_id=?",
          sessionId,
          qid,
        ),
    )
  ) {
    run(
      "UPDATE assessment_sessions SET status='completed',completed_at=? WHERE id=?",
      now(),
      sessionId,
    );
    completedSet(courseId, sessionId, options);
  }
}
