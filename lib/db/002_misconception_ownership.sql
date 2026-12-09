BEGIN IMMEDIATE;
CREATE UNIQUE INDEX IF NOT EXISTS misconceptions_owner ON misconceptions(id,course_id);
CREATE TABLE IF NOT EXISTS misconception_evidence_v2 (
 course_id TEXT NOT NULL,
 misconception_id TEXT NOT NULL,
 attempt_id TEXT NOT NULL,
 kind TEXT NOT NULL,
 PRIMARY KEY(misconception_id,attempt_id),
 FOREIGN KEY(misconception_id,course_id) REFERENCES misconceptions(id,course_id),
 FOREIGN KEY(attempt_id,course_id) REFERENCES attempts(id,course_id)
);
INSERT OR IGNORE INTO misconception_evidence_v2 SELECT * FROM misconception_evidence;
DROP TABLE misconception_evidence;
ALTER TABLE misconception_evidence_v2 RENAME TO misconception_evidence;
INSERT OR IGNORE INTO migrations VALUES(2,datetime('now'));
COMMIT;
