BEGIN IMMEDIATE;
CREATE TABLE slide_annotations (
 id TEXT PRIMARY KEY,
 course_id TEXT NOT NULL,
 page_id TEXT NOT NULL,
 fingerprint TEXT NOT NULL,
 content TEXT NOT NULL,
 context TEXT NOT NULL,
 created_at TEXT NOT NULL,
 FOREIGN KEY(page_id,course_id) REFERENCES source_pages(id,course_id)
);
CREATE INDEX slide_annotations_page ON slide_annotations(course_id,page_id,fingerprint,created_at);
INSERT INTO migrations VALUES(5,datetime('now'));
COMMIT;
