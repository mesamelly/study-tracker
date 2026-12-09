import { proposedLecture } from "./import-structure";
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  all,
  id,
  now,
  one,
  owned,
  run,
  safeFile,
  sqlite,
  workspace,
} from "./db";
import { skills } from "./types";
const execute = promisify(execFile);
export { proposedLecture } from "./import-structure";
export function ensureLecture(courseId: string, title: string, position = 500) {
  const existing = one(
    "SELECT id FROM lectures WHERE course_id=? AND title=?",
    courseId,
    title,
  );
  if (existing) return existing.id as string;
  const lectureId = id();
  run(
    "INSERT INTO lectures VALUES(?,?,?,?)",
    lectureId,
    courseId,
    title,
    position,
  );
  return lectureId;
}
export async function ingestBuffer(
  courseId: string,
  name: string,
  buffer: Buffer,
  lectureId?: string,
) {
  if (!one("SELECT id FROM courses WHERE id=?", courseId))
    throw new Error("Course not found");
  if (buffer.length > 200 * 1024 * 1024) throw new Error("File exceeds 200 MB");
  const ext = path.extname(name).toLowerCase();
  if (![".pdf", ".txt", ".md", ".srt", ".vtt"].includes(ext))
    throw new Error(`Unsupported file: ${name}`);
  const digest = createHash("sha256").update(buffer).digest("hex");
  const existing = one(
    "SELECT * FROM sources WHERE course_id=? AND sha256=?",
    courseId,
    digest,
  );
  if (existing?.status === "ready") return { id: existing.id, duplicate: true };
  const proposal = proposedLecture(name);
  lectureId =
    lectureId || ensureLecture(courseId, proposal.title, proposal.position);
  owned("lectures", courseId, lectureId);
  const sourceId = existing?.id || id();
  const relative = path.join(
    courseId,
    "sources",
    sourceId,
    path.basename(name),
  );
  const target = safeFile(relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, buffer, { flag: existing ? "w" : "wx" });
  const kind = /solution|_sol\b/i.test(name)
    ? "solution"
    : /exam|midterm|final/i.test(name)
      ? "exam"
      : ext === ".pdf"
        ? "slides"
        : ext === ".md"
          ? "reading"
          : "transcript";
  if (!existing)
    run(
      "INSERT INTO sources(id,course_id,lecture_id,name,kind,path,sha256,status,created_at) VALUES(?,?,?,?,?,?,?,?,?)",
      sourceId,
      courseId,
      lectureId,
      path.basename(name),
      kind,
      relative,
      digest,
      "processing",
      now(),
    );
  try {
    let pages: {
      page: number;
      text: string;
      image?: string;
      headings?: string[];
    }[];
    if (ext === ".pdf") {
      const { stdout } = await execute(
        process.env.STUDYGRAPH_PYTHON || "python3",
        [
          path.join(process.cwd(), "scripts/extract_pdf.py"),
          target,
          path.join(path.dirname(target), "pages"),
        ],
        { maxBuffer: 80 * 1024 * 1024, timeout: 300000 },
      );
      pages = JSON.parse(stdout);
    } else {
      const text = buffer.toString("utf8");
      pages = [
        {
          page: 1,
          text,
          headings:
            ext === ".md"
              ? text
                  .split("\n")
                  .filter((s) => /^#{1,3} /.test(s))
                  .map((s) => s.replace(/^#+ /, ""))
              : [],
        },
      ];
    }
    sqlite.transaction(() => {
      const old = all(
        "SELECT id FROM source_pages WHERE source_id=?",
        sourceId,
      );
      for (const p of old) run("DELETE FROM source_fts WHERE page_id=?", p.id);
      // Reindex updates text/images by stable page IDs and preserves all concept links.
      for (const page of pages) {
        const pid =
          one(
            "SELECT id FROM source_pages WHERE source_id=? AND page=?",
            sourceId,
            page.page,
          )?.id || id();
        run(
          "INSERT INTO source_pages VALUES(?,?,?,?,?,?) ON CONFLICT(source_id,page) DO UPDATE SET text=excluded.text,image=excluded.image",
          pid,
          courseId,
          sourceId,
          page.page,
          page.text,
          page.image ? path.relative(workspace, page.image) : null,
        );
        if (kind !== "solution")
          run("INSERT INTO source_fts VALUES(?,?,?)", pid, courseId, page.text);
      }
      run(
        "UPDATE sources SET status=?,error=NULL WHERE id=?",
        "ready",
        sourceId,
      );
    })();
    return { id: sourceId, pages: pages.length, duplicate: false };
  } catch (error) {
    run(
      "UPDATE sources SET status=?,error=? WHERE id=?",
      "error",
      String(error),
      sourceId,
    );
    throw error;
  }
}
export async function importPath(
  courseId: string,
  input: string,
  lectureHint?: string,
) {
  const stat = await fs.stat(input);
  if (stat.isDirectory()) {
    const result: unknown[] = [];
    const candidate = proposedLecture(path.basename(input));
    const folderLecture =
      candidate.position < 100 ? candidate.title : lectureHint;
    for (const entry of (await fs.readdir(input, { withFileTypes: true })).sort(
      (a, b) => a.name.localeCompare(b.name),
    )) {
      if (entry.name.startsWith(".")) continue;
      if (entry.isDirectory())
        result.push(
          ...((await importPath(
            courseId,
            path.join(input, entry.name),
            folderLecture,
          )) as unknown[]),
        );
      else if (/\.(pdf|txt|md|srt|vtt)$/i.test(entry.name))
        try {
          result.push(
            await ingestBuffer(
              courseId,
              (folderLecture ? folderLecture + "/" : "") + entry.name,
              await fs.readFile(path.join(input, entry.name)),
            ),
          );
        } catch (e) {
          result.push({ name: entry.name, error: String(e) });
        }
    }
    return result;
  }
  return [
    await ingestBuffer(
      courseId,
      (lectureHint ? lectureHint + "/" : "") + path.basename(input),
      await fs.readFile(input),
    ),
  ];
}
