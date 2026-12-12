import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { streamCodex } from "../lib/tutor/codex-stream";
import { JsonStreamError } from "../lib/json-lines";

const directory = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "studygraph-protocol-")),
);
const executable = path.join(directory, "codex-fixture");
fs.copyFileSync(
  new URL("./fixtures/codex-app-server.cjs", import.meta.url),
  executable,
);
fs.chmodSync(executable, 0o700);
const previousPath = process.env.CODEX_PATH;
process.env.CODEX_PATH = executable;
const request = {
  courseId: "test-only-course",
  prompt: "Synthetic test input",
};

test("Codex protocol reads fragmented large Unicode notifications through completion", async () => {
  const events = [];
  for await (const event of streamCodex(request, directory, {
    testMode: "complete",
  }))
    events.push(event);
  assert.ok(events.some((event) => event.type === "session"));
  const final = events.filter((event) => event.type === "text").at(-1)!;
  assert.equal(
    final.type === "text" && final.text,
    "A synthetic explanation: ∇ α 🧠 $x$ \\n\n".repeat(4000),
  );
});
test("truncated Codex stdout becomes a recoverable framing error", async () => {
  await assert.rejects(
    async () => {
      for await (const _ of streamCodex(request, directory, {
        testMode: "truncated",
      })) {
      }
    },
    (error: unknown) =>
      error instanceof JsonStreamError && error.reason === "incomplete",
  );
});
test("canceling a waiting Codex stream unblocks stdout and preserves AbortError", async () => {
  const abort = new AbortController();
  await assert.rejects(
    async () => {
      for await (const event of streamCodex(
        { ...request, signal: abort.signal },
        directory,
        { testMode: "waiting" },
      ))
        if (event.type === "status") abort.abort();
    },
    { name: "AbortError" },
  );
});
test("a provider configuration mismatch is still rejected without generating text", async () => {
  await assert.rejects(async () => {
    for await (const _ of streamCodex(request, directory, {
      testMode: "denied",
    })) {
    }
  }, /did not apply the course permissions/);
});
test.after(() => {
  if (previousPath === undefined) delete process.env.CODEX_PATH;
  else process.env.CODEX_PATH = previousPath;
  fs.rmSync(directory, { recursive: true, force: true });
});
