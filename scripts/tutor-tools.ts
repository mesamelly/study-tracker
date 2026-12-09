import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "node:fs";
import { all, owned, resolveConceptId, safeFile } from "../lib/db";
import { searchSources } from "../lib/retrieval";
import { learningText } from "../lib/retrieval/source-text";
import { getConcept } from "../lib/store";
import {
  createAssessment,
  generateQuestions,
  publicSession,
  submitAnswer,
  expose,
} from "../lib/assessment/engine";
import { generateLesson } from "../lib/tutor/generation";
import { id, now, run } from "../lib/db";
const courseId = process.env.STUDYGRAPH_COURSE_ID;
if (!courseId) throw new Error("Missing course scope");
const server = new McpServer({ name: "studygraph", version: "1.0.0" });
const result = (data: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(data) }],
});
server.registerTool(
  "search_course_materials",
  {
    description: "Search this course only. Solutions are excluded.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
      idempotentHint: true,
    },
    inputSchema: { query: z.string().max(500) },
  },
  ({ query }) => result(searchSources(courseId, query, 15)),
);
server.registerTool(
  "retrieve_concept",
  {
    description: "Get a concept and its deterministic evidence estimates.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
      idempotentHint: true,
    },
    inputSchema: { conceptId: z.string().uuid() },
  },
  ({ conceptId }) => result(getConcept(courseId, conceptId)),
);
server.registerTool(
  "retrieve_original_slide",
  {
    description:
      "Get original slide text, citation, and optionally its original page image.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
      idempotentHint: true,
    },
    inputSchema: {
      pageId: z.string().uuid(),
      includeImage: z.boolean(),
      startOffset: z.number().int().min(0).default(0),
      maxCharacters: z.number().int().min(100).max(15000).default(10000),
    },
  },
  ({ pageId, includeImage, startOffset, maxCharacters }) => {
    const page = owned("source_pages", courseId, pageId);
    const source = owned("sources", courseId, page.source_id);
    if (source.kind === "solution")
      throw new Error("Solutions require an explicit reveal in practice.");
    const readable = learningText(page.text);
    const text = result({
      pageId,
      page: page.page,
      text: readable.slice(startOffset, startOffset + maxCharacters),
      totalCharacters: readable.length,
      nextOffset:
        startOffset + maxCharacters < readable.length
          ? startOffset + maxCharacters
          : null,
      citation: `/?course=${courseId}&view=sources&source=${source.id}&page=${page.page}`,
    });
    if (includeImage && page.image)
      return {
        content: [
          ...text.content,
          {
            type: "image" as const,
            data: fs.readFileSync(safeFile(page.image)).toString("base64"),
            mimeType: "image/png",
          },
        ],
      };
    return text;
  },
);
server.registerTool(
  "find_related_concepts",
  {
    description: "Inspect prerequisites and related concepts in this course.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
      idempotentHint: true,
    },
    inputSchema: { conceptId: z.string().uuid() },
  },
  ({ conceptId }) => {
    conceptId = resolveConceptId(courseId, conceptId);
    owned("concepts", courseId, conceptId);
    return result(
      all(
        "SELECT * FROM concept_edges WHERE course_id=? AND (from_id=? OR to_id=?)",
        courseId,
        conceptId,
        conceptId,
      ),
    );
  },
);
server.registerTool(
  "inspect_study_progress",
  {
    description: "Get real assessment evidence and mistake records.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      openWorldHint: false,
      idempotentHint: true,
    },
    inputSchema: {},
  },
  () =>
    result({
      concepts: all("SELECT id FROM concepts WHERE course_id=?", courseId).map(
        (c) => getConcept(courseId, c.id),
      ),
      misconceptions: all(
        "SELECT * FROM misconceptions WHERE course_id=?",
        courseId,
      ),
    }),
);
server.registerTool(
  "generate_assessment_question",
  {
    description:
      "When the learner asks to be assessed, create one validated question and persist a conversational assessment session. Return only the public question, never its solution. Use related prerequisite concepts to diagnose a gap; do not assume a misconception.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: { conceptIds: z.array(z.string().uuid()).min(1).max(5) },
  },
  async ({ conceptIds }, extra) => {
    const questions = await generateQuestions(
      courseId,
      conceptIds,
      1,
      extra.signal,
    );
    return result(
      publicSession(courseId, createAssessment(courseId, questions)),
    );
  },
);
server.registerTool(
  "evaluate_assessment_answer",
  {
    description:
      "Evaluate the learner's actual submitted answer for an existing assessment, retain the immutable attempt, and deterministically update skill evidence. Never invent an answer on the learner's behalf. The session and question must belong to this course.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      sessionId: z.string().uuid(),
      questionId: z.string().uuid(),
      answer: z.string().trim().min(1).max(30000),
    },
  },
  async ({ sessionId, questionId, answer }, extra) => {
    const session = owned("assessment_sessions", courseId, sessionId);
    if (session.mode === "exam" && session.status !== "completed")
      throw new Error(
        "Complete the examination before requesting answer evaluation.",
      );
    owned("questions", courseId, questionId);
    const conversationId = process.env.STUDYGRAPH_CONVERSATION_ID;
    if (!conversationId)
      throw new Error("Conversational grading requires a scoped conversation.");
    owned("conversations", courseId, conversationId);
    const messages = all(
      "SELECT content FROM messages WHERE course_id=? AND conversation_id=? AND role=? ORDER BY created_at DESC LIMIT 6",
      courseId,
      conversationId,
      "user",
    );
    if (!messages.some((message) => message.content.includes(answer.trim())))
      throw new Error(
        "Submit the learner's original answer verbatim; do not invent or rewrite it.",
      );
    return result(
      await submitAnswer(
        courseId,
        sessionId,
        questionId,
        answer,
        undefined,
        extra.signal,
      ),
    );
  },
);
server.registerTool(
  "assessment_help",
  {
    description:
      "Before giving any hint or revealing a reference solution for an assessed question, call this tool. It records assistance before disclosure. Use only when the learner asks for help; examination restrictions are enforced.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      sessionId: z.string().uuid(),
      questionId: z.string().uuid(),
      kind: z.enum(["hint", "solution"]),
    },
  },
  ({ sessionId, questionId, kind }) =>
    result(expose(courseId, sessionId, questionId, kind)),
);
server.registerTool(
  "generate_concept_lesson",
  {
    description:
      "Generate and save a source-grounded lesson when requested. Creates a revision and preserves prior lesson content and notes.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: { conceptId: z.string().uuid() },
  },
  async ({ conceptId }, extra) =>
    result({
      markdown: await generateLesson(courseId, conceptId, extra.signal),
    }),
);
server.registerTool(
  "save_explanation",
  {
    description:
      "Save an explanation or annotation to the selected concept when the learner asks to keep it.",
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      conceptId: z.string().uuid(),
      content: z.string().min(1).max(50000),
    },
  },
  ({ conceptId, content }) => {
    owned("concepts", courseId, conceptId);
    const noteId = id();
    run(
      "INSERT INTO notes VALUES(?,?,?,?,?,?)",
      noteId,
      courseId,
      conceptId,
      content,
      "explanation",
      now(),
    );
    return result({ saved: true, noteId });
  },
);
await server.connect(new StdioServerTransport());
