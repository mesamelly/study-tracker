"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ListNumbersIcon, XIcon } from "@phosphor-icons/react";
import { IconButton } from "./shared";

type Slide = { id: string; page: number; name: string; source_id: string };

export default function SlideNavigator({ pages }: { pages: Slide[] }) {
  const anchor = useRef<HTMLSpanElement>(null),
    host = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null),
    list = useRef<HTMLDivElement>(null),
    closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    isOpen = useRef(false),
    focusList = useRef(false);
  const [viewport, setViewport] = useState<{
      scroll: HTMLElement;
      pane: HTMLElement;
    } | null>(null),
    [open, setOpen] = useState(false),
    [active, setActive] = useState(0),
    [progress, setProgress] = useState(0),
    [gutter, setGutter] = useState(0),
    [height, setHeight] = useState(600),
    [popupTop, setPopupTop] = useState(8),
    [range, setRange] = useState({ first: 1, last: Math.min(8, pages.length) });
  const popupId = useId();
  const railInset = Math.max(12, gutter);
  const multipleSources = new Set(pages.map((page) => page.source_id)).size > 1;

  function keepOpen() {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }
  function close() {
    keepOpen();
    isOpen.current = false;
    setOpen(false);
  }
  function closeSoon() {
    keepOpen();
    closeTimer.current = setTimeout(() => {
      if (!host.current?.contains(document.activeElement)) close();
    }, 200);
  }
  function show(clientY: number, keyboard = false) {
    keepOpen();
    if (!isOpen.current) {
      const bounds = host.current?.getBoundingClientRect();
      if (bounds) {
        const popupHeight = Math.min(328, bounds.height - 16);
        setPopupTop(
          Math.max(
            8,
            Math.min(
              clientY - bounds.top - popupHeight / 2,
              bounds.height - popupHeight - 8,
            ),
          ),
        );
      }
    }
    focusList.current = keyboard;
    isOpen.current = true;
    setOpen(true);
    if (keyboard && open) {
      list.current
        ?.querySelector<HTMLButtonElement>(`[data-slide-index="${active}"]`)
        ?.focus({ preventScroll: true });
      focusList.current = false;
    }
  }

  useEffect(() => {
    const scroll = anchor.current?.closest<HTMLElement>(".learning-scroll"),
      pane = scroll?.closest<HTMLElement>(".learning-pane");
    if (scroll && pane) setViewport({ scroll, pane });
    return () => keepOpen();
  }, []);

  useEffect(() => {
    if (!viewport || !pages.length) return;
    const { scroll } = viewport;
    const elements = pages.map((page) =>
      scroll.querySelector<HTMLElement>(`#slide-${page.id}`),
    );
    let offsets: number[] = [],
      frame = 0,
      disposed = false;
    const update = () => {
      const position = scroll.scrollTop + 24;
      let index = 0;
      for (let i = 0; i < offsets.length; i++) {
        if (offsets[i] > position) break;
        index = i;
      }
      if (scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 2)
        index = pages.length - 1;
      setActive(index);
      setProgress(
        scroll.scrollTop /
          Math.max(1, scroll.scrollHeight - scroll.clientHeight),
      );
    };
    const measure = () => {
      frame = 0;
      if (disposed) return;
      const origin = scroll.getBoundingClientRect().top - scroll.scrollTop;
      offsets = elements.map((element) =>
        element ? element.getBoundingClientRect().top - origin : Infinity,
      );
      setGutter(scroll.offsetWidth - scroll.clientWidth);
      setHeight(scroll.clientHeight);
      update();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const atEdge = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const bounds = scroll.getBoundingClientRect();
      if (
        event.clientX >=
        bounds.right - (scroll.offsetWidth - scroll.clientWidth) - 18
      )
        show(event.clientY);
      else if (isOpen.current) closeSoon();
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(scroll);
    elements.forEach((element) => element && observer.observe(element));
    scroll.addEventListener("scroll", schedule, { passive: true });
    scroll.addEventListener("load", schedule, true);
    scroll.addEventListener("pointermove", atEdge);
    measure();
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      scroll.removeEventListener("scroll", schedule);
      scroll.removeEventListener("load", schedule, true);
      scroll.removeEventListener("pointermove", atEdge);
    };
  }, [viewport, pages]);

  function updateRange() {
    const element = list.current;
    if (!element) return;
    const rowHeight =
      element.firstElementChild?.getBoundingClientRect().height || 32;
    setRange({
      first: Math.floor(element.scrollTop / rowHeight) + 1,
      last: Math.min(
        pages.length,
        Math.ceil((element.scrollTop + element.clientHeight) / rowHeight),
      ),
    });
  }
  useEffect(() => {
    if (!open || !list.current) return;
    const element = list.current,
      current = element.querySelector<HTMLButtonElement>(
        `[data-slide-index="${active}"]`,
      );
    if (current) {
      const visibleRows = Math.max(
        1,
        Math.floor(element.clientHeight / current.offsetHeight),
      );
      element.scrollTop =
        Math.max(0, active - Math.floor(visibleRows / 2)) *
        current.offsetHeight;
      if (focusList.current) {
        current.focus({ preventScroll: true });
        focusList.current = false;
      }
    }
    updateRange();
  }, [open, active, height]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
        trigger.current?.focus({ preventScroll: true });
      }
    };
    const outside = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open]);

  function jump(page: Slide) {
    const scroll = viewport?.scroll,
      target = scroll?.querySelector<HTMLElement>(`#slide-${page.id}`);
    if (!scroll || !target) return;
    scroll.scrollTo({
      top:
        target.getBoundingClientRect().top -
        scroll.getBoundingClientRect().top +
        scroll.scrollTop -
        20,
      behavior: "instant",
    });
    target.focus({ preventScroll: true });
    close();
  }

  return (
    <>
      <span ref={anchor} hidden />
      {viewport &&
        pages.length > 0 &&
        createPortal(
          <div
            ref={host}
            className="slide-scroll-navigator"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                closeSoon();
            }}
          >
            <div
              className="slide-navigator-rail"
              style={{ right: railInset }}
              onPointerEnter={(event) =>
                event.pointerType === "mouse" && show(event.clientY)
              }
              onPointerMove={(event) => {
                if (event.pointerType === "mouse" && !isOpen.current)
                  show(event.clientY);
              }}
              onPointerLeave={closeSoon}
              onWheel={(event) => {
                const unit =
                  event.deltaMode === 1
                    ? 16
                    : event.deltaMode === 2
                      ? height
                      : 1;
                viewport.scroll.scrollBy({
                  top: event.deltaY * unit,
                  behavior: "instant",
                });
              }}
            >
              <button
                ref={trigger}
                className="slide-navigator-trigger"
                style={{ top: 4 + progress * Math.max(0, height - 36) }}
                aria-label="Jump to a slide"
                title={`Slide ${pages[active]?.page} of ${pages.length}`}
                aria-expanded={open}
                aria-controls={open ? popupId : undefined}
                onClick={(event) =>
                  show(event.currentTarget.getBoundingClientRect().top, true)
                }
              >
                <ListNumbersIcon size={16} />
              </button>
            </div>
            {open && (
              <nav
                id={popupId}
                aria-label="Lecture slides"
                className="slide-navigator-popup"
                style={{
                  top: Math.min(
                    popupTop,
                    Math.max(8, height - Math.min(328, height - 16) - 8),
                  ),
                  right: railInset + 22,
                }}
                onPointerEnter={keepOpen}
                onPointerLeave={closeSoon}
              >
                <div className="slide-navigator-heading">
                  <strong>Lecture slides</strong>
                  <IconButton
                    label="Close slide navigator"
                    onClick={() => {
                      close();
                      trigger.current?.focus({ preventScroll: true });
                    }}
                  >
                    <XIcon />
                  </IconButton>
                </div>
                <div
                  className="slide-navigator-list"
                  ref={list}
                  onScroll={updateRange}
                  onKeyDown={(event) => {
                    const current = Number(
                      (event.target as HTMLElement).dataset.slideIndex,
                    );
                    const direction = {
                      ArrowDown: 1,
                      ArrowUp: -1,
                      PageDown: 8,
                      PageUp: -8,
                    }[event.key];
                    const next =
                      event.key === "Home"
                        ? 0
                        : event.key === "End"
                          ? pages.length - 1
                          : direction
                            ? Math.max(
                                0,
                                Math.min(pages.length - 1, current + direction),
                              )
                            : undefined;
                    if (next === undefined || !Number.isFinite(current)) return;
                    event.preventDefault();
                    const button =
                      list.current?.querySelector<HTMLButtonElement>(
                        `[data-slide-index="${next}"]`,
                      );
                    if (button && list.current) {
                      button.focus({ preventScroll: true });
                      list.current.scrollTop =
                        button.offsetTop -
                        (list.current.clientHeight - button.offsetHeight) / 2;
                    }
                  }}
                >
                  {pages.map((page, index) => (
                    <button
                      key={page.id}
                      data-slide-index={index}
                      aria-current={index === active ? "location" : undefined}
                      aria-label={
                        multipleSources
                          ? `Slide ${page.page} from ${page.name}`
                          : undefined
                      }
                      title={page.name}
                      onClick={() => jump(page)}
                    >
                      Slide {page.page}
                    </button>
                  ))}
                </div>
                <p className="slide-navigator-range">
                  Slides {range.first}–{range.last} of {pages.length}
                </p>
              </nav>
            )}
          </div>,
          viewport.pane,
        )}
    </>
  );
}
