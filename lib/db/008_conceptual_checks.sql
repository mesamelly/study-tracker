BEGIN IMMEDIATE;
CREATE TABLE knowledge_check_policies (
 course_id TEXT NOT NULL,
 check_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 PRIMARY KEY(check_id,version),
 FOREIGN KEY(check_id,course_id) REFERENCES knowledge_checks(id,course_id)
);
INSERT INTO knowledge_check_policies SELECT course_id,id,1 FROM knowledge_checks;
INSERT INTO migrations VALUES(8,datetime('now'));
COMMIT;
