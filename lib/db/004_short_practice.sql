BEGIN IMMEDIATE;
ALTER TABLE questions ADD COLUMN practice_meta TEXT;
ALTER TABLE assessment_sessions ADD COLUMN practice_kind TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE assessment_sessions ADD COLUMN practice_plan TEXT NOT NULL DEFAULT '{}';
ALTER TABLE assessment_sessions ADD COLUMN practice_state TEXT NOT NULL DEFAULT '{}';
CREATE TABLE assessment_discussions (
 course_id TEXT NOT NULL,
 session_id TEXT NOT NULL,
 question_id TEXT NOT NULL,
 conversation_id TEXT NOT NULL,
 PRIMARY KEY(session_id,question_id),
 FOREIGN KEY(session_id,course_id) REFERENCES assessment_sessions(id,course_id),
 FOREIGN KEY(question_id,course_id) REFERENCES questions(id,course_id),
 FOREIGN KEY(conversation_id,course_id) REFERENCES conversations(id,course_id)
);
INSERT INTO migrations VALUES(4,datetime('now'));
COMMIT;
