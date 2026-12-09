# Implementation status

This is a local application in the requested study-tracker Git repository. Imported course material, generated lessons, and user records remain outside Git in the ignored local data and workspace directories.

## Implemented workflows

- Independent course workspaces with UUIDs, creation, renaming, archiving, ordering, semester, colors, and exam dates.
- Course homepage, lecture explorer, breadcrumbs, bookmarks, recent navigation, command palette, three independently scrolling panels, keyboard resizers, reading mode, and expanded tutor mode.
- Light, dark, and system appearances using the supplied semantic tokens, locally bundled DM Sans, Phosphor Icons, and reusable rectangular title/header treatments.
- File/folder upload with editable lecture proposals, incremental content-hash deduplication, original preservation, PDF text extraction, original page renders, transcript text, and source FTS5.
- AI concept extraction with source-page enum constraints, review before acceptance, applicable skills, learning objectives, and validated typed relationships. Extraction streams stage/elapsed/batch progress and supports cancellation. Hidden LaTeXiT payloads are excluded from AI context, long inputs are batched without truncation, and validated drafts/batches are cached by source-content fingerprint for reopening and retries.
- Persistent Markdown/KaTeX lessons, original page figures, annotations, selection-to-tutor, saved explanations, immutable revisions, and restoration. Math rendering accepts both dollar and model-style parenthesis/bracket delimiters, including standalone display equations, while preserving stored Markdown and code. Concept descriptions and relationship explanations use the same safe renderer.
- Official Codex TypeScript SDK provider, optional OpenAI model API provider, persistent threads and messages, provider session IDs, cancellation, streaming events, error states, scoped context retrieval, and controlled source/progress MCP tools.
- Structured question metadata, independent AI validation of generated reference answers, ten formats, criterion-based grading, deterministic objective scoring and partial credit, safe numeric expressions, staged hints, and hidden answer keys.
- Learning and cumulative exam sessions, optional advisory timer, automatic draft persistence, restart recovery, immutable idempotent attempts, grading challenges and append-only corrections.
- Deterministic evidence estimates across applicable skills, independence and novelty weighting, configurable thresholds, gated mastery/retention, separate coverage, historical evidence, study queue, review schedule, and evidence-supported mistake lifecycle.
- Course/neighborhood React Flow graphs with typed edges, zoom, pan, layout persistence, relationship correction/removal, mastery/review coloring, and an accessible list alternative.
- Source library with original page navigation, zoom, text inspection, exact citation links, original-file access, and explicit solution-document reveal.
- Trusted gradient-descent visualization with validated configuration, sliders, numerical updates, and a clear simulated-example label. Arbitrary model-generated JavaScript is never executed.
- JSON course exports and generated Markdown study progress.

## Deliberate limits and remaining expansion

- Cross-course graphs, conversation branching, optional module hierarchy, synchronization, FSRS, trained knowledge tracing, and additional mathematical playground types are later extensions.
- Source reading uses extracted original page images and native original-PDF access rather than a separate PDF.js runtime. PyMuPDF extracts text. Poppler, when installed, renders complex PDFs that can stall MuPDF; isolated MuPDF page rendering is the fallback. Scanned/image-only sources do not yet receive OCR. Extraction errors remain visible.
- Dated transcripts are retained in an unassigned folder until associations are confirmed. No lecture/date correspondence is invented. Candidate concepts are deduplicated within a lecture; repeat teaching contexts are preserved. The graph can relate these across lectures.
- Assessment novelty uses question-family metadata. Freshness and free-response grading remain model-dependent and can be challenged. The deterministic estimator is a transparent heuristic, not a validated measurement of exam success.
- Prerequisite diagnosis uses scoped graph context and fresh-question generation. It does not yet implement a separate automated multi-turn diagnostic state machine. Misconception retests require matching assessed skills; the tutor should generate questions that directly test the original misconception.
- Timed exams use an advisory timer and explicit submission; they do not lock the user out when time expires. Confidence is recorded with per-question learning submissions; exam submission currently records no confidence.
- Small source snippets and recent thread messages use FTS5/context retrieval. There is no vector service. Browser support targets current desktop Chrome; additional browser engines are not yet tested.
- The model API alternative requires separately configured credentials and has not been verified against a live API key in this environment.

