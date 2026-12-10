export const skills = [
  "recall",
  "conceptual",
  "application",
  "derivation",
  "transfer",
] as const;
export type Skill = (typeof skills)[number];
export const skillLabels: Record<Skill, string> = {
  recall: "Recall",
  conceptual: "Conceptual understanding",
  application: "Application",
  derivation: "Mathematical derivation",
  transfer: "Transfer",
};
export type Evidence = {
  skill: Skill;
  correctness: number;
  weight: number;
  independent: number;
  difficulty: string;
  family: string;
  created_at: string;
  attempt_id: string;
};
export type SkillMastery = {
  skill: Skill;
  estimate: number | null;
  strength: number;
  independentAttempts: number;
  lastSuccess: string | null;
};
export type Mastery = {
  state: string;
  skills: SkillMastery[];
  estimate: number | null;
  attempts: number;
  reason: string;
  retention: string;
};
export type Course = {
  id: string;
  title: string;
  code: string;
  semester: string;
  color: string;
  archived: number;
  exam_date: string | null;
  position: number;
  concept_count: number;
  lecture_count: number;
  source_count: number;
  assessed: number;
  mastered: number;
  attempt_count: number;
  practised_lecture_count: number;
};
export type Lecture = {
  id: string;
  course_id: string;
  title: string;
  position: number;
  slide_count?: number;
  attempt_count?: number;
};
export type Concept = {
  id: string;
  course_id: string;
  lecture_id: string;
  title: string;
  description: string;
  skills: string;
  lesson: string | null;
  introduced: number;
  mastery: Mastery;
};
export type Source = {
  id: string;
  name: string;
  kind: string;
  status: string;
  error: string | null;
  lecture_id: string | null;
  pages: number;
};
export type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  status: string;
  created_at: string;
};
export type Conversation = {
  id: string;
  title: string;
  concept_id: string | null;
  lecture_id: string | null;
  updated_at: string;
  kind?: string;
};
export type Snapshot = {
  savedReferences?: { id: string; title: string; lecture_id: string }[];
  courses: Course[];
  lectures: Lecture[];
  concepts: Concept[];
  conceptAliases?: { id: string; target_id: string }[];
  sources: Source[];
  edges: any[];
  conversations: Conversation[];
  sessions: any[];
  misconceptions: any[];
  reviews: any[];
  attempts: any[];
  history: any[];
  preferences: Record<string, any>;
  provider: { name: string; ready: boolean; detail: string };
};
