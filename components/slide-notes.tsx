"use client";
import { useEffect, useRef, useState } from "react";
import {
  BookmarkSimpleIcon,
  ChatCircleIcon,
  LightningIcon,
  StopIcon,
} from "@phosphor-icons/react";
import {
  api,
  Button,
  Empty,
  Field,
  InlineInfoBlock,
  IconButton,
  Loading,
  Markdown,
  SectionHeaderBlock,
  TitleBlock,
  useSG,
  writeSlideNotes,
} from "./shared";
import {
  LectureWorkflow,
  LecturePracticeButton,
  SavedLectureWork,
} from "./lecture-workflow";
import { bookmarkedLectures } from "@/lib/lecture-navigation";
import SlideNavigator from "./slide-navigator";

export default function SlideNotes({
  lectureId,
  conceptId,
}: {
  lectureId?: string;
  conceptId?: string;
}) {
  const { data, location, refresh, ask, go, task } = useSG();
  const [plan, setPlan] = useState<any>(null),
    [selected, setSelected] = useState<string[]>([]),
    [writing, setWriting] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [elapsed, setElapsed] = useState(0),
    [drafts, setDrafts] = useState<
      Record<string, { markdown: string; saved: boolean }>
    >({}),
    [passage, setPassage] = useState("");
  const controller = useRef<AbortController | null>(null);
  const scope = `${location.course}:${lectureId}:${conceptId || ""}`;
  const currentScope = useRef(scope);
  currentScope.current = scope;
  async function load(transcriptIds?: string[]) {
    const result = await api("slideNotes", {
      courseId: location.course,
      lectureId,
      conceptId,
      ...(transcriptIds ? { transcriptIds } : {}),
    });
    if (currentScope.current === scope) {
      setPlan(result);
      setSelected(result.transcriptIds);
    }
    return result;
  }
  useEffect(() => {
    let active = true;
    setPlan(null);
    setError("");
    setDrafts({});
    setPassage("");
    setWriting(false);
    setStatus("");
    setElapsed(0);
    if (lectureId)
      api("slideNotes", { courseId: location.course, lectureId, conceptId })
        .then((result) => {
          if (active) {
            setPlan(result);
            setSelected(result.transcriptIds);
          }
        })
        .catch((error) => {
          if (active) setError(String(error));
        });
    return () => {
      active = false;
      controller.current?.abort();
      controller.current = null;
    };
  }, [location.course, lectureId, conceptId]);
  async function generate(force = false) {
    const abort = new AbortController();
    controller.current = abort;
    setWriting(true);
    setError("");
    setDrafts({});
    setElapsed(0);
    setStatus("Reading the original slides…");
    try {
      await writeSlideNotes(
        {
          courseId: location.course!,
          lectureId: lectureId!,
          conceptId,
          transcriptIds: selected,
          force,
        },
        (event) => {
          if (controller.current !== abort) return;
          setElapsed(event.elapsedSeconds);
          if (event.type === "status") setStatus(event.text);
          if (event.type === "annotation")
            setDrafts((previous) => ({
              ...previous,
              [event.pageId]: { markdown: event.markdown, saved: event.saved },
            }));
        },
        abort.signal,
      );
      if (controller.current === abort) {
        await load(selected);
        if (controller.current !== abort) return;
        setDrafts({});
        setStatus("All selected slides are annotated.");
        await refresh();
      }
    } catch (error) {
      if (controller.current === abort) {
        setError(
          abort.signal.aborted
            ? "Stopped. Completed slide annotations are saved. Annotate again to resume."
            : String(error),
        );
        await load(selected).catch(() => {});
        if (controller.current === abort)
          setDrafts((previous) =>
            Object.fromEntries(
              Object.entries(previous).filter(([, draft]) => draft.saved),
            ),
          );
      }
    } finally {
      if (controller.current === abort) {
        controller.current = null;
        setWriting(false);
      }
    }
  }
  if (!lectureId)
    return (
      <Empty title="Choose a lecture">
        Open a lecture to read its original slides with annotations.
      </Empty>
    );
  if (!plan)
    return error ? (
      <p className="error" role="alert">
        {error}
      </p>
    ) : (
      <Loading>Loading original slides…</Loading>
    );
  const saved = plan.pages.filter(
    (page: any) => page.annotation || drafts[page.id]?.saved,
  ).length;
  const bookmarks = bookmarkedLectures(data, location.course);
  return (
    <div className="slide-notes">
      <SlideNavigator pages={plan.pages} />
      {!conceptId && <LectureWorkflow lectureId={lectureId} active="notes" />}
      {conceptId ? (
        <SectionHeaderBlock>Original slides and annotations</SectionHeaderBlock>
      ) : (
        <TitleBlock
          title={plan.lectureTitle}
          description={`Official lecture notes. ${plan.pages.length} original slides in page order.`}
          actions={
            <div className="actions wrap">
              <LecturePracticeButton lectureId={lectureId} />
              <IconButton
                label={
                  bookmarks.includes(lectureId)
                    ? "Remove lecture bookmark"
                    : "Bookmark lecture notes"
                }
                onClick={() =>
                  task(async () => {
                    await api("preference", {
                      key: `lectureBookmarks:${location.course}`,
                      value: bookmarks.includes(lectureId)
                        ? bookmarks.filter((id) => id !== lectureId)
                        : [...bookmarks, lectureId],
                    });
                    await refresh();
                  })
                }
              >
                <BookmarkSimpleIcon
                  weight={bookmarks.includes(lectureId) ? "fill" : "regular"}
                />
              </IconButton>
            </div>
          }
        />
      )}
      <p>
        The original slide comes first. Notes explain its role, connect it to
        the surrounding slides, and identify transcript remarks and
        supplementary explanations.
      </p>
      <div className="slide-notes-controls">
        <Field label="Transcripts to include (optional)">
          <select
            multiple
            value={selected}
            disabled={writing}
            onChange={(event) => {
              const ids = Array.from(
                event.target.selectedOptions,
                (option) => option.value,
              );
              setDrafts({});
              load(ids).catch((error) => setError(String(error)));
            }}
          >
            {plan.transcriptSources.map((source: any) => (
              <option key={source.id} value={source.id}>
                {source.name}
                {source.lecture_id !== lectureId
                  ? " (not assigned to this lecture)"
                  : ""}
              </option>
            ))}
          </select>
        </Field>
        <p className="caption">
          Select only transcripts that belong to this lecture. Clear the
          selection to use slides alone. This selection does not change
          source-library associations.
        </p>
        {!!selected.length && (
          <Button
            disabled={writing}
            onClick={() => {
              setDrafts({});
              load([]).catch((error) => setError(String(error)));
            }}
          >
            Use slides only
          </Button>
        )}
        {!selected.length && (
          <InlineInfoBlock>
            No transcript selected. Annotations will use the slides and clearly
            labeled supplementary explanations.
          </InlineInfoBlock>
        )}
        <div className="actions wrap">
          <Button
            primary
            disabled={writing || !plan.pages.length}
            onClick={() => generate()}
          >
            <LightningIcon />
            {saved ? "Annotate remaining slides" : "Annotate slides"}
          </Button>
          {saved === plan.pages.length && saved > 0 && (
            <Button disabled={writing} onClick={() => generate(true)}>
              Generate new annotations
            </Button>
          )}
          {writing && (
            <Button onClick={() => controller.current?.abort()}>
              <StopIcon />
              Stop generation
            </Button>
          )}
          {conceptId && (
            <Button
              onClick={() =>
                go({
                  view: "lecture-notes",
                  lecture: lectureId,
                  concept: undefined,
                })
              }
            >
              Open entire lecture
            </Button>
          )}
        </div>
        <p className="caption">
          {saved} of {plan.pages.length} slides annotated. Generation allows up
          to {plan.timeoutMinutes} minutes; completed batches are saved for
          reuse.
        </p>
        {!!status && (
          <p role="status" aria-live="polite">
            {status}
            {writing ? ` ${elapsed} seconds elapsed.` : ""}
          </p>
        )}
        {!!error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      {passage && (
        <div className="selection-toolbar">
          <span>Selected annotation</span>
          <Button
            onClick={() => {
              ask(
                `Explain how this passage relates to the slide and lecture concept:\n\n> ${passage}`,
              );
              setPassage("");
            }}
          >
            <ChatCircleIcon />
            Ask tutor
          </Button>
          <Button onClick={() => setPassage("")}>Dismiss</Button>
        </div>
      )}
      {!plan.pages.length && (
        <Empty title="No original slides linked">
          Import lecture slides or correct this concept’s source associations.
        </Empty>
      )}
      {plan.pages.map((page: any) => {
        const draft = drafts[page.id],
          content = draft?.markdown ?? page.annotation?.content;
        return (
          <article
            className="annotated-slide"
            key={page.id}
            id={`slide-${page.id}`}
            tabIndex={-1}
          >
            <SectionHeaderBlock>
              Slide {page.page}: {page.name}
            </SectionHeaderBlock>
            {page.image ? (
              <figure>
                <a
                  href={`/?course=${location.course}&view=sources&source=${page.source_id}&page=${page.page}`}
                >
                  <img
                    loading="lazy"
                    src={`/api/figure/${page.id}?course=${location.course}`}
                    alt={`Original slide ${page.page} from ${page.name}`}
                  />
                </a>
                <figcaption>
                  <a
                    href={`/?course=${location.course}&view=sources&source=${page.source_id}&page=${page.page}`}
                  >
                    Open original source at page {page.page}
                  </a>
                </figcaption>
              </figure>
            ) : (
              <details open>
                <summary>Original slide text</summary>
                <pre className="source-excerpt">{page.text}</pre>
              </details>
            )}
            <div
              className="slide-annotation"
              onMouseUp={() => {
                // Concept pages already provide selection-to-tutor and annotations.
                if (conceptId) return;
                const value = window.getSelection()?.toString().trim();
                if (value) setPassage(value.slice(0, 10000));
              }}
            >
              {content ? (
                <>
                  <p className="caption">
                    {draft && !draft.saved
                      ? "Annotation in progress"
                      : "Saved annotation"}
                  </p>
                  <Markdown draft={!!draft && !draft.saved}>{content}</Markdown>
                </>
              ) : (
                <p className="muted">
                  Annotations have not been generated for this slide yet.
                </p>
              )}
            </div>
          </article>
        );
      })}
      {!conceptId && (
        <>
          <SectionHeaderBlock>Practice this lecture</SectionHeaderBlock>
          <p>
            Start a short adaptive check of the lecture's main concepts, with
            clarifying questions where useful. Pause at any question, then
            practise specific concepts or try a random mix.
          </p>
          <LecturePracticeButton lectureId={lectureId} />
          <SavedLectureWork lectureId={lectureId} />
        </>
      )}
    </div>
  );
}
