import fs from "node:fs/promises";
import { all, safeFile } from "../lib/db";
import { ingestBuffer } from "../lib/ingest";
for (const source of all("SELECT * FROM sources WHERE status=?", "error")) {
  console.log("Retry:", source.name);
  try {
    console.log(
      await ingestBuffer(
        source.course_id,
        source.name,
        await fs.readFile(safeFile(source.path)),
        source.lecture_id,
      ),
    );
  } catch (e) {
    console.error(e);
  }
}
