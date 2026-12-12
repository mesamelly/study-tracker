#!/usr/bin/env node
// Local protocol fixture. Never invokes a model, reads credentials, or accesses sources.
const { createInterface } = require("node:readline");
const { once } = require("node:events");
const mode = process.argv
  .find((arg) => arg.startsWith("testMode="))
  ?.slice("testMode=".length)
  .replaceAll('"', "");
const features = Object.fromEntries(
  [
    "shell_tool",
    "unified_exec",
    "plugins",
    "apps",
    "hooks",
    "multi_agent",
    "multi_agent_v2",
    "browser_use",
    "computer_use",
    "image_generation",
    "view_image",
  ].map((name) => [name, false]),
);
const text = "A synthetic explanation: ∇ α 🧠 $x$ \\n\n".repeat(4000);
const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
const lines = createInterface({ input: process.stdin });
lines.on("line", async (line) => {
  const message = JSON.parse(line);
  if (message.id === 0) send({ id: 0, result: {} });
  if (message.id === 1)
    send({
      id: 1,
      result: { config: { features, mcp_servers: { studygraph: {} } } },
    });
  if (message.id === 2)
    send({
      id: 2,
      result: {
        activePermissionProfile: {
          id: mode === "denied" ? "unrestricted" : "studygraph",
        },
        approvalPolicy: "never",
        cwd: process.cwd(),
        thread: { id: "fixture-thread" },
      },
    });
  if (message.id === 3) {
    send({ id: 3, result: { turn: { id: "fixture-turn" } } });
    send({
      method: "item/started",
      params: { item: { id: "reading", type: "mcpToolCall" } },
    });
    if (mode === "waiting") return;
    send({
      method: "item/started",
      params: {
        item: {
          id: "answer",
          type: "agentMessage",
          phase: "final_answer",
          text: "",
        },
      },
    });
    const frame =
      JSON.stringify({
        method: "item/agentMessage/delta",
        params: { itemId: "answer", delta: text },
      }) + "\n";
    if (mode === "truncated") {
      process.stdout.end(frame.slice(0, 25653));
      process.stdin.destroy();
      return;
    }
    const bytes = Buffer.from(frame);
    for (let offset = 0; offset < bytes.length; offset += 997) {
      if (!process.stdout.write(bytes.subarray(offset, offset + 997)))
        await once(process.stdout, "drain");
      await new Promise((resolve) => setImmediate(resolve));
    }
    send({
      method: "turn/completed",
      params: { turn: { status: "completed" } },
    });
  }
});
