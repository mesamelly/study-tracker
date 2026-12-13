"use client";
import { useEffect, useState } from "react";
import {
  api,
  Button,
  InlineInfoBlock,
  Loading,
  SectionHeaderBlock,
  useSG,
} from "./shared";

export function PracticePreparation({
  jobId,
  next = false,
  remaining = false,
}: {
  jobId: string;
  next?: boolean;
  remaining?: boolean;
}) {
  const { location, go, refresh, task } = useSG();
  const [job, setJob] = useState<any>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    const load = () =>
      api("practiceJob", { courseId: location.course, jobId })
        .then((result) => {
          if (!active) return;
          setJob(result);
          setError("");
          if (!next && result.sessionId) {
            void refresh();
            go({ session: result.sessionId, job: undefined }, true);
          }
        })
        .catch((e) => {
          if (active) setError(String(e));
        });
    void load();
    const timer = setInterval(load, 2000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [location.course, jobId, next]);
  const change = (action: string) =>
    task(async () => {
      setJob(await api(action, { courseId: location.course, jobId }));
    });
  return (
    <section
      className="practice-preparation"
      aria-label={
        remaining
          ? "Remaining questions"
          : next
            ? "Your next set"
            : "Question preparation"
      }
    >
      <SectionHeaderBlock>
        {remaining
          ? "Preparing the remaining questions"
          : next
            ? "Your next set"
            : "Preparing your questions"}
      </SectionHeaderBlock>
      {!job ? (
        <Loading>Checking saved preparation…</Loading>
      ) : (
        <>
          <p role="status">
            {job.stage}. {job.completed} of {job.total} questions ready.
          </p>
          <progress
            aria-label="Reviewed questions ready"
            value={job.completed}
            max={job.total}
          />
          {next && !remaining && (
            <p className="caption">
              {job.kind === "random"
                ? "This set mixes lecture concepts independently of weakness ranking."
                : "Your completed answers guide this set, with focused checks and coverage of other topics."}{" "}
              Your results and solutions remain available below.
            </p>
          )}
          {job.error && <InlineInfoBlock>{job.error}</InlineInfoBlock>}
          <div className="actions wrap">
            {next && !remaining && job.sessionId && job.status === "ready" && (
              <Button
                primary
                onClick={() => {
                  void refresh();
                  go({
                    view: "practice",
                    session: job.sessionId,
                    job: undefined,
                  });
                }}
              >
                Start next set
              </Button>
            )}
            {["error", "paused"].includes(job.status) && (
              <Button primary onClick={() => change("resumePracticeJob")}>
                Resume preparation
              </Button>
            )}
            {["queued", "running"].includes(job.status) && (
              <Button onClick={() => change("pausePracticeJob")}>
                Pause preparation
              </Button>
            )}
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}

export function AutomaticPractice({
  sessionId,
  jobId,
}: {
  sessionId: string;
  jobId?: string;
}) {
  const { data, location, task, refresh } = useSG();
  const [current, setCurrent] = useState(jobId);
  const savedPreference =
    data.preferences[`automaticPractice:${location.course}`];
  const [enabled, setEnabled] = useState(savedPreference !== false);
  useEffect(
    () => setEnabled(savedPreference !== false),
    [savedPreference, location.course],
  );
  useEffect(() => setCurrent(jobId), [sessionId, jobId]);
  return (
    <>
      <label className="automatic-practice-toggle">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            const value = e.target.checked;
            setEnabled(value);
            void task(async () => {
              try {
                const result = await api("automaticPractice", {
                  courseId: location.course,
                  sessionId,
                  enabled: value,
                });
                if (result?.id) setCurrent(result.id);
                await refresh();
              } catch (error) {
                setEnabled(!value);
                throw error;
              }
            });
          }}
        />
        Prepare my next set automatically
      </label>
      {current && <PracticePreparation jobId={current} next />}
    </>
  );
}
