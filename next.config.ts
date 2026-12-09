import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["better-sqlite3", "@openai/codex-sdk"],
  experimental: { serverActions: { bodySizeLimit: "100mb" } },
};
export default config;
