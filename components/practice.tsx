"use client";
import { useEffect, useRef, useState } from "react";
import {
  LightningIcon,
  ClockIcon,
  CheckCircleIcon,
  LightbulbIcon,
  ChatCircleIcon,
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
import { isUncertainty } from "@/lib/assessment/short-response";
import { LectureWorkflow } from "./lecture-workflow";
import { sessionLectureId } from "@/lib/lecture-navigation";
import KnowledgeProfile from "./knowledge-profile";
import {
  readPracticeDraft,
  storePracticeDraft,
  acknowledgePracticeDraft,
} from "@/lib/practice-drafts";
import { PracticePreparation, AutomaticPractice } from "./practice-preparation";
export default function Practice() {
  const { data, location, go, task, busy, refresh, ask } = useSG();
  const [selected, setSelected] = useState<string[]>(
      location.concept ? [location.concept] : [],
    ),
    [lecture, setLecture] = useState(
      location.lecture ||
        data.sources.find(
          (source) => source.kind === "slides" && source.status === "ready",
        )?.lecture_id ||
        data.lectures[0]?.id ||
        "",
    ),
    [customScope, setCustomScope] = useState(!!location.concept),
    [mode, setMode] = useState("learning"),
    [count, setCount] = useState(3),
    [kind, setKind] = useState("diagnostic"),
    [difficulty, setDifficulty] = useState("auto"),
    [reviewAnswers, setReviewAnswers] = useState(false),
    [solutionSelection, setSolutionSelection] = useState<
      Record<string, string>
    >({}),
    [minutes, setMinutes] = useState(45),
    [session, setSession] = useState<any>(null),
    [profile, setProfile] = useState<any[]>([]),
    [answers, setAnswers] = useState<Record<string, string>>({}),
    [confidence, setConfidence] = useState<Record<string, number>>({}),
    [tick, setTick] = useState(Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    initial = useRef(false);
  const pendingDraft = useRef<any>(null),
    revision = useRef(0);
  async function saveCurrentDraft(keepalive = false) {
    const payload = pendingDraft.current;
    if (!payload) return;
    const response = await fetch("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "draftAnswers", payload }),
      keepalive,
    });
    if (!response.ok)
      throw new Error(
        "Your draft is saved on this device; retry to synchronize it.",
      );
    acknowledgePracticeDraft(
      payload.courseId,
      payload.sessionId,
      payload.revision,
    );
  }
  useEffect(() => {
    const lectureId =
      location.lecture ||
      data.concepts.find((concept) => concept.id === location.concept)
        ?.lecture_id;
    if (lectureId) setLecture(lectureId);
    setCustomScope(!!location.concept);
    setSelected(location.concept ? [location.concept] : []);
  }, [location.concept, location.lecture]);
  useEffect(() => {
    let active = true;
    setSession(null);
    initial.current = false;
    if (location.session)
      api("assessment", {
        courseId: location.course,
        sessionId: location.session,
      })
        .then((s) => {
          if (!active) return null;
          if (s.status === "active")
            return api("resumeAssessment", {
              courseId: location.course,
              sessionId: s.id,
            });
          return s;
        })
        .then((s) => {
          if (!active || !s) return;
          const local = readPracticeDraft(location.course!, s.id);
          const recovered =
            local &&
            local.revision > (s.practiceState?.draftRevision || 0) &&
            s.status === "active";
          setSession(s);
          setAnswers({
            ...s.responses,
            ...(recovered
              ? Object.fromEntries(
                  Object.entries(local.responses).filter(([qid]) =>
                    s.questions.some(
                      (q: any) => q.id === qid && !q.submitted && !q.unsure,
                    ),
                  ),
                )
              : {}),
          });
          setConfidence(
            recovered ? local.confidence : s.practiceState?.confidence || {},
          );
          revision.current = Math.max(
            local?.revision || 0,
            s.practiceState?.draftRevision || 0,
          );
          setReviewAnswers(false);
          initial.current = true;
        })
        .catch(
          (e) =>
            active &&
            task(async () => {
              throw e;
            }),
        );

    return () => {
      active = false;
    };
  }, [location.session, location.course]);
  useEffect(() => {
    if (
      !initial.current ||
      !session ||
      session.status !== "active" ||
      session.id !== location.session
    ) {
      pendingDraft.current = null;
      return;
    }
    revision.current = Math.max(Date.now(), revision.current + 1);
    const draft = {
      responses: answers,
      confidence,
      revision: revision.current,
    };
    pendingDraft.current = {
      courseId: location.course,
      sessionId: session.id,
      ...draft,
    };
    storePracticeDraft(location.course!, session.id, draft);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void saveCurrentDraft().catch(() => {});
    }, 300);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [answers, confidence, session?.id, session?.status]);
  useEffect(() => {
    const flush = () => {
      if (pendingDraft.current) void saveCurrentDraft(true).catch(() => {});
    };
    const visibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      flush();
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [location.course, location.session]);
  useEffect(() => {
    if (!session?.deadline) return;
    const interval = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [session?.deadline]);
  useEffect(() => {
    let active = true;
    if (!location.course) return;
    api("knowledgeProfile", {
      courseId: location.course,
      lectureId: lecture || undefined,
      conceptIds: lecture ? undefined : data.concepts.map((c) => c.id),
    })
      .then((items) => {
        if (active) setProfile(items);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.course, lecture, session?.status]);
  useEffect(() => {
    if (
      session?.practicePlan?.diagnosticVersion !== 2 ||
      session.practice_kind !== "diagnostic" ||
      session.status !== "active"
    )
      return;
    let active = true;
    const update = (result: any) => {
      if (active)
        setSession((previous: any) => {
          if (
            previous?.id !== result.id ||
            previous.status === "completed" ||
            (previous.practiceState.index || 0) >
              (result.practiceState.index || 0)
          )
            return previous;
          if (
            previous.questions.some(
              (q: any) =>
                q.submitted &&
                !result.questions.find((next: any) => next.id === q.id)
                  ?.submitted,
            )
          )
            return previous;
          return result;
        });
    };
    api("prepareDiagnostic", {
      courseId: location.course,
      sessionId: session.id,
    })
      .then(update)
      .catch(() => {});
    const poll = setInterval(
      () =>
        api("assessment", { courseId: location.course, sessionId: session.id })
          .then(update)
          .catch(() => {}),
      4000,
    );
    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [session?.id, session?.status]);
  const remaining = session?.deadline
    ? Math.max(
        0,
        Math.floor((new Date(session.deadline).getTime() - tick) / 1000),
      )
    : null;
  function setAnswer(qid: string, value: string) {
    const responses = { ...answers, [qid]: value };
    setAnswers(responses);
    if (session?.status === "active") {
      revision.current = Math.max(Date.now(), revision.current + 1);
      const draft = { responses, confidence, revision: revision.current };
      pendingDraft.current = {
        courseId: location.course,
        sessionId: session.id,
        ...draft,
      };
      storePracticeDraft(location.course!, session.id, draft);
    }
  }
  async function generate(nextKind = kind, parentSessionId?: string) {
    const conceptIds = parentSessionId
      ? session.practicePlan.scope
      : customScope || !lecture
        ? activeSelected
        : undefined;
    if (conceptIds && !conceptIds.length)
      throw new Error("Select at least one concept, or use the whole lecture.");
    const result = await api(
      mode === "learning" ? "startPractice" : "generateAssessment",
      {
        courseId: location.course,
        conceptIds,
        lectureId: parentSessionId
          ? session.practicePlan.lectureId || practiceLectureId
          : !customScope && lecture
            ? lecture
            : undefined,
        count: mode === "learning" && nextKind === "diagnostic" ? 1 : count,
        diagnosticVersion: mode === "learning" ? 2 : undefined,
        mode,
        kind: nextKind === "concepts" ? "targeted" : nextKind,
        difficulty,
        parentSessionId,
        minutes: mode === "exam" ? minutes : undefined,
      },
    );
    await refresh();
    go({
      session: mode === "learning" ? undefined : result.id,
      job: mode === "learning" ? result.id : undefined,
      lecture: parentSessionId
        ? session.practicePlan.lectureId || lecture || undefined
        : lecture || undefined,
    });
  }
  async function nextQuestion() {
    if (timer.current) clearTimeout(timer.current);
    await api("draftAnswers", {
      courseId: location.course,
      sessionId: session.id,
      responses: answers,
      confidence,
    });
    setSession(
      await api("advancePractice", {
        courseId: location.course,
        sessionId: session.id,
        questionId: session.questions[session.practiceState?.index || 0]?.id,
      }),
    );
  }
  async function discuss(q: any, selection = "") {
    const result = await api("discussSolution", {
      courseId: location.course,
      sessionId: session.id,
      questionId: q.id,
      selection,
    });
    await refresh();
    go({ thread: result.id });
    ask(result.draft, result.id);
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
      confidence,
    });
    setSession(
      await api("finishAssessment", {
        courseId: location.course,
        sessionId: session.id,
      }),
    );
    await refresh();
  }
  async function pauseAndLeave() {
    if (timer.current) clearTimeout(timer.current);
    await saveCurrentDraft();
    await api("pauseAssessment", {
      courseId: location.course,
      sessionId: session.id,
    });
    await refresh();
    go({
      view: practiceLectureId ? "lecture" : "course",
      lecture: practiceLectureId || undefined,
      session: undefined,
      job: undefined,
    });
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
  const shortPractice =
    session?.practice_kind && session.practice_kind !== "legacy";
  const precisePractice = session?.practicePlan?.diagnosticVersion === 2;
  const quickDiagnostic =
    precisePractice && session?.practice_kind === "diagnostic";
  const currentIndex = session?.practiceState?.index || 0;
  const currentQuestion = session?.questions[currentIndex];
  const activeSelected = customScope
    ? selected
    : data.concepts
        .filter((concept) => !lecture || concept.lecture_id === lecture)
        .map((concept) => concept.id);
  const practiceLectureId = session
    ? sessionLectureId(session, data.concepts)
    : lecture;
  return (
    <>
      {practiceLectureId && (
        <LectureWorkflow lectureId={practiceLectureId} active="practice" />
      )}
      <TitleBlock
        title={
          session
            ? session.title
            : lecture
              ? `Practice: ${data.lectures.find((item) => item.id === lecture)?.title || "Lecture"}`
              : "Practice with purpose"
        }
        description={
          session ? (
            <div className="metadata">
              <span>
                {session.mode === "exam"
                  ? "Exam mode"
                  : session.practice_kind === "diagnostic"
                    ? "Short diagnostic"
                    : session.practice_kind === "random"
                      ? "Random practice"
                      : shortPractice
                        ? "Focused practice"
                        : "Learning mode"}
              </span>
              <span>
                {quickDiagnostic
                  ? session.practicePlan.conceptualPolicy === 3
                    ? `Up to ${session.practicePlan.diagnosticBudget.maxQuestions} short checks`
                    : "6 initial checks, up to 4 follow-ups"
                  : `${session.questions.length} questions`}
              </span>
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
            "Start with short questions from your lecture, then focus on what needs work."
          )
        }
        actions={
          session ? (
            <div className="actions wrap">
              {session.status === "active" && (
                <Button
                  onClick={() => task(pauseAndLeave, "Saving your place")}
                >
                  Pause and leave
                </Button>
              )}
              <Button
                onClick={() => go({ session: undefined, job: undefined })}
              >
                All practice
              </Button>
            </div>
          ) : undefined
        }
      />
      {location.job ? (
        <PracticePreparation jobId={location.job} />
      ) : !session && location.session ? (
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
          {quickDiagnostic && session.status === "active" ? (
            <InlineInfoBlock>
              {session.practicePlan.conceptualPolicy === 3
                ? `Adaptive check ${currentIndex + 1}. ${session.diagnosticProgress?.coveredConcepts || 0} of ${session.practicePlan.scope.length} concepts checked. Up to ${session.practicePlan.diagnosticBudget.maxQuestions} short questions.`
                : currentIndex < 6
                  ? `Initial check ${currentIndex + 1} of 6.`
                  : `Follow-up ${currentIndex - 5} of up to 4.`}{" "}
              Questions use different reasoning levels to locate specific
              strengths and gaps. Feedback and solutions appear when you finish;
              “I’m not sure” records uncertainty without an incorrect answer.
              You can finish early using only submitted answers.
            </InlineInfoBlock>
          ) : (
            shortPractice &&
            session.status === "active" && (
              <InlineInfoBlock>
                Question {currentIndex + 1} of {session.questions.length}.
                Choose an option, enter one value, or write a sentence. You can
                choose “I’m not sure” without recording an incorrect answer.
              </InlineInfoBlock>
            )
          )}
          {precisePractice && session.status === "completed" ? (
            <>
              <AutomaticPractice
                sessionId={session.id}
                jobId={session.nextSet?.id}
              />
              <KnowledgeProfile
                items={session.knowledgeProfile || []}
                lectureId={practiceLectureId}
                parentSessionId={session.id}
              />
              {session.practiceState.finishReason === "question_budget" && (
                <p className="caption">
                  The short diagnostic has reached its question budget.
                  Remaining uncertainties are listed for practice; they are not
                  marked incorrect.
                </p>
              )}
              <div className="actions wrap">
                <Button
                  primary
                  disabled={!!busy}
                  onClick={() =>
                    task(
                      () => generate("targeted", session.id),
                      "Preparing focused questions from your knowledge profile",
                    )
                  }
                >
                  Practise what needs work
                </Button>
                <Button onClick={() => setReviewAnswers(!reviewAnswers)}>
                  {reviewAnswers
                    ? "Hide answers"
                    : "Review answers and solutions"}
                </Button>
                <Button
                  onClick={() =>
                    task(
                      () => generate("random", session.id),
                      "Preparing a mix of concepts",
                    )
                  }
                >
                  Random practice
                </Button>
              </div>
            </>
          ) : (
            shortPractice &&
            session.status === "completed" && (
              <>
                <SectionHeaderBlock>
                  What your answers suggest
                </SectionHeaderBlock>
                <p>
                  {session.insights.checked} of {session.insights.total}{" "}
                  applicable skills have independent evidence. These are study
                  signals; a short diagnostic does not establish mastery.
                </p>
                <div className="practice-findings">
                  <div>
                    <h3>Promising strengths</h3>
                    {session.insights.strengths.length ? (
                      session.insights.strengths
                        .slice(0, 6)
                        .map((item: any) => (
                          <div
                            key={`${item.conceptId}:${item.skill}`}
                            className="criterion"
                          >
                            <strong>
                              {item.title}: {skillLabels[item.skill as Skill]}
                            </strong>
                            <p>{item.reason}</p>
                          </div>
                        ))
                    ) : (
                      <p>
                        No independent strengths established yet. That is useful
                        information for choosing the next check.
                      </p>
                    )}
                  </div>
                  <div>
                    <h3>Check next</h3>
                    {session.insights.gaps.length ? (
                      session.insights.gaps.slice(0, 6).map((item: any) => (
                        <div
                          key={`${item.conceptId}:${item.skill}`}
                          className="criterion"
                        >
                          <strong>
                            {item.title}: {item.focus}
                          </strong>
                          <p>{item.reason}</p>
                        </div>
                      ))
                    ) : (
                      <p>
                        Check another unassessed skill or use a fresh example to
                        confirm what you know.
                      </p>
                    )}
                  </div>
                </div>
                <Field label="Next set difficulty">
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                  >
                    <option value="auto">Adapt to my answers</option>
                    <option value="easier">Keep it foundational</option>
                    <option value="harder">A little harder</option>
                  </select>
                </Field>
                <div className="actions wrap">
                  <Button
                    primary
                    disabled={!!busy}
                    onClick={() =>
                      task(
                        () => generate("targeted", session.id),
                        "Preparing short follow-up questions",
                      )
                    }
                  >
                    Practise what needs work
                  </Button>
                  <Button onClick={() => setReviewAnswers(!reviewAnswers)}>
                    {reviewAnswers
                      ? "Hide answers"
                      : "Review answers and solutions"}
                  </Button>
                </div>
                <p className="caption">
                  Follow-up questions use fresh examples. If a prerequisite
                  could explain an error, the next set can check it without
                  assuming it is a weakness.
                </p>
              </>
            )
          )}
          {session.generation &&
            session.generation.status !== "ready" &&
            session.status === "active" && (
              <PracticePreparation
                jobId={session.generation.id}
                next
                remaining
              />
            )}
          {session.questions.map(
            (q: any, index: number) =>
              (!shortPractice ||
                (session.status === "completed"
                  ? reviewAnswers
                  : index === currentIndex)) && (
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
                    {q.practice?.knowledgeId && <span>{q.practice.focus}</span>}
                    <span>
                      {q.difficulty.charAt(0).toUpperCase() +
                        q.difficulty.slice(1)}
                    </span>
                    {q.skills.map((s: Skill) => (
                      <span key={s}>{skillLabels[s]}</span>
                    ))}
                  </div>
                  <Markdown>{q.prompt}</Markdown>
                  {q.figure && (
                    <figure className="question-figure">
                      <img src={q.figure.url} alt={q.figure.alt} />
                    </figure>
                  )}
                  {["single_select", "multi_select", "true_false"].includes(
                    q.format,
                  ) ? (
                    <fieldset
                      className="answer-options"
                      disabled={
                        q.submitted ||
                        q.unsure ||
                        session.status === "completed"
                      }
                    >
                      <legend>Your answer</legend>
                      {q.options.map((option: string, i: number) => {
                        if (q.practice && isUncertainty(option)) return null;
                        let selected: number[] = [];
                        try {
                          selected = JSON.parse(answers[q.id] || "[]");
                        } catch {}
                        return (
                          <label key={i}>
                            <input
                              type={
                                q.format === "multi_select"
                                  ? "checkbox"
                                  : "radio"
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
                      label={
                        q.unit ? `Your answer (in ${q.unit})` : "Your answer"
                      }
                    >
                      <textarea
                        rows={q.practice ? 2 : q.format === "numerical" ? 2 : 7}
                        maxLength={q.practice ? 1000 : undefined}
                        placeholder={
                          q.practice
                            ? q.format === "numerical"
                              ? "One number or expression is enough."
                              : "One or two short sentences are enough."
                            : q.format === "derivation"
                              ? "Show the intermediate steps and state your assumptions."
                              : "Explain your reasoning. You can use LaTeX notation."
                        }
                        value={answers[q.id] || q.answer || ""}
                        disabled={
                          q.submitted ||
                          q.unsure ||
                          session.status === "completed"
                        }
                        onChange={(e) => setAnswer(q.id, e.target.value)}
                      />
                    </Field>
                  )}
                  {!q.submitted && !q.unsure && session.status === "active" && (
                    <>
                      <Field label="Confidence (optional)">
                        <select
                          value={confidence[q.id] || ""}
                          onChange={(e) => {
                            const next = { ...confidence };
                            if (e.target.value)
                              next[q.id] = Number(e.target.value);
                            else delete next[q.id];
                            setConfidence(next);
                          }}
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
                            {shortPractice && (
                              <Button
                                disabled={!!busy}
                                onClick={() =>
                                  task(
                                    async () =>
                                      setSession(
                                        await api("skipPractice", {
                                          courseId: location.course,
                                          sessionId: session.id,
                                          questionId: q.id,
                                        }),
                                      ),
                                    "Saving your uncertainty",
                                  )
                                }
                              >
                                I’m not sure
                              </Button>
                            )}
                            <Button
                              primary
                              disabled={
                                !answers[q.id]?.trim() ||
                                answers[q.id] === "[]" ||
                                !!busy
                              }
                              onClick={() =>
                                task(
                                  () => submit(q),
                                  "Evaluating your reasoning",
                                )
                              }
                            >
                              <CheckCircleIcon />
                              Submit answer
                            </Button>
                            {!quickDiagnostic &&
                              q.hintsAvailable > q.hints.length && (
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
                            {!quickDiagnostic && !q.solution && (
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
                  {q.solutionViewed && !q.submitted && !q.unsure && (
                    <p className="warning-text">
                      Solution viewed. This answer will carry no mastery
                      evidence.
                    </p>
                  )}
                  {q.unsure && (
                    <InlineInfoBlock>
                      {quickDiagnostic && session.status === "active" ? (
                        "Uncertainty saved, without an incorrect attempt. Solutions will be available when you finish."
                      ) : (
                        <>
                          Saved as uncertainty, without an incorrect attempt.
                          Read the solution, ask about a step, then try a fresh
                          question when ready.
                        </>
                      )}
                    </InlineInfoBlock>
                  )}
                  {quickDiagnostic &&
                    q.submitted &&
                    session.status === "active" && (
                      <p className="muted" role="status">
                        Answer saved. Feedback is held until the diagnostic
                        ends.
                      </p>
                    )}
                  {q.feedback && (
                    <div className="feedback">
                      <SectionHeaderBlock>
                        Your answer review
                      </SectionHeaderBlock>
                      <p>
                        <strong>
                          {q.feedback.score.toFixed(1)} / {q.feedback.total}{" "}
                          points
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
                      {(!shortPractice ||
                        q.feedback.explanation !== q.solution) && (
                        <Markdown>{q.feedback.explanation}</Markdown>
                      )}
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
                    <details open={shortPractice || !q.feedback}>
                      <summary>Reference solution</summary>
                      <div
                        className="solution-content"
                        onMouseUp={(event) => {
                          const selection = window.getSelection();
                          if (
                            selection?.anchorNode &&
                            selection?.focusNode &&
                            selection.toString().trim()
                          ) {
                            const container = event.currentTarget;
                            if (
                              container.contains(selection.anchorNode) &&
                              container.contains(selection.focusNode)
                            )
                              setSolutionSelection({
                                ...solutionSelection,
                                [q.id]: selection
                                  .toString()
                                  .trim()
                                  .slice(0, 5000),
                              });
                          }
                        }}
                      >
                        <Markdown>{q.solution}</Markdown>
                      </div>
                      <div className="actions wrap">
                        <Button
                          disabled={!!busy}
                          onClick={() =>
                            task(
                              () => discuss(q),
                              "Opening solution discussion",
                            )
                          }
                        >
                          <ChatCircleIcon />
                          Ask about this solution
                        </Button>
                        {solutionSelection[q.id] && (
                          <Button
                            disabled={!!busy}
                            onClick={() =>
                              task(
                                () => discuss(q, solutionSelection[q.id]),
                                "Opening a discussion of this step",
                              )
                            }
                          >
                            Ask about selected step
                          </Button>
                        )}
                      </div>
                      <details>
                        <summary>Source references</summary>
                        <div className="citation-list">
                          {q.citations.map((citation: string, i: number) => (
                            <Markdown key={i}>{citation}</Markdown>
                          ))}
                        </div>
                      </details>
                    </details>
                  )}
                </article>
              ),
          )}
          {shortPractice &&
            session.status === "active" &&
            (currentIndex < session.questions.length - 1 ||
              (quickDiagnostic &&
                session.practicePlan.conceptualPolicy === 3) ||
              (quickDiagnostic && session.questions.length < 10)) && (
              <Button
                primary
                disabled={
                  !!busy ||
                  (session.mode === "exam"
                    ? !answers[currentQuestion?.id]?.trim() ||
                      answers[currentQuestion?.id] === "[]"
                    : !currentQuestion?.submitted && !currentQuestion?.unsure)
                }
                onClick={() => task(nextQuestion, "Saving your place")}
              >
                {quickDiagnostic &&
                !session.practicePlan.conceptualPolicy &&
                currentIndex >= 5
                  ? "Next diagnostic check"
                  : "Next question"}
              </Button>
            )}
          {session.status === "active" &&
            (quickDiagnostic ||
              !shortPractice ||
              currentIndex === session.questions.length - 1) && (
              <Button
                primary
                disabled={
                  !!busy ||
                  (!quickDiagnostic &&
                    session.questions.some(
                      (q: any) =>
                        !q.unsure &&
                        (!(answers[q.id] || q.answer)?.trim() ||
                          (answers[q.id] || q.answer) === "[]"),
                    ))
                }
                onClick={() => task(finish, "Completing assessment")}
              >
                {quickDiagnostic
                  ? session.practicePlan.conceptualPolicy === 3
                    ? "Finish diagnostic"
                    : "See my knowledge profile"
                  : session.mode === "exam"
                    ? "Complete examination and view feedback"
                    : shortPractice
                      ? "See my practice summary"
                      : "Complete practice"}
              </Button>
            )}
          {quickDiagnostic && session.status === "active" && (
            <p className="caption" role="status">
              {session.practiceState.preparing
                ? "Preparing likely follow-up questions while you work."
                : ""}
              {session.practiceState.preparationError &&
                " A follow-up could not be prepared. Continuing will retry; your answers are saved."}
            </p>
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
              {practiceLectureId && (
                <Button
                  onClick={() =>
                    go({
                      view: "lecture",
                      lecture: practiceLectureId,
                      concept: undefined,
                      session: undefined,
                      thread: undefined,
                    })
                  }
                >
                  Back to official notes
                </Button>
              )}
            </InlineInfoBlock>
          )}
        </>
      ) : (
        <>
          {!data.lectures.length ? (
            <Empty
              title="Import lecture materials before practising"
              action={
                <Button onClick={() => go({ view: "course" })}>
                  Open course
                </Button>
              }
            >
              Add your slides or readings. Practice will use their content
              directly.
            </Empty>
          ) : (
            <div className="practice-setup">
              <SectionHeaderBlock>Choose what to practise</SectionHeaderBlock>
              <p>
                Start with a brief adaptive diagnostic aimed at about five to
                eight minutes of answering. It samples each main concept and
                asks only useful clarifying checks, within a lecture-sized
                question budget. Pause at any question. Then practise selected
                concepts or try a random mix.
              </p>
              <div className="form-grid">
                <Field label="Scope">
                  <select
                    value={lecture}
                    onChange={(e) => {
                      setLecture(e.target.value);
                      setCustomScope(false);
                      go({
                        view: "practice",
                        lecture: e.target.value || undefined,
                        concept: undefined,
                        session: undefined,
                        thread: undefined,
                      });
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
                    <option value="learning">Study practice</option>
                    <option value="exam">Exam: feedback at completion</option>
                  </select>
                </Field>
                {mode === "learning" && (
                  <Field label="Practice goal">
                    <select
                      value={kind}
                      onChange={(e) => {
                        setKind(e.target.value);
                        if (e.target.value === "concepts") {
                          setCustomScope(true);
                          setSelected([]);
                        } else setCustomScope(false);
                      }}
                    >
                      <option value="diagnostic">
                        Quick diagnostic: map my knowledge
                      </option>
                      <option value="targeted">
                        Adaptive practice: focus on gaps
                      </option>
                      <option value="concepts">Specific concepts</option>
                      <option value="random">
                        Random practice: mix concepts
                      </option>
                    </select>
                  </Field>
                )}
                {!(mode === "learning" && kind === "diagnostic") && (
                  <Field label="Question difficulty">
                    <select
                      value={difficulty}
                      onChange={(e) => setDifficulty(e.target.value)}
                    >
                      <option value="auto">Adapt to my answers</option>
                      <option value="easier">Keep it foundational</option>
                      <option value="harder">A little harder</option>
                    </select>
                  </Field>
                )}
                {!(mode === "learning" && kind === "diagnostic") && (
                  <Field label="Number of questions">
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={count}
                      onChange={(e) => setCount(Number(e.target.value))}
                    />
                  </Field>
                )}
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
              <details
                className="advanced-practice-scope"
                open={kind === "concepts" || undefined}
              >
                <summary>Choose specific assessment topics (optional)</summary>
                <div className="actions wrap">
                  <Button
                    onClick={() => {
                      setCustomScope(true);
                      setSelected(
                        data.concepts
                          .filter(
                            (concept) =>
                              !lecture || concept.lecture_id === lecture,
                          )
                          .map((concept) => concept.id),
                      );
                    }}
                  >
                    Select all in scope
                  </Button>
                  <Button
                    onClick={() => {
                      setCustomScope(true);
                      setSelected([]);
                    }}
                  >
                    Clear selection
                  </Button>
                  {neighborhood.length > 1 && (
                    <Button
                      onClick={() => {
                        setCustomScope(true);
                        setSelected(neighborhood);
                      }}
                    >
                      Include graph neighbors
                    </Button>
                  )}
                  <Button onClick={() => setCustomScope(false)}>
                    Use the whole lecture
                  </Button>
                </div>
                <fieldset className="concept-checks">
                  <legend>
                    {activeSelected.length} assessment topics prepared
                  </legend>
                  {!activeSelected.length && !customScope && (
                    <p className="caption">
                      Coverage is prepared automatically when you start
                      practice.
                    </p>
                  )}
                  {data.concepts
                    .filter(
                      (concept) => !lecture || concept.lecture_id === lecture,
                    )
                    .map((concept) => (
                      <label key={concept.id}>
                        <input
                          type="checkbox"
                          checked={activeSelected.includes(concept.id)}
                          onChange={() => {
                            setCustomScope(true);
                            setSelected(
                              activeSelected.includes(concept.id)
                                ? activeSelected.filter(
                                    (id) => id !== concept.id,
                                  )
                                : [...activeSelected, concept.id],
                            );
                          }}
                        />
                        <span>
                          {concept.title}
                          <small>{concept.mastery.state}</small>
                        </span>
                      </label>
                    ))}
                </fieldset>
              </details>
              {customScope && !selected.length && (
                <p className="caption" role="status">
                  Select at least one concept, or use the whole lecture.
                </p>
              )}
              <Button
                primary
                disabled={
                  !!busy ||
                  (customScope
                    ? !selected.length
                    : !lecture && !activeSelected.length)
                }
                onClick={() =>
                  task(
                    () => generate(),
                    "Generating and checking short questions",
                  )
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
          {profile.length > 0 && (
            <KnowledgeProfile
              items={profile}
              lectureId={lecture || undefined}
            />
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
