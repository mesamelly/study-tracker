"use client";
import { useState } from "react";
import { api, Button, Markdown, SectionHeaderBlock, useSG } from "./shared";
import { skillLabels, type Skill } from "@/lib/types";

const labels: Record<string, string> = {
  strength: "Demonstrated strength",
  needs_confirmation: "Needs confirmation",
  possible_gap: "Possible gap",
  needs_practice: "Needs practice",
  untested: "Untested",
};
export default function KnowledgeProfile({
  items,
  lectureId,
  parentSessionId,
}: {
  items: any[];
  lectureId?: string;
  parentSessionId?: string;
}) {
  const { location, go, task, refresh, busy } = useSG();
  const [filter, setFilter] = useState("findings");
  const assessed = items.filter((item) => item.independentAttempts > 0).length;
  const visible = items.filter(
    (item) =>
      filter === "all" ||
      (filter === "findings" && item.state !== "untested") ||
      item.state === filter,
  );
  const topics = [
    ...new Map(
      items.map((item) => [
        item.concept_id,
        { id: item.concept_id, title: item.topicTitle || "Lecture topic" },
      ]),
    ).values(),
  ];
  const priority = {
    needs_practice: 0,
    possible_gap: 1,
    needs_confirmation: 2,
    strength: 3,
    untested: 4,
  };
  visible.sort(
    (a, b) =>
      priority[a.state as keyof typeof priority] -
      priority[b.state as keyof typeof priority],
  );
  async function practiseConcept(conceptId: string) {
    const result = await api("startPractice", {
      courseId: location.course,
      lectureId,
      conceptIds: [conceptId],
      parentSessionId,
      kind: "targeted",
      count: 3,
      difficulty: "auto",
    });
    await refresh();
    go({
      view: "practice",
      lecture: lectureId,
      concept: undefined,
      session: undefined,
      job: result.id,
    });
  }
  return (
    <section
      className="knowledge-profile"
      aria-label="Specific knowledge profile"
    >
      <SectionHeaderBlock>Your knowledge profile</SectionHeaderBlock>
      <p>
        {assessed} of {items.length} specific abilities have independent
        evidence. A short diagnostic samples the lecture; untested abilities
        remain listed. Earlier topic-level progress is preserved separately.
      </p>
      <div className="knowledge-filters" aria-label="Filter knowledge findings">
        {[
          ["findings", "Findings"],
          ...Object.entries(labels),
          ["all", "All abilities"],
        ].map(([state, label]) => (
          <Button
            key={state}
            aria-pressed={filter === state}
            onClick={() => setFilter(state)}
          >
            {label}{" "}
            <span>
              {state === "all"
                ? items.length
                : state === "findings"
                  ? items.filter((i) => i.state !== "untested").length
                  : items.filter((i) => i.state === state).length}
            </span>
          </Button>
        ))}
      </div>
      {!visible.length && (
        <p className="muted">
          No findings in this category yet. Try another filter or continue with
          a fresh diagnostic.
        </p>
      )}
      {topics.map((topic) => (
        <section className="knowledge-topic" key={topic.id}>
          <SectionHeaderBlock
            actions={
              <Button
                disabled={!!busy}
                onClick={() =>
                  task(
                    () => practiseConcept(topic.id),
                    "Preparing concept practice",
                  )
                }
              >
                Practise this concept
              </Button>
            }
          >
            {topic.title}
          </SectionHeaderBlock>
          <p className="caption">
            {
              items.filter(
                (item) =>
                  item.concept_id === topic.id && item.independentAttempts > 0,
              ).length
            }{" "}
            of {items.filter((item) => item.concept_id === topic.id).length}{" "}
            abilities assessed.{" "}
            {
              items.filter(
                (item) =>
                  item.concept_id === topic.id && item.state === "strength",
              ).length
            }{" "}
            demonstrated strengths. Untested abilities remain unassessed.
          </p>
          {visible
            .filter((item) => item.concept_id === topic.id)
            .map((item) => (
              <details className="knowledge-finding" key={item.id}>
                <summary>
                  <span>
                    <strong>{item.title}</strong>
                    <small>{skillLabels[item.skill as Skill]}</small>
                  </span>
                  <span className="knowledge-state" data-state={item.state}>
                    {labels[item.state]}
                  </span>
                </summary>
                <Markdown>{item.description}</Markdown>
                <p>{item.reason}</p>
                <table className="knowledge-levels">
                  <caption>
                    Recent independent checks by reasoning level
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Level</th>
                      <th scope="col">Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {item.reasoningLevels.map((level: any) => (
                      <tr key={level.level}>
                        <th scope="row">
                          {level.level === "easy"
                            ? "Foundation"
                            : level.level === "medium"
                              ? "Application"
                              : "Stretch"}
                        </th>
                        <td>
                          {level.attempted
                            ? `${level.successful} of ${level.attempted} successful`
                            : "Untested"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p>
                  <strong>Next check:</strong> {item.nextCheck}
                </p>
                <div className="actions wrap">
                  <Button
                    disabled={!!busy}
                    onClick={() =>
                      task(async () => {
                        const result = await api("startPractice", {
                          courseId: location.course,
                          lectureId,
                          conceptIds: [item.concept_id],
                          parentSessionId,
                          knowledgeIds: [item.id],
                          diagnosticVersion: 2,
                          count: 3,
                          mode: "learning",
                          kind: "targeted",
                          difficulty: "auto",
                        });
                        await refresh();
                        go({
                          view: "practice",
                          lecture: lectureId,
                          concept: undefined,
                          session: undefined,
                          job: result.id,
                        });
                      }, "Preparing focused questions for this ability")
                    }
                  >
                    Practise this ability
                  </Button>
                </div>
                <h3>Supporting evidence</h3>
                {!item.evidence.length ? (
                  <p>
                    No graded answer is linked to this specific ability yet.
                  </p>
                ) : (
                  item.evidence.slice(0, 4).map((e: any) => (
                    <div className="knowledge-evidence" key={e.attemptId}>
                      <Markdown>{e.prompt}</Markdown>
                      <div>
                        <strong>Your answer:</strong>
                        <Markdown>{e.answerDisplay || e.answer}</Markdown>
                      </div>
                      <p>
                        {e.independent
                          ? "Independent answer"
                          : e.assistance || "Assisted answer"}{" "}
                        with {Math.round(e.correctness * 100)}% rubric credit.{" "}
                        {e.difficulty.charAt(0).toUpperCase() +
                          e.difficulty.slice(1)}{" "}
                        question.
                      </p>
                      {e.feedback && <Markdown>{e.feedback}</Markdown>}
                      <small>{new Date(e.at).toLocaleString()}</small>{" "}
                      <Button
                        onClick={() =>
                          go({
                            view: "practice",
                            session: e.sessionId,
                            concept: undefined,
                            lecture: lectureId,
                          })
                        }
                      >
                        Open assessment
                      </Button>
                    </div>
                  ))
                )}
                <div className="citation-list">
                  {item.citations.map((citation: string, index: number) => (
                    <Markdown key={index}>{citation}</Markdown>
                  ))}
                </div>
              </details>
            ))}
        </section>
      ))}
    </section>
  );
}
