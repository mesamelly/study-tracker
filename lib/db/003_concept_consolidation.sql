BEGIN IMMEDIATE;
ALTER TABLE concepts ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
WITH ordered AS (
 SELECT id, ROW_NUMBER() OVER (PARTITION BY course_id,lecture_id ORDER BY created_at,rowid)-1 AS position
 FROM concepts
)
UPDATE concepts SET position=(SELECT position FROM ordered WHERE ordered.id=concepts.id);
CREATE TABLE concept_aliases (
 id TEXT PRIMARY KEY,
 course_id TEXT NOT NULL REFERENCES courses(id),
 target_id TEXT NOT NULL,
 original TEXT NOT NULL,
 created_at TEXT NOT NULL,
 FOREIGN KEY(target_id,course_id) REFERENCES concepts(id,course_id),
 CHECK(id<>target_id)
);
CREATE INDEX concept_aliases_course ON concept_aliases(course_id,target_id);
CREATE INDEX concepts_lecture_position ON concepts(course_id,lecture_id,position);
INSERT INTO migrations VALUES(3,datetime('now'));
COMMIT;
