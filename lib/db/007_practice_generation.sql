BEGIN IMMEDIATE;
CREATE TABLE question_reviews (
 course_id TEXT NOT NULL,
 question_id TEXT PRIMARY KEY,
 fingerprint TEXT NOT NULL,
 version INTEGER NOT NULL,
 review TEXT NOT NULL,
 reviewed_at TEXT NOT NULL,
 FOREIGN KEY(question_id,course_id) REFERENCES questions(id,course_id)
);
CREATE TABLE practice_jobs (
 id TEXT PRIMARY KEY,
 course_id TEXT NOT NULL REFERENCES courses(id),
 request_key TEXT NOT NULL,
 parent_session_id TEXT,
 session_id TEXT,
 input TEXT NOT NULL,
 plan TEXT,
 question_ids TEXT NOT NULL DEFAULT '[]',
 status TEXT NOT NULL DEFAULT 'queued',
 stage TEXT NOT NULL DEFAULT 'Preparing topics',
 completed INTEGER NOT NULL DEFAULT 0,
 total INTEGER NOT NULL DEFAULT 6,
 timings TEXT NOT NULL DEFAULT '{}',
 error TEXT,
 worker TEXT,
 lease_until TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(id,course_id),
 UNIQUE(course_id,request_key),
 UNIQUE(parent_session_id),
 FOREIGN KEY(parent_session_id,course_id) REFERENCES assessment_sessions(id,course_id),
 FOREIGN KEY(session_id,course_id) REFERENCES assessment_sessions(id,course_id)
);
CREATE INDEX practice_jobs_course ON practice_jobs(course_id,status,created_at);
INSERT INTO migrations VALUES(7,datetime('now'));
COMMIT;
