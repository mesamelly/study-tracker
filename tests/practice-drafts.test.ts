import test from "node:test";
import assert from "node:assert/strict";
import {
  readPracticeDraft,
  storePracticeDraft,
  acknowledgePracticeDraft,
  practiceDraftKey,
} from "../lib/practice-drafts";
const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
  memory = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) || null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  },
});
test("drafts retain unfinished answers and confidence across a reload and remain scoped to their course and session", () => {
  const draft = {
    responses: { q: "My unfinished reasoning" },
    confidence: { q: 2 },
    revision: 42,
  };
  storePracticeDraft("course-a", "session-a", draft);
  assert.deepEqual(readPracticeDraft("course-a", "session-a"), draft);
  assert.equal(readPracticeDraft("course-b", "session-a"), null);
  assert.equal(readPracticeDraft("course-a", "session-b"), null);
});
test("an older acknowledgement cannot discard a newer unsynchronized draft", () => {
  storePracticeDraft("course-a", "session-a", {
    responses: { q: "A newer thought" },
    confidence: {},
    revision: 100,
  });
  acknowledgePracticeDraft("course-a", "session-a", 42);
  assert.equal(readPracticeDraft("course-a", "session-a")?.revision, 100);
  acknowledgePracticeDraft("course-a", "session-a", 100);
  assert.equal(readPracticeDraft("course-a", "session-a"), null);
});
test("an invalid local cache cannot replace the canonical session", () => {
  memory.set(practiceDraftKey("course", "session"), "broken json");
  assert.equal(readPracticeDraft("course", "session"), null);
});
test.after(() => {
  if (previous) Object.defineProperty(globalThis, "localStorage", previous);
  else delete (globalThis as any).localStorage;
});
