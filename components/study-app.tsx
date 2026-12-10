"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  BookOpenIcon,
  FolderIcon,
  FolderOpenIcon,
  GraphIcon,
  ChartBarIcon,
  ExamIcon,
  FilesIcon,
  PlusIcon,
  MagnifyingGlassIcon,
  SunIcon,
  MoonIcon,
  DesktopIcon,
  GearIcon,
  CaretRightIcon,
  CaretDownIcon,
  SidebarSimpleIcon,
  ChatCircleIcon,
  BookmarkSimpleIcon,
  HouseIcon,
  UploadSimpleIcon,
  LightningIcon,
  DotsThreeIcon,
  ArrowSquareOutIcon,
  XIcon,
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  ClockCounterClockwiseIcon,
} from "@phosphor-icons/react";
import type { Course, Snapshot } from "@/lib/types";
import {
  api,
  Button,
  Empty,
  IconButton,
  Loading,
  PanelHeaderBlock,
  SectionHeaderBlock,
  SGContext,
  StatusLabel,
  TitleBlock,
  Markdown,
  type Location,
  dateLabel,
} from "./shared";
import Lesson from "./lesson";
import SlideNotes from "./slide-notes";
import Tutor from "./tutor";
import Sources from "./sources";
import Practice from "./practice";
import Progress, { studyQueue } from "./progress";
import ConceptGraph from "./graph";
import AppModal from "./modals";
const empty: Snapshot = {
  courses: [],
  lectures: [],
  concepts: [],
  sources: [],
  edges: [],
  conversations: [],
  sessions: [],
  misconceptions: [],
  reviews: [],
  attempts: [],
  history: [],
  preferences: {},
  provider: { name: "codex", ready: false, detail: "" },
};
function parseLocation(): Location {
  const p = new URLSearchParams(window.location.search);
  return {
    view: p.get("view") || "home",
    ...Object.fromEntries([...p.entries()].filter(([key]) => key !== "view")),
  };
}
export default function StudyApp() {
  const [data, setData] = useState<Snapshot>(empty),
    [location, setLocation] = useState<Location>({ view: "home" }),
    [loaded, setLoaded] = useState(false),
    [busy, setBusy] = useState(""),
    [notice, setNotice] = useState(""),
    [modal, setModal] = useState<{ kind: string; entity?: any } | null>(null),
    [theme, setTheme] = useState("system"),
    [left, setLeft] = useState(true),
    [right, setRight] = useState(true),
    [leftWidth, setLeftWidth] = useState(260),
    [rightWidth, setRightWidth] = useState(360),
    [expandedChat, setExpandedChat] = useState(false),
    [expansion, setExpansion] = useState<Record<string, boolean>>({}),
    [treeSearch, setTreeSearch] = useState(""),
    [queuedAsk, setQueuedAsk] = useState<{
      text: string;
      threadId?: string;
    } | null>(null),
    [archived, setArchived] = useState(false),
    [courseMenu, setCourseMenu] = useState<string | null>(null),
    [trees, setTrees] = useState<
      Record<
        string,
        { lectures: Snapshot["lectures"]; concepts: Snapshot["concepts"] }
      >
    >({});
  const current = useRef(location),
    conceptAliases = useRef<{ id: string; target_id: string }[]>([]),
    requestId = useRef(0),
    prefsTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  current.current = location;
  const refresh = useCallback(async () => {
    const n = ++requestId.current;
    const snapshot = await api<Snapshot>("snapshot", {
      courseId: current.current.course,
    });
    if (n === requestId.current) {
      conceptAliases.current = snapshot.conceptAliases || [];
      const alias = conceptAliases.current.find(
        (item) => item.id === current.current.concept,
      );
      if (alias) {
        const next = { ...current.current, concept: alias.target_id };
        current.current = next;
        setLocation(next);
        const query = new URLSearchParams();
        for (const [key, value] of Object.entries(next))
          if (value) query.set(key, value);
        window.history.replaceState({}, "", `/?${query}`);
      }
      setData(snapshot);
      if (current.current.course)
        setTrees((previous) => ({
          ...previous,
          [current.current.course!]: {
            lectures: snapshot.lectures,
            concepts: snapshot.concepts,
          },
        }));
    }
  }, []);
  const go = useCallback((updates: Partial<Location>, replace = false) => {
    const previous = current.current;
    let next = { ...previous, ...updates };
    if (updates.course && updates.course !== previous.course) {
      next = {
        view: updates.view || "course",
        course: updates.course,
        ...updates,
      };
      setExpandedChat(false);
    }
    if (updates.view && updates.view !== previous.view) {
      if (updates.view !== "sources") {
        next.source = undefined;
        next.page = undefined;
      }
      if (updates.view !== "practice") next.session = undefined;
    }
    if (next.view === "home") next = { view: "home" };
    const alias = conceptAliases.current.find(
      (item) => item.id === next.concept,
    );
    if (alias) next.concept = alias.target_id;
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(next))
      if (value) query.set(key, value);
    window.history[replace ? "replaceState" : "pushState"](
      {},
      "",
      `/?${query}`,
    );
    current.current = next;
    setLocation(next);
    api("preference", { key: "navigation", value: next }).catch(() => {});
    if (next.concept) {
      api("preference", {
        key: `recent:${next.course}`,
        value: { concept: next.concept, at: new Date().toISOString() },
      }).catch(() => {});
    }
    if (window.innerWidth < 1024) {
      setLeft(false);
      setRight(false);
    }
  }, []);
  async function task<T>(fn: () => Promise<T>, message = "Working…") {
    setBusy(message);
    try {
      return await fn();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
      return undefined;
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    let alive = true;
    async function init() {
      try {
        const initial = await api<Snapshot>("snapshot");
        if (!alive) return;
        const params = parseLocation();
        const saved = initial.preferences.navigation;
        const loc = window.location.search ? params : saved || params;
        current.current = loc;
        setLocation(loc);
        const layout = initial.preferences.layout || {};
        setLeft(window.innerWidth >= 1024 ? (layout.left ?? true) : false);
        setRight(window.innerWidth >= 1280 ? (layout.right ?? true) : false);
        setLeftWidth(layout.leftWidth || 260);
        setRightWidth(layout.rightWidth || 360);
        setExpansion(layout.expansion || {});
        setTheme(localStorage.getItem("sg-theme") || "system");
        await refresh();
        setLoaded(true);
      } catch (e) {
        setNotice(String(e));
        setLoaded(true);
      }
    }
    init();
    const pop = () => {
      const loc = parseLocation();
      current.current = loc;
      setLocation(loc);
    };
    window.addEventListener("popstate", pop);
    const keyboard = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setModal({ kind: "search" });
      }
      if (e.key === "Escape") {
        setLeft(window.innerWidth >= 1024);
        setRight(window.innerWidth >= 1280);
      }
    };
    window.addEventListener("keydown", keyboard);
    const open = (e: Event) => setModal((e as CustomEvent).detail);
    window.addEventListener("sg-modal", open);
    return () => {
      alive = false;
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", keyboard);
      window.removeEventListener("sg-modal", open);
    };
  }, []);
  useEffect(() => {
    if (loaded) refresh().catch((e) => setNotice(String(e)));
  }, [location.course]);
  useEffect(() => {
    if (!loaded) return;
    if (prefsTimer.current) clearTimeout(prefsTimer.current);
    prefsTimer.current = setTimeout(
      () =>
        api("preference", {
          key: "layout",
          value: { left, right, leftWidth, rightWidth, expansion },
        }).catch(() => {}),
      400,
    );
    return () => {
      if (prefsTimer.current) clearTimeout(prefsTimer.current);
    };
  }, [left, right, leftWidth, rightWidth, expansion]);
  useEffect(() => {
    if (!loaded) return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    };
    apply();
    localStorage.setItem("sg-theme", theme);
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme, loaded]);
  function resize(side: "left" | "right", event: React.PointerEvent) {
    event.preventDefault();
    const start = event.clientX,
      initial = side === "left" ? leftWidth : rightWidth;
    const move = (e: PointerEvent) => {
      const value = initial + (e.clientX - start) * (side === "left" ? 1 : -1);
      if (side === "left") setLeftWidth(Math.max(220, Math.min(340, value)));
      else setRightWidth(Math.max(300, Math.min(480, value)));
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
  }
  const course = data.courses.find((c) => c.id === location.course);
  const activeConcept = data.concepts.find((c) => c.id === location.concept);
  const activeLecture = data.lectures.find((l) => l.id === location.lecture);
  const showWorkspace = location.view !== "home";
  const openModal = (kind: string, entity?: any) => setModal({ kind, entity });
  const toggle = (key: string) =>
    setExpansion((s) => ({ ...s, [key]: !s[key] }));
  const ask = (text: string, threadId?: string) => {
    setRight(true);
    setQueuedAsk({ text, threadId });
  };
  async function download(format: "json" | "markdown") {
    const result = await api("export", { courseId: course?.id, format });
    const blob = new Blob(
      [format === "json" ? JSON.stringify(result, null, 2) : result],
      { type: format === "json" ? "application/json" : "text/markdown" },
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${course?.code || "course"}-${format === "json" ? "export.json" : "study-progress.md"}`;
    link.click();
    URL.revokeObjectURL(link.href);
  }
  const context = {
    data,
    location,
    go,
    refresh,
    task,
    busy,
    setNotice,
    ask,
    openModal,
  };
  return (
    <SGContext.Provider value={context}>
      <div
        className={`app ${showWorkspace ? "workspace-mode" : "home-mode"} ${expandedChat ? "chat-expanded" : ""}`}
      >
        <header className="app-header">
          <button className="wordmark" onClick={() => go({ view: "home" })}>
            <span className="brand-icon">
              <BookOpenIcon size={23} />
            </span>
            <span>StudyGraph</span>
          </button>
          <div className="header-course">
            <label className="sr-only" htmlFor="course-switch">
              Switch course
            </label>
            <select
              id="course-switch"
              value={course?.id || ""}
              onChange={(e) =>
                go(
                  e.target.value
                    ? { view: "course", course: e.target.value }
                    : { view: "home" },
                )
              }
            >
              <option value="">My courses</option>
              {data.courses
                .filter((c) => !c.archived)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code ? `${c.code}: ` : ""}
                    {c.title}
                  </option>
                ))}
            </select>
          </div>
          <button className="global-search" onClick={() => openModal("search")}>
            <MagnifyingGlassIcon size={18} />
            <span>Search your learning workspace</span>
            <kbd>⌘ K</kbd>
          </button>
          <div className="header-actions">
            <label className="theme-select">
              <span className="sr-only">Appearance</span>
              {theme === "dark" ? (
                <MoonIcon />
              ) : theme === "light" ? (
                <SunIcon />
              ) : (
                <DesktopIcon />
              )}
              <select
                aria-label="Appearance"
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <IconButton
              label="Workspace settings"
              onClick={() => openModal("settings")}
            >
              <GearIcon />
            </IconButton>
          </div>
        </header>
        {!loaded ? (
          <Loading>Opening your learning studio…</Loading>
        ) : location.view === "home" ? (
          <main className="homepage">
            <div className="home-intro">
              <div>
                <p className="eyebrow">Your personal learning studio</p>
                <h1>My courses</h1>
                <p className="muted">
                  A place for the ideas you’re learning, and the connections
                  between them.
                </p>
              </div>
              <Button primary onClick={() => openModal("course")}>
                <PlusIcon />
                New course
              </Button>
            </div>
            <div className="home-filter">
              <button
                className={!archived ? "active" : ""}
                onClick={() => setArchived(false)}
              >
                Active courses
              </button>
              <button
                className={archived ? "active" : ""}
                onClick={() => setArchived(true)}
              >
                Archived
              </button>
              <span className="muted">
                {data.courses.filter((c) => !!c.archived === archived).length}{" "}
                courses
              </span>
            </div>
            <div className="course-grid">
              {data.courses
                .filter((c) => !!c.archived === archived)
                .map((c) => (
                  <article className="course-card" key={c.id}>
                    <div className={`course-card-heading course-${c.color}`}>
                      <button
                        className="course-main"
                        onClick={() => go({ view: "course", course: c.id })}
                      >
                        <FolderIcon weight="duotone" size={34} />
                        <h2>{c.title}</h2>
                      </button>
                      <div className="course-menu">
                        <IconButton
                          label={`Options for ${c.title}`}
                          onClick={() =>
                            setCourseMenu(courseMenu === c.id ? null : c.id)
                          }
                        >
                          <DotsThreeIcon />
                        </IconButton>
                        {courseMenu === c.id && (
                          <div className="popover">
                            <button
                              onClick={() => {
                                openModal("course", c);
                                setCourseMenu(null);
                              }}
                            >
                              Rename or edit course
                            </button>
                            <button
                              onClick={() =>
                                task(async () => {
                                  await api("updateCourse", {
                                    courseId: c.id,
                                    changes: { archived: !c.archived },
                                  });
                                  setCourseMenu(null);
                                  await refresh();
                                })
                              }
                            >
                              {c.archived ? "Restore course" : "Archive course"}
                            </button>
                            <button
                              onClick={() =>
                                task(async () => {
                                  await api("reorderCourse", {
                                    courseId: c.id,
                                    direction: "earlier",
                                  });
                                  setCourseMenu(null);
                                  await refresh();
                                })
                              }
                            >
                              Move earlier
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      className="course-card-body"
                      onClick={() => go({ view: "course", course: c.id })}
                    >
                      <div className="course-identifiers">
                        <strong>{c.code || "Independent study"}</strong>
                        <span>{c.semester || "Semester not set"}</span>
                      </div>
                      <div className="course-stats">
                        <span>{c.lecture_count} lecture folders</span>
                        <span>{c.concept_count} concepts</span>
                      </div>
                      <div className="course-progress">
                        <span>
                          {c.assessed
                            ? `${c.assessed} of ${c.concept_count} concepts assessed`
                            : "Not assessed"}
                        </span>
                        <progress
                          value={c.assessed}
                          max={c.concept_count || 1}
                          aria-label="Assessment coverage"
                        />
                      </div>
                      <p className="caption">
                        {c.exam_date
                          ? `Next exam: ${dateLabel(c.exam_date)}`
                          : "Exam date unconfirmed"}
                      </p>
                    </button>
                  </article>
                ))}
              <button
                className="new-course-card"
                onClick={() => openModal("course")}
              >
                <PlusIcon size={28} />
                <strong>Add a course</strong>
                <span>Start with your own materials</span>
              </button>
            </div>
            {!data.courses.length && (
              <div className="welcome-note">
                <SectionHeaderBlock>
                  Start with a course, build understanding
                </SectionHeaderBlock>
                <p>
                  Import slides and transcripts, connect concepts, and ask a
                  tutor that remembers your questions. Assessment evidence will
                  show you what to practise next.
                </p>
                <p className="muted">
                  Your library and study history stay on this computer.
                </p>
              </div>
            )}
            <div className="home-bottom">
              <section>
                <SectionHeaderBlock>Recently studied</SectionHeaderBlock>
                {data.courses.some(
                  (c) => data.preferences[`recent:${c.id}`],
                ) ? (
                  data.courses
                    .filter((c) => data.preferences[`recent:${c.id}`])
                    .map((c) => (
                      <button
                        className="list-row"
                        key={c.id}
                        onClick={() =>
                          go({
                            view: "concept",
                            course: c.id,
                            concept: data.preferences[`recent:${c.id}`].concept,
                          })
                        }
                      >
                        <span>{c.title}</span>
                        <span>Continue studying</span>
                      </button>
                    ))
                ) : (
                  <p className="muted">
                    Your recently visited concepts will appear here.
                  </p>
                )}
              </section>
              <section>
                <SectionHeaderBlock>Upcoming examinations</SectionHeaderBlock>
                {data.courses.some((c) => c.exam_date) ? (
                  data.courses
                    .filter((c) => c.exam_date)
                    .map((c) => (
                      <div className="list-row" key={c.id}>
                        <span>{c.title}</span>
                        <span>{dateLabel(c.exam_date!)}</span>
                      </div>
                    ))
                ) : (
                  <p className="muted">
                    No examination dates confirmed. Add one in course settings
                    when you know it.
                  </p>
                )}
              </section>
            </div>
          </main>
        ) : (
          <div
            className="workspace"
            style={
              {
                "--left-width": `${left ? leftWidth : 48}px`,
                "--right-width": `${right ? rightWidth : 48}px`,
              } as CSSProperties
            }
          >
            <nav
              className={`explorer ${left ? "" : "collapsed"}`}
              aria-label="Course explorer"
            >
              <PanelHeaderBlock
                actions={
                  <IconButton
                    label={
                      left
                        ? "Collapse course explorer"
                        : "Expand course explorer"
                    }
                    onClick={() => setLeft(!left)}
                  >
                    <SidebarSimpleIcon />
                  </IconButton>
                }
              >
                {left ? "Course explorer" : ""}
              </PanelHeaderBlock>
              {left ? (
                <>
                  <div className="explorer-search">
                    <MagnifyingGlassIcon size={16} />
                    <input
                      aria-label="Search course explorer"
                      placeholder="Find a concept"
                      value={treeSearch}
                      onChange={(e) => setTreeSearch(e.target.value)}
                    />
                  </div>
                  <button
                    className="tree-row"
                    onClick={() => go({ view: "home" })}
                  >
                    <HouseIcon size={18} />
                    My courses
                  </button>
                  <div className="tree-scroll">
                    {data.courses
                      .filter((c) => !c.archived)
                      .map((c) => {
                        const tree =
                          c.id === course?.id
                            ? {
                                lectures: data.lectures,
                                concepts: data.concepts,
                              }
                            : trees[c.id];
                        const expanded = expansion[c.id] ?? c.id === course?.id;
                        return (
                          <div key={c.id}>
                            <div
                              className={`tree-course ${c.id === course?.id ? "current-course" : ""}`}
                            >
                              <IconButton
                                label={`${expanded ? "Collapse" : "Expand"} ${c.title}`}
                                onClick={() => {
                                  toggle(c.id);
                                  if (c.id !== location.course)
                                    go({ view: "course", course: c.id });
                                }}
                              >
                                {expanded ? (
                                  <CaretDownIcon size={14} />
                                ) : (
                                  <CaretRightIcon size={14} />
                                )}
                              </IconButton>
                              <button
                                onClick={() =>
                                  go({ view: "course", course: c.id })
                                }
                              >
                                <FolderOpenIcon size={18} />
                                <span>{c.title}</span>
                              </button>
                            </div>
                            {expanded &&
                              tree &&
                              tree.lectures.map((l) => {
                                const expandedLecture =
                                  expansion[l.id] ?? l.id === location.lecture;
                                const concepts = tree.concepts.filter(
                                  (x) =>
                                    x.lecture_id === l.id &&
                                    x.title
                                      .toLowerCase()
                                      .includes(treeSearch.toLowerCase()),
                                );
                                if (
                                  treeSearch &&
                                  !concepts.length &&
                                  !l.title
                                    .toLowerCase()
                                    .includes(treeSearch.toLowerCase())
                                )
                                  return null;
                                return (
                                  <div className="lecture-branch" key={l.id}>
                                    <div className="tree-lecture">
                                      <button
                                        className="caret"
                                        aria-label={`${expandedLecture ? "Collapse" : "Expand"} ${l.title}`}
                                        aria-expanded={expandedLecture}
                                        onClick={() => toggle(l.id)}
                                      >
                                        {expandedLecture ? (
                                          <CaretDownIcon size={12} />
                                        ) : (
                                          <CaretRightIcon size={12} />
                                        )}
                                      </button>
                                      <button
                                        onClick={() =>
                                          go({
                                            view: "lecture",
                                            course: c.id,
                                            lecture: l.id,
                                            concept: undefined,
                                          })
                                        }
                                      >
                                        <FolderIcon size={16} />
                                        <span>{l.title}</span>
                                      </button>
                                    </div>
                                    {(expandedLecture || !!treeSearch) &&
                                      concepts.map((concept) => (
                                        <button
                                          key={concept.id}
                                          className={`tree-row concept-row ${concept.id === location.concept ? "selected" : ""}`}
                                          aria-current={
                                            concept.id === location.concept
                                              ? "page"
                                              : undefined
                                          }
                                          title={`${concept.title}: ${concept.mastery.state}`}
                                          onClick={() =>
                                            go({
                                              view: "concept",
                                              course: c.id,
                                              lecture: l.id,
                                              concept: concept.id,
                                            })
                                          }
                                        >
                                          <span
                                            className="mastery-symbol"
                                            aria-label={concept.mastery.state}
                                          >
                                            {["Mastered", "Retained"].includes(
                                              concept.mastery.state,
                                            )
                                              ? "✓"
                                              : concept.mastery.state ===
                                                  "Developing"
                                                ? "◐"
                                                : "○"}
                                          </span>
                                          <span>{concept.title}</span>
                                        </button>
                                      ))}
                                  </div>
                                );
                              })}
                          </div>
                        );
                      })}
                    {!data.lectures.length && (
                      <p className="tree-empty">
                        Import course materials to create lecture folders.
                      </p>
                    )}
                    <div className="explorer-subsection">
                      <h3>
                        <BookmarkSimpleIcon size={16} />
                        Bookmarks
                      </h3>
                      {data.concepts
                        .filter((c) =>
                          (data.preferences.bookmarks || []).includes(c.id),
                        )
                        .map((c) => (
                          <button
                            className="tree-row"
                            key={c.id}
                            onClick={() =>
                              go({
                                view: "concept",
                                concept: c.id,
                                lecture: c.lecture_id,
                              })
                            }
                          >
                            {c.title}
                          </button>
                        ))}
                      {!data.concepts.some((c) =>
                        (data.preferences.bookmarks || []).includes(c.id),
                      ) && (
                        <p className="caption">
                          Save a concept to return to it.
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="explorer-bottom">
                    {[
                      ["graph", "Knowledge graph", GraphIcon],
                      ["practice", "Practice", ExamIcon],
                      ["progress", "Progress", ChartBarIcon],
                      ["sources", "Source library", FilesIcon],
                    ].map(([view, label, Icon]: any) => (
                      <button
                        className={`tree-row ${location.view === view ? "selected" : ""}`}
                        key={view}
                        onClick={() => go({ view, session: undefined })}
                      >
                        <Icon size={18} />
                        {label}
                      </button>
                    ))}
                    <Button onClick={() => openModal("course")}>
                      <PlusIcon />
                      New course
                    </Button>
                  </div>
                </>
              ) : (
                <div className="rail">
                  <IconButton
                    label="My courses"
                    onClick={() => go({ view: "home" })}
                  >
                    <HouseIcon />
                  </IconButton>
                  <IconButton
                    label="Knowledge graph"
                    onClick={() => go({ view: "graph" })}
                  >
                    <GraphIcon />
                  </IconButton>
                  <IconButton
                    label="Practice"
                    onClick={() => go({ view: "practice" })}
                  >
                    <ExamIcon />
                  </IconButton>
                  <IconButton
                    label="Progress"
                    onClick={() => go({ view: "progress" })}
                  >
                    <ChartBarIcon />
                  </IconButton>
                  <IconButton
                    label="Sources"
                    onClick={() => go({ view: "sources" })}
                  >
                    <FilesIcon />
                  </IconButton>
                </div>
              )}
            </nav>
            <div
              className="resizer left-resizer"
              role="separator"
              aria-label="Resize course explorer"
              aria-orientation="vertical"
              aria-valuenow={leftWidth}
              aria-valuemin={220}
              aria-valuemax={340}
              tabIndex={left ? 0 : -1}
              onPointerDown={(e) => resize("left", e)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight")
                  setLeftWidth(Math.min(340, leftWidth + 16));
                if (e.key === "ArrowLeft")
                  setLeftWidth(Math.max(220, leftWidth - 16));
              }}
            />
            <main className="learning-pane">
              <div className="workspace-toolbar">
                <div className="actions">
                  <IconButton
                    label="Toggle course explorer"
                    onClick={() => setLeft(!left)}
                  >
                    <SidebarSimpleIcon />
                  </IconButton>
                  <button
                    className="toolbar-course"
                    onClick={() =>
                      go({
                        view: "course",
                        concept: undefined,
                        lecture: undefined,
                      })
                    }
                  >
                    {course?.code || course?.title || "Select course"}
                  </button>
                </div>
                <div className="actions">
                  <IconButton
                    label="Reading mode"
                    onClick={() => {
                      setLeft(false);
                      setRight(false);
                    }}
                  >
                    <BookOpenIcon />
                  </IconButton>
                  <IconButton
                    label="Open AI tutor"
                    onClick={() => {
                      setRight(!right);
                      setExpandedChat(false);
                    }}
                  >
                    <ChatCircleIcon />
                  </IconButton>
                </div>
              </div>
              <div
                className="learning-scroll"
                key={`${location.course}-${location.view}-${location.concept || ""}`}
              >
                {!course ? (
                  <Empty
                    title="Choose a course"
                    action={
                      <Button onClick={() => go({ view: "home" })}>
                        My courses
                      </Button>
                    }
                  >
                    Open an existing course or create a new one.
                  </Empty>
                ) : location.view === "concept" ? (
                  <Lesson />
                ) : location.view === "lecture-notes" ? (
                  <SlideNotes lectureId={location.lecture} />
                ) : location.view === "sources" ? (
                  <Sources />
                ) : location.view === "practice" ? (
                  <Practice />
                ) : location.view === "graph" ? (
                  <ConceptGraph />
                ) : location.view === "progress" ? (
                  <Progress />
                ) : (
                  <>
                    <TitleBlock
                      title={activeLecture?.title || course.title}
                      color={course.color}
                      description={
                        <div className="metadata">
                          <span>{course.code}</span>
                          <span>{course.semester}</span>
                          <span>
                            {course.exam_date
                              ? `Exam ${dateLabel(course.exam_date)}`
                              : "Exam date unconfirmed"}
                          </span>
                        </div>
                      }
                      actions={
                        <IconButton
                          label={
                            activeLecture
                              ? "Lecture settings"
                              : "Course settings"
                          }
                          onClick={() =>
                            openModal(
                              activeLecture ? "lecture" : "course",
                              activeLecture || course,
                            )
                          }
                        >
                          <GearIcon />
                        </IconButton>
                      }
                    />
                    <div className="overview-intro">
                      <h2>
                        {activeLecture
                          ? "Explore the ideas in this lecture."
                          : "Make room for understanding."}
                      </h2>
                      <p>
                        Read the original materials, follow the connections, and
                        practise until you can explain it yourself.
                      </p>
                    </div>
                    <div className="metrics compact">
                      <div className="metric">
                        <strong>{data.lectures.length}</strong>
                        <span>Lecture folders</span>
                      </div>
                      <div className="metric">
                        <strong>{data.concepts.length}</strong>
                        <span>Concepts</span>
                      </div>
                      <div className="metric">
                        <strong>
                          {course.assessed} / {course.concept_count}
                        </strong>
                        <span>Concepts assessed</span>
                      </div>
                    </div>
                    <div className="actions wrap">
                      {data.preferences[`recent:${course.id}`] && (
                        <Button
                          onClick={() =>
                            go({
                              view: "concept",
                              concept:
                                data.preferences[`recent:${course.id}`].concept,
                            })
                          }
                        >
                          Continue studying
                        </Button>
                      )}
                      <Button primary onClick={() => openModal("import")}>
                        <UploadSimpleIcon />
                        Import materials
                      </Button>
                      <Button
                        disabled={!data.lectures.length}
                        onClick={() =>
                          openModal("extract", { lectureId: location.lecture })
                        }
                      >
                        <LightningIcon />
                        Extract concepts
                      </Button>
                      <Button
                        disabled={!data.lectures.length}
                        onClick={() =>
                          openModal("concept", { lectureId: location.lecture })
                        }
                      >
                        <PlusIcon />
                        Add concept
                      </Button>
                      <Button onClick={() => openModal("lecture")}>
                        New lecture
                      </Button>
                    </div>
                    {activeLecture ? (
                      <>
                        <div className="actions">
                          <Button
                            primary
                            onClick={() =>
                              go({ view: "lecture-notes", concept: undefined })
                            }
                          >
                            Open annotated slides
                          </Button>
                        </div>
                        <SectionHeaderBlock>Concepts</SectionHeaderBlock>
                        {data.concepts
                          .filter((c) => c.lecture_id === activeLecture.id)
                          .map((c) => (
                            <button
                              className="list-row"
                              key={c.id}
                              onClick={() =>
                                go({ view: "concept", concept: c.id })
                              }
                            >
                              <span>
                                <strong>{c.title}</strong>
                                <small>
                                  <Markdown inline>
                                    {c.description.split("\n")[0]}
                                  </Markdown>
                                </small>
                              </span>
                              <StatusLabel state={c.mastery.state} />
                            </button>
                          ))}
                        {!data.concepts.some(
                          (c) => c.lecture_id === activeLecture.id,
                        ) && (
                          <Empty
                            title="Discover the concepts in these sources"
                            action={
                              <Button
                                onClick={() =>
                                  openModal("extract", {
                                    lectureId: activeLecture.id,
                                  })
                                }
                              >
                                Extract lecture concepts
                              </Button>
                            }
                          >
                            Review the proposed inventory before saving it to
                            your course.
                          </Empty>
                        )}
                        <SectionHeaderBlock>
                          Lecture materials
                        </SectionHeaderBlock>
                        {data.sources
                          .filter((s) => s.lecture_id === activeLecture.id)
                          .map((s) => (
                            <button
                              className="list-row"
                              key={s.id}
                              onClick={() =>
                                go({ view: "sources", source: s.id, page: "1" })
                              }
                            >
                              <span>{s.name}</span>
                              <span>{s.pages} pages</span>
                            </button>
                          ))}
                      </>
                    ) : (
                      <>
                        <SectionHeaderBlock>Lectures</SectionHeaderBlock>
                        {data.lectures.length ? (
                          data.lectures.map((l) => {
                            const cc = data.concepts.filter(
                              (c) => c.lecture_id === l.id,
                            );
                            return (
                              <button
                                className="list-row lecture-row"
                                key={l.id}
                                onClick={() =>
                                  go({
                                    view: "lecture",
                                    lecture: l.id,
                                    concept: undefined,
                                  })
                                }
                              >
                                <FolderIcon size={22} />
                                <span>
                                  <strong>{l.title}</strong>
                                  <small>
                                    {
                                      data.sources.filter(
                                        (s) => s.lecture_id === l.id,
                                      ).length
                                    }{" "}
                                    sources
                                    <span className="spaced">
                                      {cc.length} concepts
                                    </span>
                                  </small>
                                </span>
                                <span>
                                  {
                                    cc.filter(
                                      (c) => c.mastery.estimate !== null,
                                    ).length
                                  }{" "}
                                  assessed
                                </span>
                                <CaretRightIcon />
                              </button>
                            );
                          })
                        ) : (
                          <Empty
                            title="A new space to learn"
                            action={
                              <Button onClick={() => openModal("import")}>
                                Import your first materials
                              </Button>
                            }
                          >
                            Add lecture slides, transcripts, and readings to get
                            started.
                          </Empty>
                        )}
                        {data.concepts.length > 0 && (
                          <>
                            <SectionHeaderBlock>
                              Suggested next steps
                            </SectionHeaderBlock>
                            {studyQueue(data)
                              .slice(0, 3)
                              .map(({ concept: c, reason }) => (
                                <button
                                  className="list-row"
                                  key={c.id}
                                  onClick={() =>
                                    go({
                                      view: "concept",
                                      concept: c.id,
                                      lecture: c.lecture_id,
                                    })
                                  }
                                >
                                  <span>
                                    <strong>{c.title}</strong>
                                    <small>{reason}</small>
                                  </span>
                                  <StatusLabel state={c.mastery.state} />
                                </button>
                              ))}
                          </>
                        )}
                        <div className="course-shortcuts">
                          <Button onClick={() => go({ view: "graph" })}>
                            <GraphIcon />
                            Explore connections
                          </Button>
                          <Button onClick={() => go({ view: "practice" })}>
                            <ExamIcon />
                            Practise
                          </Button>
                          <Button onClick={() => go({ view: "progress" })}>
                            <ChartBarIcon />
                            View progress
                          </Button>
                        </div>
                        <SectionHeaderBlock>
                          Portable study records
                        </SectionHeaderBlock>
                        <p className="muted">
                          Export the complete course data or a readable summary
                          generated from your assessment evidence. JSON exports
                          include assessment solutions.
                        </p>
                        <div className="actions">
                          <Button
                            onClick={() =>
                              task(() => download("json"), "Exporting course")
                            }
                          >
                            Export JSON
                          </Button>
                          <Button
                            onClick={() =>
                              task(
                                () => download("markdown"),
                                "Exporting progress",
                              )
                            }
                          >
                            Export progress Markdown
                          </Button>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </main>
            <div
              className="resizer right-resizer"
              role="separator"
              aria-label="Resize AI tutor"
              aria-orientation="vertical"
              aria-valuenow={rightWidth}
              aria-valuemin={300}
              aria-valuemax={480}
              tabIndex={right ? 0 : -1}
              onPointerDown={(e) => resize("right", e)}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft")
                  setRightWidth(Math.min(480, rightWidth + 16));
                if (e.key === "ArrowRight")
                  setRightWidth(Math.max(300, rightWidth - 16));
              }}
            />
            {right ? (
              <Tutor
                key={location.course}
                onCollapse={() => {
                  setRight(false);
                  setExpandedChat(false);
                }}
                onExpand={() => setExpandedChat(!expandedChat)}
                expanded={expandedChat}
                queuedAsk={queuedAsk}
                clearAsk={() => setQueuedAsk(null)}
              />
            ) : (
              <aside className="tutor-rail">
                <IconButton
                  label="Expand AI tutor"
                  onClick={() => setRight(true)}
                >
                  <ChatCircleIcon />
                </IconButton>
              </aside>
            )}
            {(left || right) && (
              <button
                className="mobile-backdrop"
                aria-label="Close side panels"
                onClick={() => {
                  setLeft(false);
                  setRight(false);
                }}
              />
            )}
          </div>
        )}
        {busy && (
          <div className="busy-banner" role="status">
            <Loading>{busy}</Loading>
          </div>
        )}
        {notice && (
          <div className="notice" role="alert">
            <span>{notice}</span>
            <IconButton label="Dismiss message" onClick={() => setNotice("")}>
              <XIcon />
            </IconButton>
          </div>
        )}
        {modal && (
          <AppModal
            key={`${modal.kind}-${modal.entity?.id || ""}`}
            kind={modal.kind}
            entity={modal.entity}
            onClose={() => setModal(null)}
          />
        )}
      </div>
    </SGContext.Provider>
  );
}
