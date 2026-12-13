"use client";
import { BookOpenIcon, ExamIcon } from "@phosphor-icons/react";
import { api, Button, useSG } from "./shared";
import { sessionLectureId } from "@/lib/lecture-navigation";

export function LectureWorkflow({
  lectureId,
  active,
}: {
  lectureId: string;
  active: "notes" | "practice";
}) {
  const { go } = useSG();
  return (
    <nav className="lecture-workflow" aria-label="Lecture workspace">
      <Button
        aria-current={active === "notes" ? "page" : undefined}
        onClick={() =>
          go({
            view: "lecture",
            lecture: lectureId,
            concept: undefined,
            session: undefined,
            thread: undefined,
          })
        }
      >
        <BookOpenIcon />
        Official notes
      </Button>
      <Button
        aria-current={active === "practice" ? "page" : undefined}
        onClick={() =>
          go({
            view: "practice",
            lecture: lectureId,
            concept: undefined,
            session: undefined,
          })
        }
      >
        <ExamIcon />
        Practice
      </Button>
    </nav>
  );
}
export function LecturePracticeButton({ lectureId }: { lectureId: string }) {
  const { data, location, go, refresh, task, busy } = useSG();
  const session = data.sessions.find(
    (session) =>
      session.status === "active" &&
      JSON.parse(session.practice_plan || "{}").diagnosticVersion === 2 &&
      JSON.parse(session.practice_plan || "{}").conceptualPolicy === 3 &&
      sessionLectureId(session, data.concepts) === lectureId &&
      JSON.parse(session.practice_plan || "{}").lectureId === lectureId,
  );
  const earlier = data.sessions.find(
    (session) =>
      session.status === "active" &&
      sessionLectureId(session, data.concepts) === lectureId &&
      JSON.parse(session.practice_plan || "{}").conceptualPolicy !== 3,
  );
  const resume = (sessionId: string) =>
    go({
      view: "practice",
      lecture: lectureId,
      concept: undefined,
      session: sessionId,
    });
  return (
    <div className="actions wrap">
      <Button
        primary
        disabled={!!busy}
        onClick={() =>
          task(async () => {
            if (session) {
              go({
                view: "practice",
                lecture: lectureId,
                concept: undefined,
                session: session.id,
              });
              return;
            }
            const result = await api("startPractice", {
              courseId: location.course,
              lectureId,
              kind: "diagnostic",
              mode: "learning",
              count: 1,
              diagnosticVersion: 2,
              difficulty: "auto",
            });
            await refresh();
            go({
              view: "practice",
              lecture: lectureId,
              concept: undefined,
              job: result.id,
              session: undefined,
            });
          }, "Preparing short questions from this lecture")
        }
      >
        {session ? "Resume lecture practice" : "Start quick diagnostic"}
      </Button>
      {!session && earlier && (
        <Button disabled={!!busy} onClick={() => resume(earlier.id)}>
          Resume lecture practice
        </Button>
      )}
    </div>
  );
}
export function SavedLectureWork({ lectureId }: { lectureId: string }) {
  const { data, go } = useSG();
  const references = (data.savedReferences || []).filter(
    (reference) => reference.lecture_id === lectureId,
  );
  if (!references.length) return null;
  return (
    <details className="saved-lecture-work">
      <summary>Earlier explanations and personal notes</summary>
      <p>
        Your previous study work remains available here. The official lecture
        notes are the main reading copy.
      </p>
      {references.map((reference) => (
        <Button
          key={reference.id}
          onClick={() =>
            go({
              view: "reference",
              lecture: lectureId,
              concept: reference.id,
              session: undefined,
              thread: undefined,
            })
          }
        >
          {reference.title}
        </Button>
      ))}
    </details>
  );
}
