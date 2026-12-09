import { sqlite } from "../lib/db";
console.log(
  "StudyGraph database initialized. Schema version:",
  sqlite.prepare("SELECT max(version) AS version FROM migrations").get(),
);
