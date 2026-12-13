import fs from "node:fs";
import { owned, safeFile } from "../db";
import type { QuestionInput } from "./engine";
import type { PracticeTarget } from "./adaptive";

/** Student-facing wording is self-contained; citations remain private provenance. */
export function validateConceptualQuestion(
  courseId: string,
  q: QuestionInput,
  target?: PracticeTarget,
) {
  const wording = [q.prompt, ...q.options].join("\n");
  const references = [wording, q.solution, ...q.hints].join("\n");
  if (
    /\b(?:slides?|pages?|figures?|fig\.?)\s*(?:#|no\.?|number)?\s*\d+\b/i.test(
      references,
    )
  )
    throw new Error(
      "Make the question self-contained without numbered slide, page, or figure references.",
    );
  if (/\b(?:paper|authors?|arxiv|doi)\b|\bet\s+al\b/i.test(references))
    throw new Error(
      "Test the underlying concept without referring to a paper or its authors.",
    );
  if (/!\[|\]\(https?:|\/api\/figure\//i.test(wording))
    throw new Error(
      "Provide the original figure through the validated figure field.",
    );
  if (
    !q.figurePageId &&
    /\b(?:figure|graph|plot|diagram|image|curve)\s+(?:above|below|shown|pictured|highlighted)\b|\b(?:shown|pictured|highlighted)\s+(?:above|below)\b|\b(?:included|attached|following)\s+(?:figure|graph|plot|diagram|image)\b|\bin\s+(?:this|the)\s+(?:figure|plot|diagram|image)\b/i.test(
      wording,
    )
  )
    throw new Error(
      "Include the actual image when the question depends on a visual.",
    );
  if (q.figurePageId) {
    const page = owned("source_pages", courseId, q.figurePageId),
      source = owned("sources", courseId, page.source_id);
    if (
      source.kind === "solution" ||
      !page.image ||
      !fs.existsSync(safeFile(page.image))
    )
      throw new Error(
        "The question figure must be an available original course image.",
      );
    const knowledgeId = target?.knowledgeId || q.knowledgeId;
    if (
      knowledgeId &&
      !JSON.parse(
        owned("knowledge_checks", courseId, knowledgeId).page_ids,
      ).includes(page.id)
    )
      throw new Error("The figure must support this exact conceptual ability.");
  }
  return q;
}
