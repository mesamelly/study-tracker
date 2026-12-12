BEGIN IMMEDIATE;
CREATE TABLE knowledge_checks (
 id TEXT PRIMARY KEY,
 course_id TEXT NOT NULL,
 concept_id TEXT NOT NULL,
 title TEXT NOT NULL,
 description TEXT NOT NULL,
 skill TEXT NOT NULL,
 page_ids TEXT NOT NULL,
 provenance TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(id,course_id),
 UNIQUE(concept_id,title),
 FOREIGN KEY(concept_id,course_id) REFERENCES concepts(id,course_id)
);
CREATE TABLE knowledge_prerequisites (
 course_id TEXT NOT NULL,
 check_id TEXT NOT NULL,
 prerequisite_id TEXT NOT NULL,
 PRIMARY KEY(check_id,prerequisite_id),
 CHECK(check_id<>prerequisite_id),
 FOREIGN KEY(check_id,course_id) REFERENCES knowledge_checks(id,course_id),
 FOREIGN KEY(prerequisite_id,course_id) REFERENCES knowledge_checks(id,course_id)
);
CREATE TABLE question_knowledge (
 course_id TEXT NOT NULL,
 question_id TEXT PRIMARY KEY,
 check_id TEXT NOT NULL,
 FOREIGN KEY(question_id,course_id) REFERENCES questions(id,course_id),
 FOREIGN KEY(check_id,course_id) REFERENCES knowledge_checks(id,course_id)
);
CREATE INDEX knowledge_course ON knowledge_checks(course_id,concept_id);
CREATE INDEX question_knowledge_check ON question_knowledge(course_id,check_id);
INSERT INTO migrations VALUES(6,datetime('now'));
COMMIT;
