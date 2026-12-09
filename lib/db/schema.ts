import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";
export const courses = sqliteTable("courses", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  code: text("code").notNull(),
  semester: text("semester").notNull(),
  color: text("color").notNull(),
  position: integer("position").notNull(),
  archived: integer("archived").notNull(),
  examDate: text("exam_date"),
  createdAt: text("created_at").notNull(),
});
export const lectures = sqliteTable("lectures", {
  id: text("id").primaryKey(),
  courseId: text("course_id")
    .notNull()
    .references(() => courses.id),
  title: text("title").notNull(),
  position: integer("position").notNull(),
});
export const concepts = sqliteTable("concepts", {
  id: text("id").primaryKey(),
  courseId: text("course_id")
    .notNull()
    .references(() => courses.id),
  lectureId: text("lecture_id")
    .notNull()
    .references(() => lectures.id),
  title: text("title").notNull(),
  description: text("description").notNull(),
  skills: text("skills").notNull(),
  introduced: integer("introduced").notNull(),
  lesson: text("lesson"),
  createdAt: text("created_at").notNull(),
  position: integer("position").notNull().default(0),
});
export const preferences = sqliteTable("user_preferences", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
export const evidence = sqliteTable("assessment_evidence", {
  id: text("id").primaryKey(),
  courseId: text("course_id").notNull(),
  attemptId: text("attempt_id").notNull(),
  conceptId: text("concept_id").notNull(),
  skill: text("skill").notNull(),
  correctness: real("correctness").notNull(),
  weight: real("weight").notNull(),
  independent: integer("independent").notNull(),
  createdAt: text("created_at").notNull(),
});
