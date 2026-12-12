"use client";
import { useEffect, useRef, useState } from "react";
import {
  ChatCircleIcon,
  PlusIcon,
  PaperPlaneTiltIcon,
  StopIcon,
  CopyIcon,
  FloppyDiskIcon,
  ArrowsOutSimpleIcon,
  XIcon,
  MagnifyingGlassIcon,
  LightbulbIcon,
} from "@phosphor-icons/react";
import {
  api,
  Button,
  IconButton,
  Markdown,
  PanelHeaderBlock,
  useSG,
  Loading,
} from "./shared";
import type { Message } from "@/lib/types";
export default function Tutor({
  onCollapse,
  onExpand,
  expanded,
  queuedAsk,
  clearAsk,
}: {
  onCollapse: () => void;
  onExpand: () => void;
  expanded: boolean;
  queuedAsk: { text: string; threadId?: string } | null;
  clearAsk: () => void;
}) {
  const { data, location, go, refresh, setNotice, task } = useSG();
  const [thread, setThread] = useState<string | undefined>(location.thread),
    [messages, setMessages] = useState<Message[]>([]),
    [draft, setDraft] = useState(""),
    [search, setSearch] = useState(""),
    [showThreadSearch, setShowThreadSearch] = useState(false),
    [showPrompts, setShowPrompts] = useState(false),
    [streaming, setStreaming] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState(""),
    [nearBottom, setNearBottom] = useState(true),
    [pendingNew, setPendingNew] = useState(false);
  const abort = useRef<AbortController | null>(null),
    list = useRef<HTMLDivElement>(null),
    composerInput = useRef<HTMLTextAreaElement>(null),
    draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestDraft = useRef("");
  const concept = data.concepts.find((c) => c.id === location.concept);
  const lecture = data.lectures.find((l) => l.id === location.lecture);
  const course = data.courses.find((c) => c.id === location.course);
  const scopeKey = `${location.course}:${location.concept || location.lecture || ""}`;
  useEffect(() => {
    abort.current?.abort();
    setStreaming(false);
    setError("");
    setMessages([]);
    setDraft("");
    setThread(undefined);
    setPendingNew(false);
    const chosen =
      data.conversations.find((c) => location.thread === c.id) ||
      data.conversations.find((c) =>
        concept
          ? c.concept_id === concept.id
          : lecture
            ? c.lecture_id === lecture.id
            : !c.concept_id && !c.lecture_id,
      );
    if (chosen) setThread(chosen.id);
  }, [scopeKey]);
  useEffect(() => {
    if (
      location.thread &&
      data.conversations.some((c) => c.id === location.thread)
    )
      setThread(location.thread);
  }, [location.thread]);
  useEffect(() => {
    setError("");
    setMessages([]);
    const stored = thread ? data.preferences[`draft:${thread}`] || "" : "";
    setDraft(stored);
    latestDraft.current = stored;
    if (thread)
      api<Message[]>("messages", {
        courseId: location.course,
        conversationId: thread,
      })
        .then(setMessages)
        .catch((e) => setError(String(e)));
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    };
  }, [thread]);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    const input = composerInput.current;
    if (!input) return;
    const resize = () => {
      input.style.height = "auto";
      input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
    };
    resize();
    let width = input.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const nextWidth = input.getBoundingClientRect().width;
      if (nextWidth !== width) {
        width = nextWidth;
        resize();
      }
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [draft, expanded]);
  useEffect(() => {
    if (queuedAsk && (!queuedAsk.threadId || queuedAsk.threadId === thread)) {
      setDraft(queuedAsk.text);
      latestDraft.current = queuedAsk.text;
      clearAsk();
    }
  }, [queuedAsk, thread]);
  useEffect(() => {
    if (nearBottom)
      list.current?.scrollTo({
        top: list.current.scrollHeight,
        behavior: "instant",
      });
  }, [messages, status]);
  function updateDraft(value: string) {
    setDraft(value);
    latestDraft.current = value;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    if (thread)
      draftTimer.current = setTimeout(
        () =>
          api("preference", { key: `draft:${thread}`, value }).catch(() => {}),
        500,
      );
  }
  async function newThread() {
    if (!course) return;
    abort.current?.abort();
    const result = await api("createConversation", {
      courseId: course.id,
      conceptId: concept?.id,
      lectureId: !concept ? lecture?.id : undefined,
    });
    setThread(result.id);
    setPendingNew(true);
    await refresh();
    return result.id as string;
  }
  async function send(text = draft) {
    if (!course || !text.trim() || streaming) return;
    setError("");
    setStreaming(true);
    setStatus("Retrieving relevant course context…");
    setNearBottom(true);
    let cid = thread;
    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      content: text,
      status: "complete",
      created_at: new Date().toISOString(),
    };
    const assistantId = crypto.randomUUID();
    try {
      if (!cid) cid = await newThread();
      if (!cid) throw new Error("Select a course first.");
      setMessages((previous) => [
        ...previous,
        userMessage,
        {
          id: assistantId,
          role: "assistant",
          content: "",
          status: "streaming",
          created_at: new Date().toISOString(),
        },
      ]);
      setDraft("");
      latestDraft.current = "";
      if (draftTimer.current) clearTimeout(draftTimer.current);
      await api("preference", { key: `draft:${cid}`, value: "" });
      const controller = new AbortController();
      abort.current = controller;
      const response = await fetch("/api/tutor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          conversationId: cid,
          text,
        }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const err = await response.json();
        throw new Error(err.error);
      }
      const reader = response.body!.getReader(),
        decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";
        for (const line of lines) {
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === "text")
            setMessages((previous) =>
              previous.map((m) =>
                m.id === assistantId ? { ...m, content: event.text } : m,
              ),
            );
          if (event.type === "status") setStatus(event.text);
          if (event.type === "error") setError(event.error);
        }
      }
    } catch (e) {
      setError(
        e instanceof Error && e.name === "AbortError"
          ? "Response stopped. Your conversation is saved."
          : String(e),
      );
    } finally {
      setStreaming(false);
      setStatus("");
      abort.current = null;
      if (cid)
        try {
          setMessages(
            await api("messages", { courseId: course.id, conversationId: cid }),
          );
          await refresh();
        } catch {}
    }
  }
  const threads = data.conversations.filter((c) =>
    c.title.toLowerCase().includes(search.toLowerCase()),
  );
  const selectedThread = data.conversations.find((c) => c.id === thread);
  const threadConcept = selectedThread?.concept_id || concept?.id;
  return (
    <aside
      className={`tutor ${expanded ? "expanded" : ""}`}
      aria-label="AI tutor"
    >
      <PanelHeaderBlock
        actions={
          <div className="actions">
            <IconButton
              label={
                expanded ? "Restore conversation width" : "Expand conversation"
              }
              onClick={onExpand}
            >
              <ArrowsOutSimpleIcon />
            </IconButton>
            <IconButton label="Collapse AI tutor" onClick={onCollapse}>
              <XIcon />
            </IconButton>
          </div>
        }
      >
        <ChatCircleIcon />
        AI tutor
      </PanelHeaderBlock>
      <div className="tutor-context">
        <strong title={concept?.title || lecture?.title || course?.title}>
          {concept?.title ||
            lecture?.title ||
            course?.title ||
            "Choose a course"}
        </strong>
        <span title={course?.title}>
          {course?.code} {course?.semester}
        </span>
        {selectedThread?.kind === "assessment" && (
          <span className="sr-only">
            Solution discussion saved with this question
          </span>
        )}
      </div>
      <div className="thread-controls">
        <label className="sr-only" htmlFor="thread-select">
          Conversation thread
        </label>
        <select
          id="thread-select"
          disabled={streaming}
          value={thread || ""}
          onChange={(e) => {
            setThread(e.target.value || undefined);
            go({ thread: e.target.value || undefined });
            setPendingNew(false);
          }}
        >
          <option value="">Start a conversation</option>
          {threads.map((t) => (
            <option value={t.id} key={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <IconButton
          disabled={!course || streaming}
          label="New conversation"
          onClick={() => newThread().catch((e) => setError(String(e)))}
        >
          <PlusIcon />
        </IconButton>
        <IconButton
          label="Search conversations"
          aria-expanded={showThreadSearch}
          aria-controls={showThreadSearch ? "tutor-thread-search" : undefined}
          onClick={() => {
            setShowThreadSearch(!showThreadSearch);
            if (showThreadSearch) setSearch("");
          }}
        >
          <MagnifyingGlassIcon />
        </IconButton>
      </div>
      {showThreadSearch && (
        <div className="thread-search" id="tutor-thread-search">
          <MagnifyingGlassIcon size={16} />
          <input
            autoFocus
            aria-label="Filter conversation threads"
            placeholder="Find a conversation"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      )}
      <div
        className="messages"
        ref={list}
        onScroll={() => {
          const el = list.current!;
          setNearBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
        }}
      >
        {!messages.length && !streaming && (
          <div className="tutor-empty">
            <ChatCircleIcon size={30} />
            <h3>Make the connections.</h3>
            <p>
              Ask why an equation holds, work through a derivation, or untangle
              a difficult idea.
            </p>
            <p className="muted">
              The tutor uses your selected course, original materials, and
              assessment evidence.
            </p>
            {!data.provider.ready && (
              <div className="error">{data.provider.detail}</div>
            )}
          </div>
        )}
        {messages.map((m) => (
          <article key={m.id} className={`message ${m.role}`}>
            <div className="message-label">
              {m.role === "user" ? "You" : "StudyGraph tutor"}
            </div>
            {m.content ? (
              <Markdown>{m.content}</Markdown>
            ) : streaming ? (
              <Loading>Thinking…</Loading>
            ) : (
              <p className="muted">No response content.</p>
            )}
            {m.status !== "complete" &&
              (!streaming || m.status !== "streaming") && (
                <small className="warning-text">
                  {m.status === "interrupted"
                    ? "Interrupted response"
                    : m.status === "error"
                      ? "Response encountered an error"
                      : "Response in progress when the app closed"}
                </small>
              )}
            {m.role === "assistant" && m.content && (
              <div className="message-actions">
                <Button
                  onClick={() => {
                    navigator.clipboard
                      .writeText(m.content)
                      .then(() => setNotice("Explanation copied."));
                  }}
                >
                  <CopyIcon size={15} />
                  Copy
                </Button>
                <Button
                  disabled={!threadConcept}
                  onClick={() =>
                    task(async () => {
                      await api("saveNote", {
                        courseId: course?.id,
                        conceptId: threadConcept,
                        content: m.content,
                        kind: "explanation",
                      });
                      setNotice("Explanation saved to concept notes.");
                    })
                  }
                >
                  <FloppyDiskIcon size={15} />
                  Save to concept
                </Button>
              </div>
            )}
          </article>
        ))}
      </div>
      {!nearBottom && streaming && (
        <Button
          className="latest-button"
          onClick={() => {
            setNearBottom(true);
            list.current?.scrollTo({ top: list.current.scrollHeight });
          }}
        >
          Jump to latest
        </Button>
      )}
      {error && (
        <div className="error tutor-error" role="alert">
          {error}
        </div>
      )}
      <div className="tutor-bottom">
        {showPrompts && (
          <div className="quick-actions" id="tutor-prompts">
            {[
              "Explain simply",
              "Derive step by step",
              "Worked example",
              "Ask me a question",
            ].map((label) => (
              <button
                key={label}
                disabled={!course || streaming}
                onClick={() => {
                  updateDraft(`${label}${concept ? `: ${concept.title}` : ""}`);
                  setShowPrompts(false);
                  composerInput.current?.focus();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label className="sr-only" htmlFor="tutor-draft">
            Ask your tutor
          </label>
          <textarea
            id="tutor-draft"
            ref={composerInput}
            placeholder="Ask your tutor…"
            rows={1}
            value={draft}
            disabled={!course}
            onChange={(e) => updateDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="composer-actions">
            <IconButton
              label="Suggested prompts"
              aria-expanded={showPrompts}
              aria-controls={showPrompts ? "tutor-prompts" : undefined}
              onClick={() => setShowPrompts(!showPrompts)}
              type="button"
            >
              <LightbulbIcon />
            </IconButton>
            {streaming ? (
              <IconButton
                label="Stop response"
                type="button"
                onClick={() => abort.current?.abort()}
              >
                <StopIcon weight="fill" />
              </IconButton>
            ) : (
              <IconButton
                label="Send question"
                disabled={!draft.trim() || !course}
                type="submit"
              >
                <PaperPlaneTiltIcon />
              </IconButton>
            )}
          </div>
        </form>
        <div
          className={streaming ? "tutor-status" : "sr-only"}
          role="status"
          aria-live="polite"
        >
          {streaming
            ? status
            : "Responses and conversations are saved locally."}
        </div>
      </div>
    </aside>
  );
}
