import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import fs from "node:fs";
import path from "node:path";
export const root = process.env.STUDYGRAPH_DATA_DIR || process.cwd();
export const workspace = path.join(root, "workspace");
fs.mkdirSync(path.join(root, "data"), { recursive: true });
fs.mkdirSync(workspace, { recursive: true });
const globalDb = globalThis as unknown as { studygraphDb?: Database.Database };
export const sqlite =
  globalDb.studygraphDb ||
  new Database(path.join(root, "data", "studygraph.db"));
if (process.env.NODE_ENV !== "production") globalDb.studygraphDb = sqlite;
sqlite.pragma("journal_mode = WAL");
sqlite.pragma("foreign_keys = ON");
sqlite.pragma("busy_timeout = 5000");
sqlite.exec(
  fs.readFileSync(path.join(process.cwd(), "lib/db/migration.sql"), "utf8"),
);
for (const [version, filename] of [
  [2, "002_misconception_ownership.sql"],
  [3, "003_concept_consolidation.sql"],
  [4, "004_short_practice.sql"],
  [5, "005_slide_annotations.sql"],
  [6, "006_knowledge_checks.sql"],
  [7, "007_practice_generation.sql"],
  [8, "008_conceptual_checks.sql"],
] as const) {
  // Next.js imports routes in parallel processes. Check under the write lock,
  // so a waiting process sees the migration committed by the first worker.
  sqlite
    .transaction(() => {
      if (
        !sqlite
          .prepare("SELECT version FROM migrations WHERE version=?")
          .get(version)
      ) {
        const sql = fs
          .readFileSync(path.join(process.cwd(), "lib/db", filename), "utf8")
          .replace(/^\s*(?:BEGIN IMMEDIATE|COMMIT);\s*$/gm, "");
        sqlite.exec(sql);
      }
    })
    .immediate();
}
export const db = drizzle(sqlite, { schema });
export type Row = Record<string, any>;
export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return sqlite.prepare(sql).all(...params) as T[];
}
export function one<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return sqlite.prepare(sql).get(...params) as T | undefined;
}
export function run(sql: string, ...params: unknown[]) {
  return sqlite.prepare(sql).run(...params);
}
export function now() {
  return new Date().toISOString();
}
export function id() {
  return crypto.randomUUID();
}
export function resolveConceptId(courseId: string, conceptId: string) {
  return (one(
    "SELECT target_id FROM concept_aliases WHERE course_id=? AND id=?",
    courseId,
    conceptId,
  )?.target_id || conceptId) as string;
}
export function owned(table: string, course: string, entity: string) {
  if (
    ![
      "lectures",
      "concepts",
      "sources",
      "source_pages",
      "conversations",
      "questions",
      "assessment_sessions",
      "attempts",
      "misconceptions",
      "knowledge_checks",
    ].includes(table)
  )
    throw new Error("Invalid entity");
  const row = one(
    `SELECT * FROM ${table} WHERE id=? AND course_id=?`,
    entity,
    course,
  );
  if (!row) throw new Error("Item not found in this course");
  return row;
}
export function safeFile(relative: string) {
  const resolved = path.resolve(workspace, relative);
  if (!resolved.startsWith(workspace + path.sep))
    throw new Error("Invalid workspace path");
  return resolved;
}
export function preference(key: string, fallback: unknown = null) {
  const row = one("SELECT value FROM user_preferences WHERE key=?", key);
  return row ? JSON.parse(row.value) : fallback;
}
export function setPreference(key: string, value: unknown) {
  run(
    "INSERT INTO user_preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    key,
    JSON.stringify(value),
  );
}
