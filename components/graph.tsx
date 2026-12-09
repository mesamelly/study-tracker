"use client";
import { useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  MarkerType,
  type Node,
  type Edge,
} from "@xyflow/react";
import {
  api,
  Button,
  Empty,
  Field,
  InlineInfoBlock,
  Markdown,
  SectionHeaderBlock,
  TitleBlock,
  useSG,
} from "./shared";
const types = [
  "Prerequisite of",
  "Special case of",
  "Generalization of",
  "Used by",
  "Addresses a limitation of",
  "Alternative to",
  "Similar to",
  "Contrasts with",
  "Mathematically related to",
];
export default function ConceptGraph() {
  const { data, location, go, task, refresh, openModal } = useSG();
  const [scope, setScope] = useState(location.concept ? "neighbors" : "course"),
    [search, setSearch] = useState(""),
    [color, setColor] = useState("lecture"),
    [edgeType, setEdgeType] = useState(""),
    [selectedEdge, setSelectedEdge] = useState<string | null>(null),
    [list, setList] = useState(false),
    [positions, setPositions] = useState<
      Record<string, { x: number; y: number }>
    >(data.preferences[`graph:${location.course}`] || {});
  const concept = data.concepts.find((c) => c.id === location.concept);
  const relevant = useMemo(() => {
    const neighbors = new Set([
      location.concept,
      ...data.edges
        .filter(
          (e) => e.from_id === location.concept || e.to_id === location.concept,
        )
        .flatMap((e) => [e.from_id, e.to_id]),
    ]);
    return data.concepts.filter(
      (c) =>
        (scope !== "neighbors" || neighbors.has(c.id)) &&
        c.title.toLowerCase().includes(search.toLowerCase()),
    );
  }, [data.concepts, data.edges, scope, location.concept, search]);
  const nodes: Node[] = relevant.map((c, i) => {
    const lecture = data.lectures.findIndex((l) => l.id === c.lecture_id);
    const state = c.mastery.state;
    const palettes = ["blue", "sage", "lavender", "rose", "sand", "cyan"];
    const tint =
      color === "mastery"
        ? ["Mastered", "Retained", "Proficient"].includes(state)
          ? "var(--sg-success-bg)"
          : state === "Developing"
            ? "var(--sg-warning-bg)"
            : "var(--sg-title-secondary-bg)"
        : color === "priority"
          ? c.mastery.retention === "Review due"
            ? "var(--sg-warning-bg)"
            : "var(--sg-info-bg)"
          : `var(--sg-course-${palettes[(lecture + 6) % 6]})`;
    return {
      id: c.id,
      position: positions[c.id] || {
        x: (i % 3) * 265 + 30,
        y: Math.floor(i / 3) * 130 + 30,
      },
      data: {
        label: (
          <div>
            <strong>{c.title}</strong>
            <small>{state}</small>
          </div>
        ),
      },
      style: {
        background: tint,
        border: `${c.id === location.concept ? 2 : 1}px solid var(${c.id === location.concept ? "--sg-accent" : "--sg-control-border"})`,
        color: "var(--sg-text)",
        width: 220,
        borderRadius: 4,
        fontFamily: "var(--sg-font-sans)",
        padding: 14,
      },
    };
  });
  const edges: Edge[] = data.edges
    .filter(
      (e) =>
        relevant.some((c) => c.id === e.from_id) &&
        relevant.some((c) => c.id === e.to_id) &&
        (!edgeType || e.type === edgeType),
    )
    .map((e) => ({
      id: e.id,
      source: e.from_id,
      target: e.to_id,
      label: e.type,
      animated: false,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color: "var(--sg-graph-edge)",
      },
      style: {
        stroke: "var(--sg-graph-edge)",
        strokeDasharray: e.supplementary ? "5,5" : undefined,
      },
      labelStyle: { fill: "var(--sg-text)", fontSize: 12 },
      labelBgStyle: { fill: "var(--sg-surface)" },
      selected: selectedEdge === e.id,
    }));
  const edge = data.edges.find((e) => e.id === selectedEdge);
  return (
    <>
      <TitleBlock
        title="Knowledge graph"
        description="See how ideas build on one another. Follow a connection into your next lesson."
        actions={
          <Button onClick={() => openModal("edge")}>Add relationship</Button>
        }
      />
      <div className="graph-toolbar">
        <Field label="Graph scope">
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="course">Active course</option>
            <option value="neighbors" disabled={!concept}>
              Current concept and neighbors
            </option>
          </select>
        </Field>
        <Field label="Color by">
          <select value={color} onChange={(e) => setColor(e.target.value)}>
            <option value="lecture">Lecture</option>
            <option value="mastery">Mastery state</option>
            <option value="priority">Review priority</option>
          </select>
        </Field>
        <Field label="Find concept">
          <input
            placeholder="Concept title"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </Field>
        <Field label="Relationship">
          <select
            value={edgeType}
            onChange={(e) => setEdgeType(e.target.value)}
          >
            <option value="">All types</option>
            {types.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </Field>
        <Button onClick={() => setList(!list)}>
          {list ? "Graph view" : "Accessible list"}
        </Button>
      </div>
      {!relevant.length ? (
        <Empty title="Your connections start with concepts">
          Extract concepts from a lecture or add them manually.
        </Empty>
      ) : list ? (
        <div>
          {relevant.map((c) => (
            <button
              key={c.id}
              className="list-row"
              onClick={() =>
                go({ view: "concept", concept: c.id, lecture: c.lecture_id })
              }
            >
              <strong>{c.title}</strong>
              <span>{c.mastery.state}</span>
            </button>
          ))}
          <SectionHeaderBlock>Relationships</SectionHeaderBlock>
          {edges.map((e) => (
            <button
              className="list-row"
              key={e.id}
              onClick={() => setSelectedEdge(e.id)}
            >
              {data.concepts.find((c) => c.id === e.source)?.title}:{" "}
              {e.label as string}:{" "}
              {data.concepts.find((c) => c.id === e.target)?.title}
            </button>
          ))}
        </div>
      ) : (
        <div className="graph-canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            fitView
            minZoom={0.2}
            maxZoom={2}
            onNodeDoubleClick={(_, n) => {
              const c = data.concepts.find((c) => c.id === n.id)!;
              go({ view: "concept", concept: n.id, lecture: c.lecture_id });
            }}
            onNodeClick={(_, n) => {
              const c = data.concepts.find((c) => c.id === n.id)!;
              go({ concept: c.id, lecture: c.lecture_id });
            }}
            onEdgeClick={(_, e) => setSelectedEdge(e.id)}
            onNodeDragStop={(_, node) => {
              const updated = { ...positions, [node.id]: node.position };
              setPositions(updated);
              api("preference", {
                key: `graph:${location.course}`,
                value: updated,
              });
            }}
            proOptions={{ hideAttribution: true }}
          >
            <Background color="var(--sg-graph-grid)" />
            <Controls showInteractive={false} />
            <MiniMap
              nodeColor="var(--sg-blue-decorative)"
              maskColor="var(--sg-panel)"
            />
          </ReactFlow>
        </div>
      )}
      <p className="caption">
        Select a node to set context. Double-click to open its lesson. Drag to
        arrange; positions are saved. Dashed relationships are supplementary.
      </p>
      {edge && (
        <InlineInfoBlock>
          <strong>{edge.type}</strong>
          <p>
            {data.concepts.find((c) => c.id === edge.from_id)?.title} →{" "}
            {data.concepts.find((c) => c.id === edge.to_id)?.title}
          </p>
          <p>
            <Markdown inline>{edge.explanation}</Markdown>
          </p>
          <div className="actions">
            <Button onClick={() => openModal("edge", edge)}>
              Correct relationship
            </Button>
            <Button
              onClick={() =>
                task(async () => {
                  await api("deleteEdge", {
                    courseId: location.course,
                    edgeId: edge.id,
                  });
                  setSelectedEdge(null);
                  await refresh();
                })
              }
            >
              Remove relationship
            </Button>
          </div>
        </InlineInfoBlock>
      )}
    </>
  );
}
