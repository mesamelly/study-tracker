"use client";
import {
  createContext,
  useId,
  cloneElement,
  isValidElement,
  type ReactElement,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
  type ButtonHTMLAttributes,
} from "react";
import { XIcon, SpinnerGapIcon } from "@phosphor-icons/react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { GradientPlayground, playgroundSchema } from "./playground";
import type { Snapshot } from "@/lib/types";
export async function api<T = any>(
  action: string,
  payload: unknown = {},
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
    signal,
  });
  const result = await response.json();
  if (!response.ok || result.error)
    throw new Error(result.error || "Request failed");
  return result.data;
}
export type Location = {
  course?: string;
  lecture?: string;
  concept?: string;
  view: string;
  source?: string;
  page?: string;
  thread?: string;
  session?: string;
};
export type StudyContext = {
  data: Snapshot;
  location: Location;
  go: (location: Partial<Location>, replace?: boolean) => void;
  refresh: () => Promise<void>;
  task: <T>(fn: () => Promise<T>, message?: string) => Promise<T | undefined>;
  busy: string;
  setNotice: (s: string) => void;
  ask: (text: string) => void;
  openModal: (kind: string, entity?: any) => void;
};
export const SGContext = createContext<StudyContext>(null!);
export const useSG = () => useContext(SGContext);
export function Button({
  children,
  primary = false,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return (
    <button
      className={`button ${primary ? "primary" : ""} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button className="icon-button" aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}
export function TitleBlock({
  title,
  description,
  actions,
  color,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  color?: string;
}) {
  return (
    <div
      className={`sg-title-block ${color ? `sg-title-block--course-${color}` : ""}`}
    >
      <div className="title-row">
        <h1>{title}</h1>
        {actions && <div className="actions">{actions}</div>}
      </div>
      {description && <div className="title-description">{description}</div>}
    </div>
  );
}
export function SectionHeaderBlock({
  children,
  actions,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="sg-section-header-block">
      <h2>{children}</h2>
      {actions}
    </div>
  );
}
export function PanelHeaderBlock({
  children,
  actions,
}: {
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="sg-panel-header-block">
      <h2>{children}</h2>
      {actions}
    </div>
  );
}
export function InlineInfoBlock({ children }: { children: ReactNode }) {
  return <div className="sg-inline-info-block">{children}</div>;
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function Loading({ children = "Loading…" }: { children?: ReactNode }) {
  return (
    <div className="loading" role="status">
      <SpinnerGapIcon className="spin" size={20} />
      {children}
    </div>
  );
}
export function StatusLabel({ state }: { state: string }) {
  return (
    <span
      className={`status ${["Mastered", "Retained", "Proficient"].includes(state) ? "success" : state === "Developing" ? "warning" : ""}`}
    >
      <span aria-hidden="true">
        {["Mastered", "Retained"].includes(state)
          ? "✓"
          : state === "Proficient"
            ? "◈"
            : state === "Developing"
              ? "◐"
              : "○"}
      </span>
      {state}
    </span>
  );
}
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, trust: false }]]}
        skipHtml
        urlTransform={defaultUrlTransform}
        components={{
          pre: ({ children, node }) => {
            const code = node?.children[0];
            return code?.type === "element" &&
              Array.isArray(code.properties.className) &&
              code.properties.className.includes("language-studygraph") ? (
              <div>{children}</div>
            ) : (
              <pre>{children}</pre>
            );
          },
          h1: ({ children }) => (
            <div className="sg-section-header-block">
              <h2>{children}</h2>
            </div>
          ),
          code: ({ className, children, ...props }) => {
            if (className === "language-studygraph") {
              try {
                const config = playgroundSchema.parse(
                  JSON.parse(String(children)),
                );
                return <GradientPlayground config={config} />;
              } catch {
                return <code>Invalid visualization configuration.</code>;
              }
            }
            return (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
          h2: ({ children }) => (
            <div className="sg-section-header-block">
              <h2>{children}</h2>
            </div>
          ),
          h3: ({ children }) => <h3>{children}</h3>,
          a: ({ href, children }) => (
            <a
              href={href}
              target={href?.startsWith("http") ? "_blank" : undefined}
              rel="noreferrer"
            >
              {children}
            </a>
          ),
          img: ({ src, alt }) =>
            typeof src === "string" && src.startsWith("/api/figure/") ? (
              <span className="source-figure">
                <a href={src} target="_blank" rel="noreferrer">
                  <img
                    src={src}
                    alt={alt || "Original source figure"}
                    loading="lazy"
                  />
                </a>
                <span className="caption">{alt}</span>
              </span>
            ) : (
              <span>{alt || "Image unavailable"}</span>
            ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
export function Modal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.showModal();
    return () => previous?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "modal wide" : "modal"}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <PanelHeaderBlock
        actions={
          <IconButton label="Close dialog" onClick={onClose}>
            <XIcon />
          </IconButton>
        }
      >
        {title}
      </PanelHeaderBlock>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  const generatedId = useId();
  const element = isValidElement(children)
    ? (children as ReactElement<{ id?: string }>)
    : null;
  const id = element?.props.id || generatedId;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {element ? cloneElement(element, { id }) : children}
    </div>
  );
}
export function dateLabel(date: string) {
  return new Date(date).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