## Verification record

- Backend and rendering tests: 37 passing, covering the estimator, skill gates, partial credit, hints, repeats, idempotency, solution exposure, ownership constraints, exact citations, incremental import, conversation process restart, misconception transitions, reviews, exports, grading corrections, relevant passages late in long transcripts, hidden PDF metadata removal, complete bounded source batches, concept merging, and cached/resumable extraction with citation validation.
- TypeScript: passing.
- Production webpack build: passing.
- Real local Codex connection and controlled retrieval tools: verified using the existing CLI ChatGPT login with restricted course configuration. Real source-grounded lesson generation, question generation, independent validation, and one saved unanswered assessment session are verified.
- Desktop and mobile Chrome screenshots: inspected in light and dark appearances. The real Kaiming initialization lesson, equations, and original slide figure rendered with locally loaded DM Sans and no page errors.
- Comprehensive browser/accessibility regression suite: 12 passing workflows, including real Codex tutoring, cancellation, course isolation, assessment draft recovery, source import, full server restart, and live rubric grading of a valid alternative solution. The tested desktop light/dark screens had zero page errors and zero axe WCAG A/AA violations; mobile at 390px had no page overflow. Reports and screenshots are in `artifacts/`; the live-provider run is retained as `browser-live-report.json`. No claim of full WCAG conformance is made.
- Latest extraction regression: 10 non-live browser workflows passing, including the real streaming endpoint loading a validated cached proposal, reopening and accepting it without changing mastery, and refusing another course's lecture. Light/dark extraction screens were inspected with zero automated accessibility violations. The earlier live-provider report above remains separate.
- Table regression: pipe-separated Markdown tables render semantically with equations in cells. Absolute values, double-bar norms, and conditional-probability bars remain mathematical symbols rather than column separators. Wide tables scroll within the reading panel.
- Math regression: inline parenthesis delimiters, display bracket delimiters, fractions, aligned derivations, matrices, and standalone double-dollar equations render correctly. Existing local lessons with over 100 equations each produced no KaTeX errors. Browser screenshots were inspected in both themes; code examples and original Markdown remain unchanged.
- A live 70-page lecture extraction completed in 204 seconds; reopening the validated cached proposal took 17 milliseconds. This is one observed run, not a latency guarantee. AI generation remains the dominant wait on a fresh request. The local report is in `artifacts/extraction-live-report.json`.

## Provider references

The official [Codex SDK README](https://github.com/openai/codex/blob/main/sdk/typescript/README.md) documents streamed item events and thread resumption. The official [configuration schema](https://github.com/openai/codex/blob/main/codex-rs/core/config.schema.json) defines filesystem permission profiles. Installed package versions are pinned in package.json and package-lock.json; the local Codex CLI used during implementation is 0.174.0.

## Prepared local study workspace

The local 6.7960 workspace contains 46 imported original files and 1,516 source page/text records, including lecture slides, dated transcripts, final-review material, a practice exam, and a separately hidden solution document. Lecture 8 has 34 validated concepts, 45 typed relationships, one saved Kaiming initialization lesson, and one validated unanswered practice question. There are no assessment attempts or fabricated mastery records. Other lecture inventories and lessons can be generated on demand. Transcript associations still need confirmation; the exact exam date and coverage remain unconfirmed. This personal workspace is ignored by Git.

The default Codex provider also exposes controlled conversational assessment, evaluation, lesson-generation, and explanation-saving tools. These validate course ownership and structured outputs. Conversational answer evaluation requires the original answer to appear verbatim in that conversation's user messages. The alternate model API provider supports the dedicated lesson/practice interfaces but does not yet expose the Codex MCP tool loop in normal chat.

Next.js automatic agent-rule and upgrade-rule edits are disabled so the framework cannot rewrite AGENTS.md. The tutor policy now incorporates the user's requested deductive/inductive writing preference: one coherent argument, definitions and examples introduced as needed, substantive headings, and no agent/tool commentary in lessons. The generation prompt applies the same guidance. Existing local lessons were revised with their earlier versions retained; sources, annotations, conversations, and assessment evidence are preserved. Folder imports use relative-path association keys, allowing multiple lectures to contain files named slides.pdf or transcript.txt without mixing them.
