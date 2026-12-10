"use client";
import { useEffect, useRef, useState } from "react";
import {
  UploadSimpleIcon,
  CheckIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import {
  api,
  extractInventory,
  Button,
  Empty,
  Field,
  InlineInfoBlock,
  Loading,
  Modal,
  Markdown,
  useSG,
} from "./shared";
import { skills, skillLabels } from "@/lib/types";
import { defaultConfig } from "@/lib/mastery/estimator";
import { proposedLecture } from "@/lib/import-structure";
const edgeTypes = [
  "Prerequisite of",
  "Special case of",
  "Generalization of",
  "Used by",
  "Addresses a limitation of",
  "Alternative to",
  "Similar to",
  "Contrasts with",
  "Mathematically related to",
];
function fileKey(file: File) {
  return file.webkitRelativePath || file.name;
}
export default function AppModal({
  kind,
  entity,
  onClose,
}: {
  kind: string;
  entity: any;
  onClose: () => void;
}) {
  const { data, location, task, busy, refresh, go, setNotice } = useSG();
  const course = data.courses.find((c) => c.id === location.course);
  const [values, setValues] = useState<any>(
    kind === "course"
      ? entity || {
          title: "",
          code: "",
          semester: "",
          color: "blue",
          exam_date: "",
        }
      : kind === "edge"
        ? {
            fromId: entity?.from_id || data.concepts[0]?.id || "",
            toId: entity?.to_id || data.concepts[1]?.id || "",
            type: entity?.type || edgeTypes[0],
            explanation: entity?.explanation || "",
            supplementary: !!entity?.supplementary,
          }
        : kind === "mastery"
          ? {
              ...defaultConfig,
              ...data.preferences[`masteryConfig:${location.course}`],
            }
          : (kind === "concept" || kind === "lecture") && entity?.id
            ? {
                title: entity.title,
                description: entity.description || "",
                lectureId: entity.lecture_id,
                position: entity.position,
                skills: entity.skills ? JSON.parse(entity.skills) : [...skills],
              }
            : {
                title: "",
                lectureId:
                  entity?.lectureId ||
                  location.lecture ||
                  data.lectures[0]?.id ||
                  "",
                description: "",
                skills: [...skills],
                reason: "",
              },
  );
  const [files, setFiles] = useState<File[]>([]),
    [associations, setAssociations] = useState<
      Record<string, { title: string; lectureId?: string; position: number }>
    >({}),
    [uploadProgress, setUploadProgress] = useState(""),
    [query, setQuery] = useState(""),
    [results, setResults] = useState<any>(null),
    [inventory, setInventory] = useState<any>(null),
    [inventoryJson, setInventoryJson] = useState(""),
    [checked, setChecked] = useState<number[]>([]);
  const extractionAbort = useRef<AbortController | null>(null);
  const [extractionProgress, setExtractionProgress] = useState<{
    message: string;
    elapsedSeconds: number;
    completed: number;
    total: number;
  } | null>(null);
  const [extracting, setExtracting] = useState(false);
  useEffect(() => () => extractionAbort.current?.abort(), []);
  const set = (key: string, value: any) =>
    setValues((s: any) => ({ ...s, [key]: value }));
  useEffect(() => {
    if (kind !== "search" || !query.trim()) return;
    const timeout = setTimeout(() => {
      if (location.course)
        api("search", { courseId: location.course, query }).then(setResults);
    }, 250);
    return () => clearTimeout(timeout);
  }, [query]);
  const titles: Record<string, string> = {
    course: entity ? "Course settings" : "New course",
    import: "Import course materials",
    concept: entity?.id ? "Concept settings" : "Add a concept",
    lecture: entity?.id ? "Lecture settings" : "New lecture folder",
    extract: "Extract a concept inventory",
    edge: entity ? "Correct relationship" : "Add relationship",
    search: "Find your way",
    challenge: "Challenge assessment grading",
    mastery: "Mastery evidence settings",
    settings: "Workspace settings",
  };
  async function submit() {
    if (kind === "course") {
      if (entity)
        await api("updateCourse", {
          courseId: entity.id,
          changes: {
            title: values.title,
            code: values.code,
            semester: values.semester,
            color: values.color,
            exam_date: values.exam_date || null,
          },
        });
      else {
        const created = await api("createCourse", {
          ...values,
          examDate: values.exam_date || undefined,
        });
        go({
          view: "course",
          course: created.id,
          concept: undefined,
          lecture: undefined,
        });
      }
    }
    if (kind === "lecture")
      await api(entity?.id ? "updateLecture" : "createLecture", {
        id: entity?.id,
        courseId: location.course,
        title: values.title,
        position: Number(values.position) || data.lectures.length + 1,
      });
    if (kind === "concept") {
      const created = await api(
        entity?.id ? "updateConcept" : "createConcept",
        {
          id: entity?.id,
          courseId: location.course,
          ...values,
        },
      );
      go({ view: "concept", concept: created.id, lecture: values.lectureId });
    }
    if (kind === "edge") {
      await api("saveEdge", {
        courseId: location.course,
        edgeId: entity?.id,
        ...values,
      });
    }
    if (kind === "mastery")
      await api("preference", {
        key: `masteryConfig:${location.course}`,
        value: values,
      });
    if (kind === "challenge") {
      const grade = await api("reevaluate", {
        courseId: location.course,
        attemptId: entity.id,
        reason: values.reason,
      });
      setNotice(
        `Reevaluation: ${grade.score.toFixed(1)} / ${grade.total} points. Review saved alongside the original attempt.`,
      );
    }
    await refresh();
    onClose();
  }
  function chooseFiles(list: FileList | null) {
    if (!list) return;
    const accepted = Array.from(list).filter((f) =>
      /\.(pdf|md|txt|srt|vtt)$/i.test(f.name),
    );
    setFiles(accepted);
    setAssociations(
      Object.fromEntries(
        accepted.map((f) => [fileKey(f), proposedLecture(fileKey(f))]),
      ),
    );
  }
  async function upload() {
    let successes = 0;
    const failures: string[] = [];
    for (let index = 0; index < files.length; index++) {
      const f = files[index];
      setUploadProgress(`Importing ${index + 1} of ${files.length}: ${f.name}`);
      const form = new FormData();
      form.set("courseId", location.course!);
      form.append("files", f);
      form.set("fileKeys", JSON.stringify([fileKey(f)]));
      form.set("associations", JSON.stringify(associations));
      const response = await fetch("/api/action", {
        method: "POST",
        body: form,
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      for (const r of result.results) {
        if (r.error) failures.push(`${r.name}: ${r.error}`);
        else successes++;
      }
    }
    await refresh();
    setNotice(
      `${successes} files imported.${failures.length ? " Some files could not be processed: " + failures.join("; ") : ""}`,
    );
    onClose();
    go({ view: "sources", concept: undefined });
  }
  return (
    <Modal
      title={titles[kind] || "StudyGraph"}
      onClose={onClose}
      wide={["import", "extract", "search", "mastery"].includes(kind)}
    >
      {kind === "search" ? (
        <>
          <Field label="Search lectures, sources, conversations, and courses">
            <input
              autoFocus
              value={query}
              placeholder="What are you looking for?"
              onChange={(e) => setQuery(e.target.value)}
            />
          </Field>
          {data.courses
            .filter(
              (c) =>
                query &&
                `${c.title} ${c.code}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
            )
            .map((c) => (
              <button
                className="search-result"
                key={c.id}
                onClick={() => {
                  go({
                    view: "course",
                    course: c.id,
                    lecture: undefined,
                    concept: undefined,
                  });
                  onClose();
                }}
              >
                {c.title}
                <small>Course</small>
              </button>
            ))}
          {results && (
            <>
              {(results.lectures || []).map((lecture: any) => (
                <button
                  className="search-result"
                  key={`lecture:${lecture.id}`}
                  onClick={() => {
                    go({
                      view: "lecture",
                      lecture: lecture.id,
                      concept: undefined,
                      session: undefined,
                      thread: undefined,
                    });
                    onClose();
                  }}
                >
                  {lecture.title}
                  <small>Official lecture notes</small>
                </button>
              ))}
              {results.concepts.map((c: any) => (
                <button
                  className="search-result"
                  key={c.id}
                  onClick={() => {
                    go({
                      view: "lecture",
                      concept: undefined,
                      lecture: c.lecture_id,
                    });
                    onClose();
                  }}
                >
                  {c.title}
                  <small>Related lecture</small>
                </button>
              ))}
              {results.sources.map((p: any) => (
                <button
                  className="search-result"
                  key={p.id}
                  onClick={() => {
                    go({
                      view: "sources",
                      source: p.source_id,
                      page: String(p.page),
                      concept: undefined,
                    });
                    onClose();
                  }}
                >
                  {p.name}, page {p.page}
                  <small>{p.text.slice(0, 200)}</small>
                </button>
              ))}
              {results.messages.map((m: any, i: number) => (
                <button
                  className="search-result"
                  key={i}
                  onClick={() => {
                    go({ thread: m.conversation_id });
                    onClose();
                  }}
                >
                  {m.title}
                  <small>{m.content.slice(0, 200)}</small>
                </button>
              ))}
            </>
          )}
          {!location.course && (
            <p className="muted">
              Select a course to search its source materials and conversations.
            </p>
          )}
        </>
      ) : kind === "import" ? (
        <>
          <p>
            Choose files or a folder. Review the proposed lecture associations
            before importing. Existing originals and study records are
            preserved.
          </p>
          <div className="import-pickers">
            <Field label="Individual files">
              <input
                type="file"
                accept=".pdf,.md,.txt,.srt,.vtt"
                multiple
                onChange={(e) => chooseFiles(e.target.files)}
              />
            </Field>
            <Field label="Course folder">
              <input
                type="file"
                multiple
                {...({ webkitdirectory: "" } as any)}
                onChange={(e) => chooseFiles(e.target.files)}
              />
            </Field>
          </div>
          {files.length > 0 && (
            <>
              <h3>{files.length} files ready to import</h3>
              <div className="import-associations">
                {files.map((f, i) => (
                  <div key={`${f.name}-${i}`} className="association-row">
                    <strong>{f.webkitRelativePath || f.name}</strong>
                    <label>
                      Lecture folder
                      <input
                        aria-label={`Lecture for ${f.name}`}
                        value={associations[fileKey(f)]?.title || ""}
                        onChange={(e) =>
                          setAssociations({
                            ...associations,
                            [fileKey(f)]: {
                              ...associations[fileKey(f)],
                              title: e.target.value,
                            },
                          })
                        }
                        list="lecture-titles"
                      />
                    </label>
                  </div>
                ))}
              </div>
              <datalist id="lecture-titles">
                {data.lectures.map((l) => (
                  <option key={l.id}>{l.title}</option>
                ))}
              </datalist>
              <InlineInfoBlock>
                Dated transcripts are left unassigned unless their lecture is
                clear. You can change associations here or in the source
                library.
              </InlineInfoBlock>
              <Button
                primary
                disabled={!!busy}
                onClick={() => task(upload, "Importing original materials")}
              >
                <UploadSimpleIcon />
                Import {files.length} files
              </Button>
              {uploadProgress && <Loading>{uploadProgress}</Loading>}
            </>
          )}
        </>
      ) : kind === "extract" ? (
        <>
          <Field label="Lecture">
            <select
              disabled={extracting}
              value={values.lectureId}
              onChange={(e) => set("lectureId", e.target.value)}
            >
              {data.lectures.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.title}
                </option>
              ))}
            </select>
          </Field>
          {!inventory ? (
            <>
              <p>
                Organize the lecture sources into 6–8 main concepts, keeping
                smaller topics and derivation steps inside those pages. Review
                the learning objectives and relationships before saving.
              </p>
              <Button
                primary
                disabled={!values.lectureId || !!busy}
                onClick={() =>
                  task(async () => {
                    const controller = new AbortController();
                    extractionAbort.current = controller;
                    setExtracting(true);
                    setExtractionProgress(null);
                    try {
                      const result = await extractInventory(
                        {
                          courseId: location.course!,
                          lectureId: values.lectureId,
                          force: !!values.forceExtraction,
                        },
                        setExtractionProgress,
                        controller.signal,
                      );
                      setInventory(result);
                      setInventoryJson(JSON.stringify(result, null, 2));
                      setChecked(result.concepts.map((_: any, i: number) => i));
                    } catch (error) {
                      if (!controller.signal.aborted) {
                        setExtractionProgress(null);
                        throw error;
                      }
                      setExtractionProgress({
                        message:
                          "Extraction stopped. Completed source batches are saved for your next attempt.",
                        elapsedSeconds: 0,
                        completed: 0,
                        total: 0,
                      });
                    } finally {
                      extractionAbort.current = null;
                      setExtracting(false);
                    }
                  }, "Extracting lecture concepts")
                }
              >
                Extract concepts from sources
              </Button>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={!!values.forceExtraction}
                  disabled={extracting}
                  onChange={(e) => set("forceExtraction", e.target.checked)}
                />
                Generate again instead of using a saved extraction
              </label>
              {extractionProgress && (
                <div role="status" aria-live="polite">
                  <p>{extractionProgress.message}</p>
                  {extracting && (
                    <p>
                      {extractionProgress.elapsedSeconds} seconds elapsed.{" "}
                      {extractionProgress.completed} of{" "}
                      {extractionProgress.total} source batches complete.
                    </p>
                  )}
                </div>
              )}
              {extracting && (
                <Button onClick={() => extractionAbort.current?.abort()}>
                  Cancel extraction
                </Button>
              )}
            </>
          ) : (
            <>
              <h3>Review proposed concepts</h3>
              <p className="muted">
                Aim for 6–8 main concepts per lecture. Smaller definitions,
                derivation steps, and examples belong inside those pages.
              </p>
              {inventory.concepts.map((c: any, i: number) => (
                <label className="inventory-item" key={i}>
                  <input
                    type="checkbox"
                    checked={checked.includes(i)}
                    onChange={() =>
                      setChecked(
                        checked.includes(i)
                          ? checked.filter((x) => x !== i)
                          : [...checked, i],
                      )
                    }
                  />
                  <span>
                    <strong>{c.title}</strong>
                    <p>
                      <Markdown inline>{c.description}</Markdown>
                    </p>
                    <small>{c.pageIds.length} cited pages</small>
                  </span>
                </label>
              ))}
              <details>
                <summary>Edit inventory and relationships as JSON</summary>
                <textarea
                  className="code-editor"
                  rows={16}
                  value={inventoryJson}
                  onChange={(e) => setInventoryJson(e.target.value)}
                />
                <Button
                  onClick={() => {
                    try {
                      const revised = JSON.parse(inventoryJson);
                      setInventory(revised);
                      setChecked(
                        revised.concepts.map((_: any, i: number) => i),
                      );
                    } catch {
                      setNotice("The JSON could not be parsed.");
                    }
                  }}
                >
                  Apply edits
                </Button>
              </details>
              <Button
                primary
                disabled={!checked.length || !!busy}
                onClick={() =>
                  task(async () => {
                    await api("acceptInventory", {
                      courseId: location.course,
                      lectureId: values.lectureId,
                      inventory: {
                        ...inventory,
                        concepts: inventory.concepts.filter(
                          (_: any, i: number) => checked.includes(i),
                        ),
                      },
                    });
                    await refresh();
                    onClose();
                  }, "Saving validated inventory")
                }
              >
                Save {checked.length} concepts
              </Button>
            </>
          )}
        </>
      ) : kind === "settings" ? (
        <>
          <InlineInfoBlock>
            Local-first storage: SQLite in data/studygraph.db, original
            documents and lesson revisions in workspace/. Provider credentials
            remain server-side.
          </InlineInfoBlock>
          <p>
            <strong>Tutor provider:</strong> {data.provider.name}
          </p>
          <p>{data.provider.detail}</p>
          <p>
            Configure provider and environment settings in .env.local. The Codex
            provider uses your existing CLI login and plan limits. API keys are
            billed separately.
          </p>
          <p>
            Export course content from the course overview. Back up data/ and
            workspace/ together.
          </p>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            task(submit, "Saving changes");
          }}
        >
          {kind === "course" && (
            <>
              <Field label="Course title">
                <input
                  required
                  autoFocus
                  value={values.title}
                  onChange={(e) => set("title", e.target.value)}
                  placeholder="Deep learning"
                />
              </Field>
              <div className="form-grid">
                <Field label="Course number">
                  <input
                    value={values.code}
                    onChange={(e) => set("code", e.target.value)}
                    placeholder="6.7960"
                  />
                </Field>
                <Field label="Semester">
                  <input
                    value={values.semester}
                    onChange={(e) => set("semester", e.target.value)}
                    placeholder="Fall 2026"
                  />
                </Field>
              </div>
              <Field label="Course color">
                <select
                  value={values.color}
                  onChange={(e) => set("color", e.target.value)}
                >
                  {["blue", "sage", "lavender", "rose", "sand", "cyan"].map(
                    (color) => (
                      <option key={color} value={color}>
                        {color.charAt(0).toUpperCase() + color.slice(1)}
                      </option>
                    ),
                  )}
                </select>
              </Field>
              <Field label="Exam date (leave blank if unconfirmed)">
                <input
                  type="date"
                  value={values.exam_date || ""}
                  onChange={(e) => set("exam_date", e.target.value)}
                />
              </Field>
            </>
          )}
          {kind === "lecture" && (
            <>
              <Field label="Lecture title">
                <input
                  required
                  value={values.title}
                  placeholder="Lecture 8: Going deep"
                  onChange={(e) => set("title", e.target.value)}
                />
              </Field>
              <Field label="Order">
                <input
                  type="number"
                  value={values.position || data.lectures.length + 1}
                  onChange={(e) => set("position", Number(e.target.value))}
                />
              </Field>
            </>
          )}
          {kind === "concept" && (
            <>
              <Field label="Concept title">
                <input
                  required
                  value={values.title}
                  onChange={(e) => set("title", e.target.value)}
                />
              </Field>
              <Field label="Lecture">
                <select
                  required
                  value={values.lectureId}
                  onChange={(e) => set("lectureId", e.target.value)}
                >
                  <option value="" disabled>
                    Select a lecture
                  </option>
                  {data.lectures.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Description">
                <textarea
                  rows={3}
                  value={values.description}
                  onChange={(e) => set("description", e.target.value)}
                />
              </Field>
              <fieldset className="concept-checks">
                <legend>Applicable assessment skills</legend>
                {skills.map((s) => (
                  <label key={s}>
                    <input
                      type="checkbox"
                      checked={values.skills.includes(s)}
                      onChange={() =>
                        set(
                          "skills",
                          values.skills.includes(s)
                            ? values.skills.filter((x: string) => x !== s)
                            : [...values.skills, s],
                        )
                      }
                    />
                    {skillLabels[s]}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          {kind === "edge" && (
            <>
              <Field label="From concept">
                <select
                  value={values.fromId}
                  onChange={(e) => set("fromId", e.target.value)}
                >
                  {data.concepts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Relationship">
                <select
                  value={values.type}
                  onChange={(e) => set("type", e.target.value)}
                >
                  {edgeTypes.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </Field>
              <Field label="To concept">
                <select
                  value={values.toId}
                  onChange={(e) => set("toId", e.target.value)}
                >
                  {data.concepts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Explanation and source grounding">
                <textarea
                  required
                  rows={4}
                  value={values.explanation}
                  onChange={(e) => set("explanation", e.target.value)}
                />
              </Field>
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={values.supplementary}
                  onChange={(e) => set("supplementary", e.target.checked)}
                />
                Supplementary connection beyond the course materials
              </label>
            </>
          )}
          {kind === "challenge" && (
            <>
              <p>
                Your original attempt is preserved. Reevaluation is saved as a
                separate grading review.
              </p>
              <Field label="Explain what the grading missed">
                <textarea
                  required
                  minLength={5}
                  rows={5}
                  value={values.reason}
                  onChange={(e) => set("reason", e.target.value)}
                />
              </Field>
            </>
          )}
          {kind === "mastery" && (
            <>
              <p>
                These are configurable initial heuristics, not calibrated
                educational measurements. Scores are computed deterministically
                by the backend.
              </p>
              <div className="form-grid">
                {Object.entries({
                  alpha: "Prior success strength",
                  beta: "Prior failure strength",
                  proficient: "Proficient threshold",
                  mastered: "Mastered threshold",
                  minIndependent: "Minimum independent demonstrations",
                  minFamilies: "Minimum distinct question families",
                  recencyHalfLifeDays: "Recency half-life (days)",
                }).map(([key, label]) => (
                  <Field key={key} label={label}>
                    <input
                      type="number"
                      required
                      step={["alpha", "beta"].includes(key) ? 0.1 : 1}
                      min={
                        key === "minIndependent"
                          ? 3
                          : key === "minFamilies"
                            ? 2
                            : 0.1
                      }
                      max={
                        ["proficient", "mastered"].includes(key)
                          ? 100
                          : undefined
                      }
                      value={values[key]}
                      onChange={(e) => set(key, Number(e.target.value))}
                    />
                  </Field>
                ))}
              </div>
            </>
          )}
          <div className="actions">
            <Button
              type="submit"
              primary
              disabled={
                !!busy || (kind === "concept" && !values.skills?.length)
              }
            >
              Save{" "}
              {kind === "course"
                ? "course"
                : kind === "concept"
                  ? "concept"
                  : kind === "lecture"
                    ? "lecture"
                    : kind === "challenge"
                      ? "and reevaluate"
                      : "changes"}
            </Button>
            <Button type="button" onClick={onClose}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
