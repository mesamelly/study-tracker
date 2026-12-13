import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { Codex } from "@openai/codex-sdk";
import OpenAI from "openai";
import { z } from "zod";
import { workspace } from "../db";
import { streamCodex } from "./codex-stream";
import { notesTimeoutMs } from "./timeouts";
export type ProviderRequest = {
  courseId: string;
  conversationId?: string;
  prompt: string;
  sessionId?: string;
  signal?: AbortSignal;
  schema?: z.ZodType;
  incremental?: boolean;
  readOnlyTools?: boolean;
};
export type ProviderEvent =
  | { type: "text"; text: string }
  | { type: "session"; id: string }
  | { type: "status"; text: string };
export interface TutorProvider {
  name: string;
  canInspectFigures?: boolean;
  stream(request: ProviderRequest): AsyncGenerator<ProviderEvent>;
}
export function providerStatus() {
  const name = process.env.STUDYGRAPH_PROVIDER || "codex";
  if (name === "openai")
    return {
      name,
      ready: !!process.env.OPENAI_API_KEY,
      detail: process.env.OPENAI_API_KEY
        ? "Model API configured"
        : "Set OPENAI_API_KEY on the server to use this provider.",
    };
  try {
    const result = spawnSync(
      process.env.CODEX_PATH || "codex",
      ["login", "status"],
      { encoding: "utf8", timeout: 4000 },
    );
    const login = (result.stdout || "") + (result.stderr || "");
    return {
      name,
      ready: result.status === 0 && /logged in/i.test(login),
      detail: login
        .split("\n")
        .filter((line) => !line.startsWith("WARNING:"))
        .join("\n")
        .trim(),
    };
  } catch {
    return {
      name,
      ready: false,
      detail:
        "Install Codex CLI and run codex login, or configure the model API provider.",
    };
  }
}
class CodexProvider implements TutorProvider {
  name = "codex";
  canInspectFigures = true;
  async *stream(request: ProviderRequest): AsyncGenerator<ProviderEvent> {
    const directory = path.join(workspace, request.courseId);
    fs.mkdirSync(directory, { recursive: true });
    const config = {
      features: {
        shell_tool: false,
        unified_exec: false,
        plugins: false,
        apps: false,
        hooks: false,
        multi_agent: false,
        multi_agent_v2: false,
        browser_use: false,
        computer_use: false,
        image_generation: false,
        view_image: false,
      },
      agents: { enabled: false },
      project_doc_max_bytes: 0,
      project_root_markers: [],
      web_search: "disabled",
      default_permissions: "studygraph",
      mcp_servers: {
        studygraph: {
          default_tools_approval_mode: "auto",
          enabled_tools:
            request.schema || request.readOnlyTools
              ? [
                  "search_course_materials",
                  "retrieve_concept",
                  "retrieve_original_slide",
                  "find_related_concepts",
                  "inspect_study_progress",
                ]
              : [
                  "search_course_materials",
                  "retrieve_concept",
                  "retrieve_original_slide",
                  "find_related_concepts",
                  "inspect_study_progress",
                  "generate_assessment_question",
                  "evaluate_assessment_answer",
                  "assessment_help",
                  "generate_concept_lesson",
                  "save_explanation",
                ],
          tools: {
            generate_assessment_question: { approval_mode: "approve" },
            evaluate_assessment_answer: { approval_mode: "approve" },
            assessment_help: { approval_mode: "approve" },
            generate_concept_lesson: { approval_mode: "approve" },
            save_explanation: { approval_mode: "approve" },
          },
          tool_timeout_sec: Math.ceil(notesTimeoutMs() / 1000),
          command: process.execPath,
          args: [
            "--import",
            path.join(process.cwd(), "node_modules/tsx/dist/loader.mjs"),
            path.join(process.cwd(), "scripts/tutor-tools.ts"),
          ],
          cwd: process.cwd(),
          env: {
            STUDYGRAPH_COURSE_ID: request.courseId,
            STUDYGRAPH_DATA_DIR:
              process.env.STUDYGRAPH_DATA_DIR || process.cwd(),
            STUDYGRAPH_CONVERSATION_ID: request.conversationId || "",
          },
          startup_timeout_sec: 30,
        },
      },
    };
    if (request.incremental) {
      yield* streamCodex(request, directory, {
        ...config,
        permissions: {
          studygraph: {
            filesystem: {
              ":root": "deny",
              ":minimal": "read",
              [directory]: "read",
            },
            network: { enabled: false },
          },
        },
      });
      return;
    }
    const client = new Codex({
      codexPathOverride: path.join(process.cwd(), "scripts/codex-tutor.sh"),
      config,
      configOverrides: [
        `permissions.studygraph.filesystem={":root"="deny",":minimal"="read",${JSON.stringify(directory)}="read"}`,
        "permissions.studygraph.network.enabled=false",
      ],
    });
    const options = {
      workingDirectory: directory,
      skipGitRepoCheck: true,
      approvalPolicy: "never" as const,
      webSearchMode: "disabled" as const,
    };
    const thread = request.sessionId
      ? client.resumeThread(request.sessionId, options)
      : client.startThread(options);
    const { events } = await thread.runStreamed(request.prompt, {
      signal: request.signal,
      outputSchema: request.schema ? z.toJSONSchema(request.schema) : undefined,
    });
    const texts = new Map<string, string>();
    let finalText = "";
    for await (const event of events) {
      if (event.type === "thread.started")
        yield { type: "session", id: event.thread_id };
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "turn.failed") throw new Error(event.error.message);
      if (
        ["item.started", "item.updated", "item.completed"].includes(
          event.type,
        ) &&
        "item" in event
      ) {
        if (event.item.type === "agent_message") {
          finalText = event.item.text;
          texts.set(event.item.id, event.item.text);
          if (!request.schema)
            yield { type: "text", text: [...texts.values()].join("\n\n") };
        } else if (
          event.type === "item.started" &&
          event.item.type === "mcp_tool_call"
        )
          yield {
            type: "status",
            text: "Reading relevant course material…",
          };
      }
    }
    if (request.schema) yield { type: "text", text: finalText };
  }
}
class ModelApiProvider implements TutorProvider {
  name = "openai";
  async *stream(request: ProviderRequest): AsyncGenerator<ProviderEvent> {
    if (!process.env.OPENAI_API_KEY)
      throw new Error(
        "OPENAI_API_KEY is missing. ChatGPT sign-in does not provide an API key.",
      );
    const client = new OpenAI({ timeout: notesTimeoutMs() });
    const stream = await client.responses.create(
      {
        model: process.env.OPENAI_MODEL || "gpt-5.1",
        input: request.prompt,
        stream: true,
        store: false,
        ...(request.schema
          ? {
              text: {
                format: {
                  type: "json_schema" as const,
                  name: "studygraph_output",
                  schema: z.toJSONSchema(request.schema),
                  strict: true,
                },
              },
            }
          : {}),
      },
      { signal: request.signal },
    );
    let text = "";
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") {
        text += event.delta;
        yield { type: "text", text };
      }
      if (event.type === "error") throw new Error(event.message);
    }
  }
}
export function provider(): TutorProvider {
  return (process.env.STUDYGRAPH_PROVIDER || "codex") === "openai"
    ? new ModelApiProvider()
    : new CodexProvider();
}
export async function structured<T extends z.ZodType>(
  courseId: string,
  prompt: string,
  schema: T,
  signal?: AbortSignal,
  onEvent?: (event: ProviderEvent) => void,
): Promise<z.infer<T>> {
  let output = "";
  const timeout = AbortSignal.timeout(240000);
  try {
    for await (const event of provider().stream({
      courseId,
      prompt,
      schema,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })) {
      onEvent?.(event);
      if (event.type === "text") output = event.text;
    }
  } catch (error) {
    if (timeout.aborted && !signal?.aborted)
      throw new Error(
        "The AI request exceeded four minutes. Please retry; completed extraction batches are cached.",
      );
    throw error;
  }
  return schema.parse(
    JSON.parse(output.replace(/^```(?:json)?\s*|\s*```$/g, "")),
  );
}
