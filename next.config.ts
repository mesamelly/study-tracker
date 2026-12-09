import type { NextConfig } from "next";
const config: NextConfig = {
  // AGENTS.md is the user's canonical tutor policy, not framework-generated guidance.
  agentRules: false,
  serverExternalPackages: ["better-sqlite3", "@openai/codex-sdk"],
  experimental: {
    agentUpgrade: false,
    agentFeedback: false,
    serverActions: { bodySizeLimit: "100mb" },
  },
};
export default config;
