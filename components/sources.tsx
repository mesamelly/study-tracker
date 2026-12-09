"use client";
import { useEffect, useState } from "react";
import {
  FilePdfIcon,
  FileTextIcon,
  UploadSimpleIcon,
  ArrowSquareOutIcon,
  PlusIcon,
  MinusIcon,
  CaretLeftIcon,
  CaretRightIcon,
} from "@phosphor-icons/react";
import {
  api,
  Button,
  Empty,
  Field,
  IconButton,
  InlineInfoBlock,
  Loading,
  SectionHeaderBlock,
  TitleBlock,
  useSG,
} from "./shared";
export default function Sources() {
  const { data, location, go, task, refresh, openModal, busy } = useSG();
  const [search, setSearch] = useState(""),
    [pages, setPages] = useState<any[]>([]),
    [zoom, setZoom] = useState(100),
    [revealed, setRevealed] = useState<string[]>([]),
    [loading, setLoading] = useState(false),
    [showText, setShowText] = useState(false);
  const source = data.sources.find((s) => s.id === location.source);
  const page = Number(location.page) || 1;
  const current = pages.find((p) => p.page === page);
  const hidden = source?.kind === "solution" && !revealed.includes(source.id);
  useEffect(() => {
    setPages([]);
    if (!source || hidden) return;
    let valid = true;
    setLoading(true);
    api("sourcePages", {
      courseId: location.course,
      sourceId: source.id,
      reveal: source.kind === "solution",
    })
      .then((p) => {
        if (valid) setPages(p);
      })
      .finally(() => {
        if (valid) setLoading(false);
      });
    return () => {
      valid = false;
    };
  }, [source?.id, hidden]);
  return (
    <>
      <TitleBlock
        title="Source library"
        description="Original materials, kept intact and connected to your lessons."
        actions={
          <Button primary onClick={() => openModal("import")}>
            <UploadSimpleIcon />
            Import materials
          </Button>
        }
      />
      <div className="source-library">
        <div className="source-list">
          <Field label="Search sources">
            <input
              value={search}
              placeholder="Filename or material type"
              onChange={(e) => setSearch(e.target.value)}
            />
          </Field>
          {data.sources
            .filter((s) =>
              (s.name + " " + s.kind)
                .toLowerCase()
                .includes(search.toLowerCase()),
            )
            .map((s) => (
              <button
                key={s.id}
                className={`source-row ${s.id === source?.id ? "selected" : ""}`}
                onClick={() => go({ source: s.id, page: "1" })}
              >
                {s.name.endsWith(".pdf") ? (
                  <FilePdfIcon size={24} />
                ) : (
                  <FileTextIcon size={24} />
                )}
                <span>
                  {s.name}
                  <small>
                    {s.kind}
                    <span className="spaced">{s.pages} pages</span>
                  </small>
                  {s.status !== "ready" && (
                    <small className="warning-text">
                      {s.status}: {s.error}
                    </small>
                  )}
                </span>
              </button>
            ))}
          {!data.sources.length && (
            <Empty title="Bring your course here">
              Import slides, transcripts, readings, or practice examinations.
            </Empty>
          )}
        </div>
        <div className="source-reader">
          {!source ? (
            <Empty title="Open a source">
              Choose a document to view its original pages and extracted text.
            </Empty>
          ) : (
            <>
              <SectionHeaderBlock>{source.name}</SectionHeaderBlock>
              <Field label="Associated lecture">
                <select
                  value={source.lecture_id || ""}
                  disabled={!!busy}
                  onChange={(e) =>
                    task(async () => {
                      await api("associateSource", {
                        courseId: location.course,
                        sourceId: source.id,
                        lectureId: e.target.value,
                      });
                      await refresh();
                    }, "Updating association")
                  }
                >
                  <option value="" disabled>
                    Select a lecture
                  </option>
                  {data.lectures.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </Field>
              {hidden ? (
                <InlineInfoBlock>
                  This document contains examination solutions.{" "}
                  <Button onClick={() => setRevealed([...revealed, source.id])}>
                    Reveal solution document
                  </Button>
                </InlineInfoBlock>
              ) : (
                <>
                  <div className="viewer-toolbar">
                    <IconButton
                      label="Previous page"
                      disabled={page <= 1}
                      onClick={() => go({ page: String(page - 1) })}
                    >
                      <CaretLeftIcon />
                    </IconButton>
                    <label>
                      Page{" "}
                      <input
                        className="page-number"
                        type="number"
                        min="1"
                        max={pages.length || 1}
                        value={page}
                        onChange={(e) =>
                          go({
                            page: String(
                              Math.max(
                                1,
                                Math.min(pages.length, Number(e.target.value)),
                              ),
                            ),
                          })
                        }
                      />{" "}
                      of {pages.length}
                    </label>
                    <IconButton
                      label="Next page"
                      disabled={page >= pages.length}
                      onClick={() => go({ page: String(page + 1) })}
                    >
                      <CaretRightIcon />
                    </IconButton>
                    <IconButton
                      label="Zoom out"
                      onClick={() => setZoom(Math.max(50, zoom - 25))}
                    >
                      <MinusIcon />
                    </IconButton>
                    <span>{zoom}%</span>
                    <IconButton
                      label="Zoom in"
                      onClick={() => setZoom(Math.min(250, zoom + 25))}
                    >
                      <PlusIcon />
                    </IconButton>
                    <Button onClick={() => setShowText(!showText)}>
                      {showText ? "Original page" : "Extracted text"}
                    </Button>
                    <a
                      className="button"
                      href={`/api/files/${source.id}?course=${location.course}${source.kind === "solution" ? "&reveal=true" : ""}#page=${page}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <ArrowSquareOutIcon />
                      Original file
                    </a>
                  </div>
                  {loading ? (
                    <Loading>Loading source pages…</Loading>
                  ) : current ? (
                    <>
                      <div className="original-page">
                        {current.has_image && !showText ? (
                          <img
                            style={{ width: `${zoom}%`, maxWidth: "none" }}
                            src={`/api/figure/${current.id}?course=${location.course}${source.kind === "solution" ? "&reveal=true" : ""}`}
                            alt={`Original ${source.name}, page ${page}`}
                          />
                        ) : (
                          <pre className="transcript">
                            {current.text ||
                              "No extractable text on this page. View the original page image."}
                          </pre>
                        )}
                      </div>
                      <p className="caption">
                        Original source: {source.name}, page {page}. PDF
                        extraction may not preserve mathematical notation;
                        verify against the original figure.
                      </p>
                      <details>
                        <summary>Page navigator</summary>
                        <div className="page-grid">
                          {pages.map((p) => (
                            <button
                              key={p.id}
                              aria-current={
                                p.page === page ? "page" : undefined
                              }
                              onClick={() => go({ page: String(p.page) })}
                            >
                              {p.page}
                            </button>
                          ))}
                        </div>
                      </details>
                    </>
                  ) : (
                    <Empty title="This source has no extracted pages">
                      Check its processing status or import the file again to
                      retry.
                    </Empty>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}
