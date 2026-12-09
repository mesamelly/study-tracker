import { createCourse } from "../lib/store";
import { one } from "../lib/db";
import { importPath } from "../lib/ingest";
const args = process.argv.slice(2);
const input = args[0];
if (!input) {
  console.error(
    'Usage: npm run import -- /path/to/materials --title "Deep learning" --code 6.7960 --semester "Fall 2026" [--course-id UUID]',
  );
  process.exit(1);
}
const option = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const courseId =
  option("--course-id") ||
  createCourse({
    title: option("--title") || "Imported course",
    code: option("--code"),
    semester: option("--semester"),
  });
if (!one("SELECT id FROM courses WHERE id=?", courseId))
  throw new Error("Course not found");
console.log("Course:", courseId);
console.log(JSON.stringify(await importPath(courseId, input), null, 2));
