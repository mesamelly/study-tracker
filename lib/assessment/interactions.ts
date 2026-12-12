import { all, now, one, owned, run, sqlite, setPreference } from "../db";
import { createConversation } from "../store";
import { expose, publicSession } from "./engine";

export function skipPracticeQuestion(
  courseId: string,
  sessionId: string,
  questionId: string,
) {
  const session = owned("assessment_sessions", courseId, sessionId);
  if (
    session.mode !== "learning" ||
    session.practice_kind === "legacy" ||
    session.status !== "active"
  )
    throw new Error("This session does not support diagnostic skips.");
  if (!JSON.parse(session.question_ids).includes(questionId))
    throw new Error("Question is outside session");
  if (
    one(
      "SELECT id FROM attempts WHERE course_id=? AND session_id=? AND question_id=?",
      courseId,
      sessionId,
      questionId,
    )
  )
    throw new Error("This answer has already been submitted.");
  const state = JSON.parse(session.practice_state);
  if (state.unsure?.[questionId]) return publicSession(courseId, sessionId);
  const diagnostic =
    JSON.parse(session.practice_plan).diagnosticVersion === 2 &&
    session.practice_kind === "diagnostic";
  if (
    diagnostic &&
    JSON.parse(session.question_ids)[state.index || 0] !== questionId
  )
    throw new Error("Choose uncertainty for the current diagnostic question");
  state.unsure = { ...state.unsure, [questionId]: true };
  state.uncertaintyAt = { ...state.uncertaintyAt, [questionId]: now() };
  run(
    "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
    JSON.stringify(state),
    sessionId,
  );
  // Self-reported uncertainty is saved without inventing an incorrect attempt.
  return diagnostic
    ? publicSession(courseId, sessionId)
    : expose(courseId, sessionId, questionId, "solution");
}

export function advancePractice(courseId: string, sessionId: string) {
  const session = publicSession(courseId, sessionId);
  if (session.status !== "active" || session.practice_kind === "legacy")
    throw new Error("This session cannot advance.");
  const index = session.practiceState.index || 0;
  const question = session.questions[index];
  if (
    session.mode === "exam"
      ? !session.responses[question?.id]?.trim() ||
        session.responses[question?.id] === "[]"
      : !question?.submitted && !question?.unsure
  )
    throw new Error(
      "Answer the current question or choose ‘I’m not sure’ first.",
    );
  if (index >= session.questions.length - 1)
    throw new Error("Complete the practice to see your summary.");
  run(
    "UPDATE assessment_sessions SET practice_state=? WHERE id=?",
    JSON.stringify({ ...session.practiceState, index: index + 1 }),
    sessionId,
  );
  return publicSession(courseId, sessionId);
}

export function assessmentDiscussionContext(
  courseId: string,
  conversationId: string,
) {
  const link = one(
    "SELECT * FROM assessment_discussions WHERE course_id=? AND conversation_id=?",
    courseId,
    conversationId,
  );
  if (!link) return null;
  const session = publicSession(courseId, link.session_id);
  const question = session.questions.find((q) => q.id === link.question_id);
  if (
    !question?.solution ||
    (session.mode === "exam" && session.status !== "completed")
  )
    throw new Error("The solution is not available for discussion yet.");
  return {
    sessionId: session.id,
    questionId: question.id,
    prompt: question.prompt,
    options: question.options,
    submittedAnswer: question.answer || null,
    uncertainty: question.unsure,
    feedback: question.feedback,
    solution: question.solution,
    citations: question.citations,
    instructions:
      "This solution has already been disclosed. Explain the selected step directly, in a few clear steps. Do not turn this discussion into an assessment or infer new mastery. Offer a fresh short retest when helpful.",
  };
}

export function openAssessmentDiscussion(
  courseId: string,
  sessionId: string,
  questionId: string,
  selection = "",
) {
  const session = publicSession(courseId, sessionId);
  const question = session.questions.find((q) => q.id === questionId);
  if (
    !question?.solution ||
    (session.mode === "exam" && session.status !== "completed")
  )
    throw new Error(
      "Submit an answer or reveal the solution before discussing it.",
    );
  return sqlite.transaction(() => {
    let link = one(
      "SELECT conversation_id FROM assessment_discussions WHERE course_id=? AND session_id=? AND question_id=?",
      courseId,
      sessionId,
      questionId,
    );
    if (!link) {
      const concept = one(
        "SELECT c.* FROM question_concepts qc JOIN concepts c ON c.id=qc.concept_id WHERE qc.course_id=? AND qc.question_id=? LIMIT 1",
        courseId,
        questionId,
      )!;
      const conversationId = createConversation(
        courseId,
        `Solution: ${question.prompt.replace(/\s+/g, " ").slice(0, 55)}`,
        concept.id,
        concept.lecture_id,
      );
      run(
        "UPDATE conversations SET kind=? WHERE id=?",
        "assessment",
        conversationId,
      );
      run(
        "INSERT INTO assessment_discussions VALUES(?,?,?,?)",
        courseId,
        sessionId,
        questionId,
        conversationId,
      );
      link = { conversation_id: conversationId };
    }
    const draft = selection
      ? `Help me understand this step of the solution:\n\n> ${selection.slice(0, 5000)}`
      : "Please explain the solution in a few short steps, starting with the part my answer suggests I need help with.";
    setPreference(`draft:${link.conversation_id}`, draft);
    return { id: link.conversation_id as string, draft };
  })();
}
