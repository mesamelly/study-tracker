"use client";
import {
  api,
  Button,
  Empty,
  Field,
  InlineInfoBlock,
  Markdown,
  SectionHeaderBlock,
  StatusLabel,
  TitleBlock,
  useSG,
  dateLabel,
} from "./shared";
import { skillLabels, type Skill } from "@/lib/types";
export function studyQueue(data: ReturnType<typeof useSG>["data"]) {
  const course = data.courses[0];
  return data.concepts
    .map((c) => {
      const due = data.reviews.find((r) => r.concept_id === c.id);
      const central = data.edges.filter(
        (e) => e.from_id === c.id && e.type === "Prerequisite of",
      ).length;
      const gaps = c.mastery.skills.filter(
        (s) => s.estimate === null || s.independentAttempts < 2,
      ).length;
      const mistakes = data.misconceptions.filter(
        (m) =>
          m.concept_id === c.id &&
          !["Resolved", "Withdrawn"].includes(m.status),
      ).length;
      const review = due && new Date(due.next_review) < new Date();
      const score =
        mistakes * 8 +
        central * 2 +
        gaps * 2 +
        (review ? 10 : 0) +
        (c.mastery.estimate === null ? 8 : (100 - c.mastery.estimate) / 10);
      return {
        concept: c,
        score,
        reason: mistakes
          ? `${mistakes} unresolved mistake${mistakes > 1 ? "s" : ""}`
          : review
            ? "Delayed reassessment due"
            : c.mastery.estimate === null
              ? "No assessment evidence"
              : gaps
                ? `${gaps} skill dimensions need more evidence`
                : "Strengthen independent performance",
      };
    })
    .sort((a, b) => b.score - a.score);
}
export default function Progress() {
  const { data, location, go, task, refresh, openModal } = useSG();
  const assessed = data.concepts.filter((c) => c.mastery.estimate !== null);
  const mastered = data.concepts.filter((c) =>
    ["Mastered", "Retained"].includes(c.mastery.state),
  );
  const retained = data.concepts.filter((c) => c.mastery.state === "Retained");
  const due = data.reviews.filter((r) => new Date(r.next_review) < new Date());
  const independent = data.attempts.filter(
    (a) => !a.hints && !a.solution_viewed,
  );
  const total = independent.reduce((s, a) => s + JSON.parse(a.grade).total, 0);
  const earned = independent.reduce((s, a) => s + JSON.parse(a.grade).score, 0);
  const queue = studyQueue(data);
  const points = data.history
    .map((h, i) => {
      const s = JSON.parse(h.snapshot);
      return {
        x: 30 + (i / Math.max(1, data.history.length - 1)) * 580,
        y: 160 - (s.estimate || 0) * 1.3,
        date: h.created_at,
        estimate: s.estimate,
      };
    })
    .filter((p) => p.estimate !== null);
  return (
    <>
      <TitleBlock
        title="Your learning, with evidence"
        description="What you know, what needs practice, and where to go next."
        actions={
          <Button onClick={() => openModal("mastery")}>Mastery settings</Button>
        }
      />
      <div className="metrics">
        {[
          [data.concepts.length, "Total concepts"],
          [
            `${assessed.length} / ${data.concepts.length}`,
            "Assessment coverage",
          ],
          [mastered.length, "Mastered"],
          [retained.length, "Retention confirmed"],
          [data.attempts.length, "Questions attempted"],
          [due.length, "Reviews due"],
        ].map(([value, label]) => (
          <div className="metric" key={label}>
            <strong>{value}</strong>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <InlineInfoBlock>
        Coverage measures how much of the course has been assessed. Mastery
        requires multiple independent demonstrations across applicable skills.{" "}
        {total
          ? `Independent answer accuracy: ${Math.round((100 * earned) / total)}% across ${independent.length} submitted questions.`
          : "Independent answer accuracy is not available until you attempt questions."}{" "}
        Equal concept weights are used by default.
      </InlineInfoBlock>
      <SectionHeaderBlock>What should I study next?</SectionHeaderBlock>
      {queue.length ? (
        <div className="study-queue">
          {queue.slice(0, 8).map(({ concept: c, reason }) => (
            <div className="queue-row" key={c.id}>
              <button
                onClick={() =>
                  go({ view: "concept", concept: c.id, lecture: c.lecture_id })
                }
              >
                <strong>{c.title}</strong>
                <small>{reason}</small>
              </button>
              <Button
                onClick={() =>
                  go({ view: "practice", concept: c.id, session: undefined })
                }
              >
                Practise
              </Button>
            </div>
          ))}
        </div>
      ) : (
        <Empty title="Build your course inventory">
          Add concepts to receive an evidence-based study queue.
        </Empty>
      )}
      <SectionHeaderBlock>Skills across assessed concepts</SectionHeaderBlock>
      <div className="skill-list">
        {Object.entries(skillLabels).map(([skill, label]) => {
          const applicable = data.concepts.filter((c) =>
            c.mastery.skills.some((s) => s.skill === skill),
          );
          const scores = applicable.flatMap((c) =>
            c.mastery.skills.filter(
              (s) => s.skill === skill && s.estimate !== null,
            ),
          );
          const avg = scores.length
            ? scores.reduce((s, x) => s + x.estimate!, 0) / scores.length
            : null;
          return (
            <div key={skill}>
              <div>
                <strong>{label}</strong>
                <span>
                  {avg === null ? "Not assessed" : `${Math.round(avg)} / 100`}
                </span>
              </div>
              <progress value={avg || 0} max={100} aria-label={label} />
              <small>
                {scores.length} of {applicable.length} applicable concepts
                assessed
              </small>
            </div>
          );
        })}
      </div>
      <SectionHeaderBlock>Coverage by lecture</SectionHeaderBlock>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Lecture</th>
              <th>Assessed</th>
              <th>Mastered</th>
            </tr>
          </thead>
          <tbody>
            {data.lectures.map((l) => {
              const cc = data.concepts.filter((c) => c.lecture_id === l.id);
              return (
                <tr key={l.id}>
                  <td>
                    <button
                      onClick={() =>
                        go({
                          view: "lecture",
                          lecture: l.id,
                          concept: undefined,
                        })
                      }
                    >
                      {l.title}
                    </button>
                  </td>
                  <td>
                    {cc.filter((c) => c.mastery.estimate !== null).length} /{" "}
                    {cc.length}
                  </td>
                  <td>
                    {
                      cc.filter((c) =>
                        ["Mastered", "Retained"].includes(c.mastery.state),
                      ).length
                    }
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <SectionHeaderBlock>Assessment history</SectionHeaderBlock>
      {points.length > 1 ? (
        <figure className="history-chart">
          <svg
            viewBox="0 0 640 190"
            role="img"
            aria-label="Evidence estimate after each concept assessment. Vertical scale zero to one hundred."
          >
            <line x1="30" y1="30" x2="30" y2="160" stroke="var(--sg-border)" />
            <line
              x1="30"
              y1="160"
              x2="620"
              y2="160"
              stroke="var(--sg-border)"
            />
            <text x="0" y="35" fill="var(--sg-muted)" fontSize="12">
              100
            </text>
            <text x="10" y="164" fill="var(--sg-muted)" fontSize="12">
              0
            </text>
            <polyline
              points={points.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke="var(--sg-series-1)"
              strokeWidth="2"
            />
            {points.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r="3" fill="var(--sg-series-1)">
                <title>
                  {dateLabel(p.date)}: {Math.round(p.estimate)}
                </title>
              </circle>
            ))}
          </svg>
          <figcaption>
            Per-concept evidence estimates after assessment events. Different
            points may describe different concepts.
          </figcaption>
        </figure>
      ) : (
        <p className="muted">
          Assessment history will appear after multiple assessment events.
        </p>
      )}
      <SectionHeaderBlock>Misconception journal</SectionHeaderBlock>
      {data.misconceptions.length ? (
        data.misconceptions.map((m) => (
          <article className="mistake" key={m.id}>
            <div className="title-row">
              <h3>
                <Markdown inline>{m.description}</Markdown>
              </h3>
              <span>{m.status}</span>
            </div>
            <p>{data.concepts.find((c) => c.id === m.concept_id)?.title}</p>
            <small>
              {m.category}, {m.occurrences} occurrence
              {m.occurrences > 1 ? "s" : ""}
            </small>
            <p>{m.remediation}</p>
            <div className="actions">
              {m.status === "Identified" && (
                <Button
                  onClick={() =>
                    task(async () => {
                      await api("addressMisconception", {
                        courseId: location.course,
                        misconceptionId: m.id,
                      });
                      await refresh();
                    })
                  }
                >
                  Mark remediation addressed
                </Button>
              )}
              <Button
                onClick={() =>
                  go({
                    view: "practice",
                    concept: m.concept_id,
                    session: undefined,
                  })
                }
              >
                Retest with a fresh question
              </Button>
            </div>
            <p className="caption">
              A fresh, correct independent retest is required for resolution.
            </p>
          </article>
        ))
      ) : (
        <p className="muted">
          No evidence-supported misconceptions recorded. Errors from future
          assessments will appear here.
        </p>
      )}
      <SectionHeaderBlock>Concept evidence</SectionHeaderBlock>
      {data.concepts.map((c) => (
        <button
          key={c.id}
          className="list-row"
          onClick={() =>
            go({ view: "concept", concept: c.id, lecture: c.lecture_id })
          }
        >
          <span>{c.title}</span>
          <StatusLabel state={c.mastery.state} />
        </button>
      ))}
    </>
  );
}
