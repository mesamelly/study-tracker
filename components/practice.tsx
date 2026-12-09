"use client";
import { useEffect, useRef, useState } from "react";
import {
  LightningIcon,
  ClockIcon,
  CheckCircleIcon,
  LightbulbIcon,
} from "@phosphor-icons/react";
import {
  api,
  Button,
  Empty,
  Field,
  InlineInfoBlock,
  Loading,
  Markdown,
  SectionHeaderBlock,
  TitleBlock,
  useSG,
  dateLabel,
} from "./shared";
import { skillLabels, type Skill } from "@/lib/types";
export default function Practice() {
  const { data, location, go, task, busy, refresh } = useSG();
  const [selected, setSelected] = useState<string[]>(
      location.concept ? [location.concept] : [],
    ),
    [lecture, setLecture] = useState(location.lecture || ""),
    [mode, setMode] = useState("learning"),
    [count, setCount] = useState(3),
    [minutes, setMinutes] = useState(45),
    [session, setSession] = useState<any>(null),
    [answers, setAnswers] = useState<Record<string, string>>({}),
    [confidence, setConfidence] = useState<Record<string, number>>({}),
    [tick, setTick] = useState(Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    initial = useRef(false);
  useEffect(() => {
    setSelected(location.concept ? [location.concept] : []);
    setLecture(location.lecture || "");
  }, [location.concept, location.lecture]);
  useEffect(() => {
    setSession(null);
    initial.current = false;
    if (location.session)
      api("assessment", {
        courseId: location.course,
        sessionId: location.session,
      })
        .then((s) => {
          setSession(s);
          setAnswers(s.responses);
          initial.current = true;
        })
        .catch((e) =>
          task(async () => {
            throw e;
          }),
        );
  }, [location.session, location.course]);
  useEffect(() => {
    if (!initial.current || !session || session.status !== "active") return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        api("draftAnswers", {
          courseId: location.course,
          sessionId: session.id,
          responses: answers,
        }).catch(() => {}),
      600,
    );
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [answers]);
  useEffect(() => {
    if (!session?.deadline) return;
    const interval = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [session?.deadline]);
  const remaining = session?.deadline
    ? Math.max(
        0,
        Math.floor((new Date(session.deadline).getTime() - tick) / 1000),
      )
    : null;
  function setAnswer(qid: string, value: string) {
    setAnswers((a) => ({ ...a, [qid]: value }));
  }
  async function generate() {
    const result = await api("generateAssessment", {
      courseId: location.course,
      conceptIds: selected,
      count,
      mode,
      minutes: mode === "exam" ? minutes : undefined,
    });
    await refresh();
    go({ session: result.id });
  }
  async function submit(q: any) {
    const updated = await api("submit", {
      courseId: location.course,
      sessionId: session.id,
      questionId: q.id,
      answer: answers[q.id],
      confidence: confidence[q.id],
    });
    setSession(updated);
    await refresh();
  }
  async function finish() {
    if (timer.current) clearTimeout(timer.current);
    await api("draftAnswers", {
      courseId: location.course,
      sessionId: session.id,
      responses: answers,
    });
    setSession(
      await api("finishAssessment", {
        courseId: location.course,
        sessionId: session.id,
      }),
    );
    await refresh();
  }
  const neighborhood = location.concept
    ? [
        ...new Set([
          location.concept,
          ...data.edges
            .filter(
              (e) =>
                e.from_id === location.concept || e.to_id === location.concept,
            )
            .flatMap((e) => [e.from_id, e.to_id]),
        ]),
      ]
    : [];
  return (
    <>
      <TitleBlock
        title={session ? session.title : "Practice with purpose"}
        description={
          session ? (
            <div className="metadata">
              <span>
                {session.mode === "exam" ? "Exam mode" : "Learning mode"}
              </span>
              <span>{session.questions.length} questions</span>
              <span>
                {session.status === "completed"
                  ? "Completed"
                  : "Answers saved automatically"}
              </span>
              {remaining !== null && session.status === "active" && (
                <span>
                  <ClockIcon /> {Math.floor(remaining / 60)}:
                  {String(remaining % 60).padStart(2, "0")}
                  {remaining === 0 ? " Time elapsed" : ""}
                </span>
              )}
            </div>
          ) : (
            "Demonstrate what you understand. Find the next useful question."
          )
        }
        actions={
          session ? (
            <Button onClick={() => go({ session: undefined })}>
              All practice
            </Button>
          ) : undefined
        }
      />
      {!session && location.session ? (
        <Loading>Restoring your assessment…</Loading>
      ) : session ? (
        <>
          {session.mode === "exam" && session.status === "active" && (
            <InlineInfoBlock>
              Hints and solutions are hidden until completion.{" "}
              {session.deadline
                ? "The timer is advisory; your answers remain available if time expires."
                : ""}
            </InlineInfoBlock>
          )}
          {session.questions.map((q: any, index: number) => (
            <article className="question" key={q.id}>
              <SectionHeaderBlock
                actions={
                  q.submitted ? (
                    <span className="muted">Submitted</span>
                  ) : undefined
                }
              >
                Question {index + 1}
              </SectionHeaderBlock>
              <div className="metadata">
                <span>
                  {q.difficulty.charAt(0).toUpperCase() + q.difficulty.slice(1)}
                </span>
                {q.skills.map((s: Skill) => (
                  <span key={s}>{skillLabels[s]}</span>
                ))}
              </div>
              <Markdown>{q.prompt}</Markdown>
              {["single_select", "multi_select", "true_false"].includes(
                q.format,
              ) ? (
                <fieldset
                  className="answer-options"
                  disabled={q.submitted || session.status === "completed"}
                >
                  <legend>Your answer</legend>
                  {q.options.map((option: string, i: number) => {
                    let selected: number[] = [];
                    try {
                      selected = JSON.parse(answers[q.id] || "[]");
                    } catch {}
                    return (
                      <label key={i}>
                        <input
                          type={
                            q.format === "multi_select" ? "checkbox" : "radio"
                          }
                          name={`answer-${q.id}`}
                          checked={selected.includes(i)}
                          onChange={() =>
                            setAnswer(
                              q.id,
                              JSON.stringify(
                                q.format === "multi_select"
                                  ? selected.includes(i)
                                    ? selected.filter((x) => x !== i)
                                    : [...selected, i]
                                  : [i],
                              ),
                            )
                          }
                        />
                        <Markdown>{option}</Markdown>
                      </label>
                    );
                  })}
                </fieldset>
              ) : (
                <Field
                  label={q.unit ? `Your answer (in ${q.unit})` : "Your answer"}
                >
                  <textarea
                    rows={q.format === "numerical" ? 2 : 7}
                    placeholder={
                      q.format === "derivation"
                        ? "Show the intermediate steps and state your assumptions."
                        : "Explain your reasoning. You can use LaTeX notation."
                    }
                    value={answers[q.id] || q.answer || ""}
                    disabled={q.submitted || session.status === "completed"}
                    onChange={(e) => setAnswer(q.id, e.target.value)}
                  />
                </Field>
              )}
              {!q.submitted && session.status === "active" && (
                <>
                  <Field label="Confidence (optional)">
                    <select
                      value={confidence[q.id] || ""}
                      onChange={(e) =>
                        setConfidence({
                          ...confidence,
                          [q.id]: Number(e.target.value),
                        })
                      }
                    >
                      <option value="">Choose confidence</option>
                      <option value={1}>Low</option>
                      <option value={2}>Medium</option>
                      <option value={3}>High</option>
                    </select>
                  </Field>
                  <div className="actions wrap">
                    {session.mode === "learning" && (
                      <>
                        <Button
                          primary
                          disabled={
                            !answers[q.id]?.trim() ||
                            answers[q.id] === "[]" ||
                            !!busy
                          }
                          onClick={() =>
                            task(() => submit(q), "Evaluating your reasoning")
                          }
                        >
                          <CheckCircleIcon />
                          Submit answer
                        </Button>
                        {q.hintsAvailable > q.hints.length && (
                          <Button
                            disabled={!!busy}
                            onClick={() =>
                              task(async () =>
                                setSession(
                                  await api("expose", {
                                    courseId: location.course,
                                    sessionId: session.id,
                                    questionId: q.id,
                                    kind: "hint",
                                  }),
                                ),
                              )
                            }
                          >
                            <LightbulbIcon />
                            Hint ({q.hints.length}/{q.hintsAvailable})
                          </Button>
                        )}
                        {!q.solution && (
                          <Button
                            disabled={!!busy}
                            onClick={() =>
                              task(async () =>
                                setSession(
                                  await api("expose", {
                                    courseId: location.course,
                                    sessionId: session.id,
                                    questionId: q.id,
                                    kind: "solution",
                                  }),
                                ),
                              )
                            }
                          >
                            Reveal solution
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
              {q.hints.map((hint: string, i: number) => (
                <div className="hint" key={i}>
                  <strong>Hint {i + 1}</strong>
                  <Markdown>{hint}</Markdown>
                </div>
              ))}
              {q.solutionViewed && !q.submitted && (
                <p className="warning-text">
                  Solution viewed. This answer will carry no mastery evidence.
                </p>
              )}
              {q.feedback && (
                <div className="feedback">
                  <SectionHeaderBlock>Your answer review</SectionHeaderBlock>
                  <p>
                    <strong>
                      {q.feedback.score.toFixed(1)} / {q.feedback.total} points
                    </strong>
                    {q.hints.length > 0 && (
                      <span className="spaced">Assisted answer</span>
                    )}
                  </p>
                  {q.feedback.criteria.map((c: any) => (
                    <div className="criterion" key={c.id}>
                      <strong>{c.earned} points</strong>
                      <Markdown>{c.feedback}</Markdown>
                    </div>
                  ))}
                  <Markdown>{q.feedback.explanation}</Markdown>
                  {q.feedback.followUp && (
                    <Markdown>{q.feedback.followUp}</Markdown>
                  )}
                  <details>
                    <summary>Grading details</summary>
                    <p>
                      Rubric version {q.feedback.rubricVersion},{" "}
                      {q.feedback.provenance}. Immutable attempt retained.
                    </p>
                  </details>
                  <Button
                    onClick={() => {
                      const attempt = data.attempts.find(
                        (a) => a.question_id === q.id,
                      );
                      if (attempt) {
                        const event = new CustomEvent("sg-modal", {
                          detail: { kind: "challenge", entity: attempt },
                        });
                        window.dispatchEvent(event);
                      }
                    }}
                  >
                    Challenge this grading
                  </Button>
                </div>
              )}
              {q.solution && (
                <details open={!q.feedback}>
                  <summary>Reference solution</summary>
                  <Markdown>{q.solution}</Markdown>
                  <div className="citation-list">
                    {q.citations.map((citation: string, i: number) => (
                      <Markdown key={i}>{citation}</Markdown>
                    ))}
                  </div>
                </details>
              )}
            </article>
          ))}
          {session.status === "active" && (
            <Button
              primary
              disabled={
                !!busy ||
                session.questions.some(
                  (q: any) =>
                    !(answers[q.id] || q.answer)?.trim() ||
                    (answers[q.id] || q.answer) === "[]",
                )
              }
              onClick={() => task(finish, "Completing assessment")}
            >
              {session.mode === "exam"
                ? "Complete examination and view feedback"
                : "Complete practice"}
            </Button>
          )}
          {session.status === "completed" && (
            <InlineInfoBlock>
              Assessment saved. Revisit your evidence in Progress, or generate
              fresh questions to test the same skills independently.{" "}
              <Button
                onClick={() => go({ view: "progress", session: undefined })}
              >
                View progress
              </Button>
            </InlineInfoBlock>
          )}
        </>
      ) : (
        <>
          {!data.concepts.length ? (
            <Empty
              title="Add concepts before practising"
              action={
                <Button onClick={() => go({ view: "course" })}>
                  Open course
                </Button>
              }
            >
              Import your course materials, then extract or add concepts.
            </Empty>
          ) : (
            <div className="practice-setup">
              <SectionHeaderBlock>Choose what to practise</SectionHeaderBlock>
              <div className="form-grid">
                <Field label="Scope">
                  <select
                    value={lecture}
                    onChange={(e) => {
                      setLecture(e.target.value);
                      setSelected(
                        data.concepts
                          .filter(
                            (c) =>
                              !e.target.value ||
                              c.lecture_id === e.target.value,
                          )
                          .map((c) => c.id),
                      );
                    }}
                  >
                    <option value="">Entire course</option>
                    {data.lectures.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Mode">
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value)}
                  >
                    <option value="learning">
                      Learning: hints and immediate feedback
                    </option>
                    <option value="exam">Exam: feedback at completion</option>
                  </select>
                </Field>
                <Field label="Number of questions">
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                  />
                </Field>
                {mode === "exam" && (
                  <Field label="Time in minutes (advisory)">
                    <input
                      type="number"
                      min={1}
                      max={600}
                      value={minutes}
                      onChange={(e) => setMinutes(Number(e.target.value))}
                    />
                  </Field>
                )}
              </div>
              <div className="actions">
                <Button
                  onClick={() =>
                    setSelected(
                      data.concepts
                        .filter((c) => !lecture || c.lecture_id === lecture)
                        .map((c) => c.id),
                    )
                  }
                >
                  Select all in scope
                </Button>
                <Button onClick={() => setSelected([])}>Clear selection</Button>
                {neighborhood.length > 1 && (
                  <Button onClick={() => setSelected(neighborhood)}>
                    Include graph neighbors
                  </Button>
                )}
              </div>
              <fieldset className="concept-checks">
                <legend>{selected.length} concepts selected</legend>
                {data.concepts
                  .filter((c) => !lecture || c.lecture_id === lecture)
                  .map((c) => (
                    <label key={c.id}>
                      <input
                        type="checkbox"
                        checked={selected.includes(c.id)}
                        onChange={() =>
                          setSelected(
                            selected.includes(c.id)
                              ? selected.filter((id) => id !== c.id)
                              : [...selected, c.id],
                          )
                        }
                      />
                      <span>
                        {c.title}
                        <small>{c.mastery.state}</small>
                      </span>
                    </label>
                  ))}
              </fieldset>
              <Button
                primary
                disabled={!selected.length || !!busy}
                onClick={() =>
                  task(generate, "Generating and validating fresh questions")
                }
              >
                <LightningIcon />
                Generate practice
              </Button>
              <p className="caption">
                Questions are checked before use. Free-response grading uses a
                rubric; numerical and choice questions use deterministic
                grading.
              </p>
            </div>
          )}
          <SectionHeaderBlock>Saved practice sessions</SectionHeaderBlock>
          {data.sessions.length ? (
            data.sessions.map((s) => (
              <button
                className="list-row"
                key={s.id}
                onClick={() => go({ session: s.id })}
              >
                <span>
                  <strong>{s.title}</strong>
                  <small>{dateLabel(s.created_at)}</small>
                </span>
                <span>
                  {s.status === "completed"
                    ? "Review answers"
                    : "Resume session"}
                </span>
              </button>
            ))
          ) : (
            <p className="muted">
              Your in-progress and completed assessments will appear here.
            </p>
          )}
        </>
      )}
    </>
  );
}
