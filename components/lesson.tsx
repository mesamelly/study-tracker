"use client";
import { useEffect, useRef, useState } from "react";
import {
  BookmarkSimpleIcon,
  LightningIcon,
  NotePencilIcon,
  ArrowCounterClockwiseIcon,
  ChatCircleIcon,
  FileTextIcon,
  CheckSquareIcon,
  GearIcon,
} from "@phosphor-icons/react";
import {
  api,
  Button,
  Empty,
  Field,
  InlineInfoBlock,
  Markdown,
  Modal,
  SectionHeaderBlock,
  StatusLabel,
  TitleBlock,
  useSG,
  dateLabel,
  writeLesson,
  Loading,
} from "./shared";
import { GradientPlayground } from "./playground";
import { skillLabels, type Skill } from "@/lib/types";
import { separateLessonExercises } from "@/lib/lesson-content";
import SlideNotes from "./slide-notes";
import { LecturePracticeButton } from "./lecture-workflow";
export default function Lesson() {
  const { data, location, task, busy, refresh, go, ask, openModal, setNotice } =
    useSG();
  const c = data.concepts.find((x) => x.id === location.concept)!;
  const course = data.courses.find((x) => x.id === location.course)!;
  const lecture = data.lectures.find((l) => l.id === c?.lecture_id);
  const hasSlides = data.sources.some(
    (source) =>
      source.kind === "slides" &&
      source.lecture_id === c?.lecture_id &&
      source.status === "ready",
  );
  const isReference = location.view === "reference";
  const [tab, setTab] = useState("Learn"),
    [selected, setSelected] = useState(""),
    [notes, setNotes] = useState<any[]>([]),
    [note, setNote] = useState(""),
    [edit, setEdit] = useState(false),
    [markdown, setMarkdown] = useState(""),
    [revisions, setRevisions] = useState<any[] | null>(null);
  const writer = useRef<AbortController | null>(null);
  const [writing, setWriting] = useState(false);
  const [lessonDraft, setLessonDraft] = useState<string | null>(null);
  const [draftSaved, setDraftSaved] = useState(false);
  const [writingStatus, setWritingStatus] = useState("");
  const [writingError, setWritingError] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  useEffect(() => {
    setLessonDraft(null);
    setDraftSaved(false);
    setWriting(false);
    setWritingError("");
    setWritingStatus("");
    setElapsedSeconds(0);
    return () => {
      writer.current?.abort();
      writer.current = null;
    };
  }, [c?.id]);
  useEffect(() => {
    setTab(hasSlides && !isReference ? "Slides and notes" : "Learn");
    setSelected("");
    setEdit(false);
    setNote("");
    if (c)
      api("notes", { courseId: course.id, conceptId: c.id }).then(setNotes);
  }, [c?.id, hasSlides, isReference]);
  if (!c)
    return (
      <Empty title="Concept not found">
        Choose a concept from your course explorer.
      </Empty>
    );
  const linked = data.edges.filter(
    (e) => e.from_id === c.id || e.to_id === c.id,
  );
  const bookmarks = data.preferences.bookmarks || [];
  const lessonParts = separateLessonExercises(c.lesson || "");
  const activeDiagnostic = data.sessions.find((session) => {
    if (session.status !== "active" || session.practice_kind !== "diagnostic")
      return false;
    const scope = JSON.parse(session.practice_plan || "{}").scope || [];
    return scope.length === 1 && scope[0] === c.id;
  });
  const startDiagnostic = () =>
    task(async () => {
      if (activeDiagnostic) {
        go({ view: "practice", concept: c.id, session: activeDiagnostic.id });
        return;
      }
      const result = await api("generateAssessment", {
        courseId: course.id,
        conceptIds: [c.id],
        kind: "diagnostic",
        mode: "learning",
        count: 3,
        difficulty: "auto",
      });
      await refresh();
      go({ view: "practice", concept: c.id, session: result.id });
    }, "Preparing three short diagnostic questions");
  const saveNote = () =>
    task(async () => {
      await api("saveNote", {
        courseId: course.id,
        conceptId: c.id,
        content: note,
      });
      setNotes(await api("notes", { courseId: course.id, conceptId: c.id }));
      setNote("");
    }, "Saving annotation");
  const startWriting = () =>
    task(
      async () => {
        const controller = new AbortController();
        writer.current = controller;
        setWriting(true);
        setLessonDraft("");
        setDraftSaved(false);
        setWritingError("");
        setWritingStatus("Starting the lesson…");
        setElapsedSeconds(0);
        let saved = false;
        try {
          await writeLesson(
            { courseId: course.id, conceptId: c.id },
            (event) => {
              if (writer.current !== controller) return;
              setElapsedSeconds(event.elapsedSeconds);
              if (event.type === "status") setWritingStatus(event.text);
              if (event.type === "draft" || event.type === "done")
                setLessonDraft(event.markdown);
              if (event.type === "draft")
                setWritingStatus("Writing the lesson…");
              if (event.type === "done") {
                saved = true;
                setDraftSaved(true);
              }
            },
            controller.signal,
          );
          await refresh();
          if (writer.current === controller) {
            setLessonDraft(null);
            setWritingStatus("");
          }
        } catch (error) {
          if (writer.current !== controller) return;
          setWritingError(
            saved
              ? "The lesson was saved, but this view could not refresh. Reload the page to load it."
              : controller.signal.aborted
                ? "Generation stopped. This partial draft has not been saved as a lesson."
                : error instanceof Error
                  ? error.message
                  : String(error),
          );
          setWritingStatus("");
        } finally {
          if (writer.current === controller) {
            writer.current = null;
            setWriting(false);
          }
        }
      },
      c.lesson ? "Writing a new lesson revision" : "Writing your lesson",
    );
  const tabs = [
    ...(hasSlides && !isReference ? ["Slides and notes"] : []),
    "Learn",
    "Practice",
    "Evidence",
    "Notes",
    "Sources",
    "Playground",
  ];
  return (
    <>
      <div className="breadcrumbs">
        <button
          onClick={() =>
            go({ view: "course", concept: undefined, lecture: undefined })
          }
        >
          {course.code || course.title}
        </button>
        <span>/</span>
        <button
          onClick={() =>
            go({ view: "lecture", lecture: c.lecture_id, concept: undefined })
          }
        >
          {lecture?.title}
        </button>
      </div>
      <TitleBlock
        title={c.title}
        description={
          <div className="metadata">
            <StatusLabel state={c.mastery.state} />
            <span>{c.mastery.attempts} independent attempts</span>
            <span>{c.mastery.retention}</span>
          </div>
        }
        actions={
          <>
            <IconButtonLocal
              label="Concept settings"
              onClick={() => openModal("concept", c)}
            >
              <GearIcon />
            </IconButtonLocal>
            <IconButtonLocal
              label={
                bookmarks.includes(c.id)
                  ? "Remove bookmark"
                  : "Bookmark concept"
              }
              onClick={() =>
                task(async () => {
                  await api("preference", {
                    key: "bookmarks",
                    value: bookmarks.includes(c.id)
                      ? bookmarks.filter((id: string) => id !== c.id)
                      : [...bookmarks, c.id],
                  });
                  await refresh();
                })
              }
            >
              <BookmarkSimpleIcon
                weight={bookmarks.includes(c.id) ? "fill" : "regular"}
              />
            </IconButtonLocal>
          </>
        }
      />
      {isReference && (
        <InlineInfoBlock>
          <strong>Saved explanation from an earlier session</strong>
          <p>
            The official notes for this lecture are the main reading copy. Your
            earlier explanation, annotations, conversations, and evidence are
            preserved here.
          </p>
          <div className="actions wrap">
            <Button
              onClick={() =>
                go({
                  view: "lecture",
                  lecture: c.lecture_id,
                  concept: undefined,
                  thread: undefined,
                })
              }
            >
              Open official notes
            </Button>
            <LecturePracticeButton lectureId={c.lecture_id} />
          </div>
        </InlineInfoBlock>
      )}
      <div className="tabs" role="tablist" aria-label="Concept sections">
        {tabs.map((t, i) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            tabIndex={tab === t ? 0 : -1}
            onKeyDown={(e) => {
              if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                e.preventDefault();
                const next =
                  tabs[
                    (i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) %
                      tabs.length
                  ];
                setTab(next);
                (
                  e.currentTarget.parentElement?.children[
                    tabs.indexOf(next)
                  ] as HTMLElement
                )?.focus();
              }
            }}
            onClick={() => setTab(t)}
          >
            {t === "Learn" && hasSlides ? "Saved explanation" : t}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        className="lesson-content"
        onMouseUp={() => {
          const selection = window.getSelection()?.toString().trim();
          if (selection && selection.length > 3)
            setSelected(selection.slice(0, 10000));
        }}
      >
        {selected && (
          <div className="selection-toolbar">
            <span>Selected passage</span>
            <Button
              onClick={() => {
                ask(`Explain this passage:\n\n> ${selected}`);
                setSelected("");
              }}
            >
              <ChatCircleIcon />
              Ask tutor
            </Button>
            <Button
              onClick={() => {
                setNote(selected);
                setTab("Notes");
                setSelected("");
              }}
            >
              Annotate
            </Button>
            <Button onClick={() => setSelected("")}>Dismiss</Button>
          </div>
        )}
        {tab === "Slides and notes" && (
          <>
            <SlideNotes lectureId={c.lecture_id} conceptId={c.id} />
            <SectionHeaderBlock>Find your starting point</SectionHeaderBlock>
            <p>
              Check your understanding with three short diagnostic questions.
            </p>
            <Button primary disabled={!!busy} onClick={startDiagnostic}>
              {activeDiagnostic
                ? "Resume short diagnostic"
                : "Start short diagnostic"}
            </Button>
          </>
        )}
        {tab === "Learn" && (
          <>
            {lessonDraft !== null ? (
              <div className="lesson-draft" aria-busy={writing}>
                <div className="lesson-writing-banner">
                  <InlineInfoBlock>
                    <div className="actions wrap">
                      <strong>
                        {writing
                          ? "Writing your lesson"
                          : draftSaved
                            ? "Saved lesson"
                            : "Unsaved draft"}
                      </strong>
                      {writing ? (
                        <Button onClick={() => writer.current?.abort()}>
                          Stop generation
                        </Button>
                      ) : (
                        <Button
                          onClick={() => {
                            setLessonDraft(null);
                            setWritingError("");
                          }}
                        >
                          Close draft
                        </Button>
                      )}
                      {!!lessonDraft && (
                        <Button
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(lessonDraft);
                              setNotice("Draft copied.");
                            } catch {
                              setNotice(
                                "The draft could not be copied. Select and copy its text instead.",
                              );
                            }
                          }}
                        >
                          Copy text
                        </Button>
                      )}
                    </div>
                    {writing && (
                      <p role="status">
                        {writingStatus} {elapsedSeconds} seconds elapsed.
                      </p>
                    )}
                    <p>
                      {draftSaved
                        ? "This revision has been saved."
                        : "Source links and figures appear when saved. Leaving this concept stops generation."}
                    </p>
                    {writingError && (
                      <p className="error" role="alert">
                        {writingError}
                      </p>
                    )}
                  </InlineInfoBlock>
                </div>
                {lessonDraft ? (
                  <Markdown draft={!draftSaved}>{lessonDraft}</Markdown>
                ) : writing ? (
                  <Loading>Waiting for the first words…</Loading>
                ) : null}
                {!!c.lesson && (
                  <details className="saved-lesson-during-writing">
                    <summary>Previously saved lesson</summary>
                    <Markdown>{c.lesson}</Markdown>
                  </details>
                )}
              </div>
            ) : !c.lesson ? (
              <Empty title="Build your concept lesson">
                <span>
                  <Markdown inline>
                    {c.description ||
                      "Generate a source-grounded explanation, derivations, and worked examples."}
                  </Markdown>
                </span>
                <br />
                Your original materials stay available in Sources.
              </Empty>
            ) : (
              <>
                <Markdown>{lessonParts.body}</Markdown>
                {lessonParts.exercises && (
                  <details>
                    <summary>
                      Written exercises from this lesson revision
                    </summary>
                    <Markdown>{lessonParts.exercises}</Markdown>
                  </details>
                )}
              </>
            )}
            <div className="actions wrap">
              <Button
                primary
                disabled={!!busy || writing}
                onClick={startWriting}
              >
                <LightningIcon />
                {c.lesson ? "Generate a new revision" : "Generate lesson"}
              </Button>
              <Button
                disabled={writing}
                onClick={() => {
                  setMarkdown(c.lesson || `# ${c.title}\n\n`);
                  setEdit(true);
                }}
              >
                <NotePencilIcon />
                Edit lesson
              </Button>
              <Button
                disabled={writing}
                onClick={() =>
                  task(async () => {
                    setRevisions(
                      await api("revisions", {
                        courseId: course.id,
                        conceptId: c.id,
                      }),
                    );
                  })
                }
              >
                <ArrowCounterClockwiseIcon />
                Revision history
              </Button>
              {!c.introduced && (
                <Button
                  onClick={() =>
                    task(async () => {
                      await api("introduced", {
                        courseId: course.id,
                        conceptId: c.id,
                      });
                      await refresh();
                    })
                  }
                >
                  <CheckSquareIcon />
                  Mark as studied
                </Button>
              )}
            </div>
            {linked.length > 0 && (
              <>
                <SectionHeaderBlock>Connected concepts</SectionHeaderBlock>
                <div className="related-list">
                  {linked.map((edge) => {
                    const related = data.concepts.find(
                      (n) =>
                        n.id ===
                        (edge.from_id === c.id ? edge.to_id : edge.from_id),
                    );
                    return (
                      <button
                        key={edge.id}
                        onClick={() =>
                          go({
                            view: "concept",
                            concept: related?.id,
                            lecture: related?.lecture_id,
                          })
                        }
                      >
                        <span>{related?.title}</span>
                        <small>{edge.type}</small>
                        <p>
                          <Markdown inline>{edge.explanation}</Markdown>
                        </p>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            <SectionHeaderBlock>Find your starting point</SectionHeaderBlock>
            <p>
              Start with three short checks, one at a time. Choose an option,
              enter one value, or write a sentence. Your answers guide the next
              set.
            </p>
            <Button primary disabled={!!busy} onClick={startDiagnostic}>
              {activeDiagnostic
                ? "Resume short diagnostic"
                : "Start short diagnostic"}
            </Button>
          </>
        )}
        {tab === "Practice" && (
          <Empty
            title="Test your understanding"
            action={
              <Button primary disabled={!!busy} onClick={startDiagnostic}>
                {activeDiagnostic
                  ? "Resume short diagnostic"
                  : "Start short diagnostic"}
              </Button>
            }
          >
            Begin with short foundation checks. Then practise the specific gaps
            your answers suggest and ask the tutor about any solution step.
          </Empty>
        )}
        {tab === "Evidence" && (
          <>
            <InlineInfoBlock>
              {c.mastery.reason} Estimates summarize weighted assessment
              evidence and are not calibrated examination probabilities.
            </InlineInfoBlock>
            <div className="skill-list">
              {c.mastery.skills.map((s) => (
                <div key={s.skill}>
                  <div>
                    <strong>{skillLabels[s.skill]}</strong>
                    <span>
                      {s.estimate === null
                        ? "Not assessed"
                        : `${Math.round(s.estimate)} / 100`}
                    </span>
                  </div>
                  <progress
                    value={s.estimate || 0}
                    max={100}
                    aria-label={skillLabels[s.skill]}
                  />
                  <small>
                    Evidence strength: {s.strength.toFixed(2)}
                    <span className="spaced">
                      {s.independentAttempts} independent attempts
                    </span>
                  </small>
                </div>
              ))}
            </div>
            <SectionHeaderBlock>Recent assessment evidence</SectionHeaderBlock>
            {data.attempts
              .filter((a) => JSON.parse(a.concept_ids || "[]").includes(c.id))
              .slice(0, 10)
              .map((a) => (
                <button
                  className="list-row"
                  key={a.id}
                  onClick={() =>
                    go({ view: "practice", session: a.session_id })
                  }
                >
                  <span>{a.prompt.slice(0, 100)}</span>
                  <span>{dateLabel(a.created_at)}</span>
                </button>
              ))}
            {c.mastery.estimate === null && (
              <p className="muted">
                No assessment evidence for this concept yet.
              </p>
            )}
          </>
        )}
        {tab === "Notes" && (
          <>
            <SectionHeaderBlock>
              Annotations and saved explanations
            </SectionHeaderBlock>
            {notes.length ? (
              notes.map((n) => (
                <article className="saved-note" key={n.id}>
                  <small>
                    {n.kind === "explanation"
                      ? "Saved tutor explanation"
                      : "Your annotation"}
                    <span className="spaced">{dateLabel(n.created_at)}</span>
                  </small>
                  <Markdown>{n.content}</Markdown>
                </article>
              ))
            ) : (
              <p className="muted">
                Save a tutor explanation or write your own note here.
              </p>
            )}
            <Field label="New annotation">
              <textarea
                rows={5}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </Field>
            <Button
              primary
              disabled={!note.trim() || !!busy}
              onClick={saveNote}
            >
              Save annotation
            </Button>
          </>
        )}
        {tab === "Playground" && <GradientPlayground />}
        {tab === "Sources" && (
          <>
            <SectionHeaderBlock>Original lecture materials</SectionHeaderBlock>
            {data.sources
              .filter((s) => s.lecture_id === c.lecture_id)
              .map((s) => (
                <button
                  key={s.id}
                  className="source-row"
                  onClick={() =>
                    go({ view: "sources", source: s.id, concept: undefined })
                  }
                >
                  <FileTextIcon size={24} />
                  <span>
                    {s.name}
                    <small>{s.pages} pages</small>
                  </span>
                  <span>{s.kind}</span>
                </button>
              ))}
            {!data.sources.some((s) => s.lecture_id === c.lecture_id) && (
              <Empty title="No sources associated">
                Import materials or correct their lecture associations in the
                source library.
              </Empty>
            )}
          </>
        )}
      </div>
      {edit && (
        <Modal title="Edit lesson" wide onClose={() => setEdit(false)}>
          <p className="muted">
            Saving creates a new revision. Previous versions remain available.
          </p>
          <Field label="Lesson Markdown">
            <textarea
              className="code-editor"
              rows={20}
              value={markdown}
              onChange={(e) => setMarkdown(e.target.value)}
            />
          </Field>
          <Button
            primary
            onClick={() =>
              task(async () => {
                await api("saveLesson", {
                  courseId: course.id,
                  conceptId: c.id,
                  markdown,
                });
                setEdit(false);
                await refresh();
              }, "Saving revision")
            }
          >
            Save revision
          </Button>
        </Modal>
      )}
      {revisions && (
        <Modal title="Lesson revisions" wide onClose={() => setRevisions(null)}>
          {!revisions.length ? (
            <p>No revisions yet.</p>
          ) : (
            revisions.map((r) => (
              <details key={r.id}>
                <summary>
                  {dateLabel(r.created_at)}: {r.provenance}
                </summary>
                <Markdown>{r.content}</Markdown>
                <Button
                  onClick={() =>
                    task(async () => {
                      await api("saveLesson", {
                        courseId: course.id,
                        conceptId: c.id,
                        markdown: r.content,
                      });
                      setRevisions(null);
                      await refresh();
                    }, "Restoring revision")
                  }
                >
                  Restore as new revision
                </Button>
              </details>
            ))
          )}
        </Modal>
      )}
    </>
  );
}
function IconButtonLocal({
  label,
  children,
  onClick,
}: {
  label: string;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
