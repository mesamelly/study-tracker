/** Explicitly test-only review provenance for synthetic browser/unit fixtures. */
import { run, now } from "../../lib/db";
import { saveQuestion, questionSchema } from "../../lib/assessment/engine";
import {
  questionFingerprint,
  questionReviewVersion,
} from "../../lib/assessment/generation";
export function saveReviewedFixture(courseId: string, input: unknown) {
  const question = questionSchema.parse(input),
    qid = saveQuestion(courseId, question);
  if (question.knowledgeId)
    run(
      "INSERT INTO question_reviews VALUES(?,?,?,?,?,?)",
      courseId,
      qid,
      questionFingerprint(courseId, {
        knowledgeId: question.knowledgeId,
        conceptId: question.conceptIds[0],
        skill: question.rubric[0].skill,
        difficulty: question.difficulty,
        focus: question.focus || "Synthetic fixture",
        reason: "Test fixture",
      }),
      questionReviewVersion,
      JSON.stringify({ fixture: true }),
      now(),
    );
  return qid;
}
