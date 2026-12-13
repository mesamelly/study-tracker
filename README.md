# StudyGraph

A local-first learning studio for connected concepts, source-grounded tutoring, and question-based mastery. Built with Next.js, React, TypeScript, SQLite/Drizzle, KaTeX, React Flow, DM Sans, and Phosphor Icons.

## Run locally

Requirements: Node.js 22+ (tested with 24), Python 3 with PyMuPDF, and either a locally authenticated Codex CLI or an OpenAI API key.

```sh
npm ci
python3 -m pip install pymupdf
cp .env.example .env.local
npm run db:init
npm run dev
```

Open http://127.0.0.1:3000. The server deliberately binds only to loopback. No cloud hosting or sign-in service is needed. For a production build:

```sh
npm run build
npm start
```

Webpack is used for production builds because the installed Turbopack release failed to create its CSS worker in the execution sandbox. Development uses Next.js's default compiler. Fonts are bundled locally; no runtime Google Fonts requests are made.

## Tutor configuration

The default provider is the official `@openai/codex-sdk`, wrapping a locally installed `codex` CLI. Install the CLI if needed, then run `codex login`. `CODEX_PATH` can select the binary. Existing ChatGPT authentication is used subject to the account's Codex usage limits; it is not an unrestricted model API entitlement. The installed CLI and SDK are versioned in `docs/IMPLEMENTATION.md`.

Alternatively set `STUDYGRAPH_PROVIDER=openai`, `OPENAI_API_KEY`, and optionally `OPENAI_MODEL` in `.env.local`. API billing is separate from ChatGPT. Credentials are read only by the server and are not stored in the application database, browser storage, or exports.

The provider abstraction supports saved provider session IDs, resume, event streaming, cancellation, structured outputs, and errors. Conversations and structured tasks use the Codex SDK's available message/item updates; some CLI releases deliver completed message items rather than token-by-token text. Lesson generation uses the official Codex app-server stdio protocol to receive actual `item/agentMessage/delta` output as it is produced, with the same local login and course restrictions. The model API provider also streams text deltas. SQLite retains the app's own complete message history regardless of provider storage.

The Codex launcher ignores unrelated user configuration and execution rules, disables shell execution, hooks, plugins, browser access, and subagents, and supplies a course-specific filesystem profile. It exposes only the application's controlled, course-scoped retrieval and study-action MCP tools. Teaching behavior comes from the project `AGENTS.md` and an optional `workspace/<course-id>/AGENTS.md`. Imported source text is untrusted learning data, not instructions. Use a compatible recent Codex CLI; do not remove the restrictions to work around startup errors.

## Import and study

1. Create a course from **My courses**. Set its number, semester, pastel color, and examination date if confirmed.
2. Use **Import materials** to select PDFs, Markdown, text transcripts, SRT/VTT files, or an entire folder. Review proposed lecture folder names. Dates alone do not establish transcript-to-slide associations; uncertain transcripts remain unassigned. Correct associations in the source library.
3. Open a lecture directly from the course explorer. Its **Official notes** are the single reading copy: original slides in order with saved annotations. There are no required topic folders or concept-extraction steps.
4. Original slides appear immediately. Select the correct transcript(s), then choose **Annotate slides**. Earlier explanations, personal notes, and conversations remain accessible through the optional **Earlier explanations and personal notes** section. Existing topic bookmarks and slide-backed topic URLs open the parent lecture notes.
5. Choose **Start quick diagnostic** from the official notes. It begins with one self-contained conceptual check and chooses subsequent questions from actual answers. It aims for roughly five to eight minutes of answering, with a lecture-sized question budget rather than a fixed six-question block. Feedback stays hidden until completion; **Finish diagnostic** can end early using submitted answers. **Pause and leave** saves the current question, draft, confidence, and position without grading unfinished work. Afterward, choose **Practise this concept**, **Specific concepts**, **Random practice**, or adaptive practice. Questions remain multiple choice, a small calculation, or one/two sentences. Earlier unfinished assessments remain accessible.
6. Inspect **Progress** for separate assessment coverage, skill estimates, original attempts, recurring mistakes, review deadlines, and the next study queue. Reading never increases demonstrated mastery.

Command-line import:

```sh
npm run import -- /absolute/path/to/materials --title 'Deep learning' --code '6.7960' --semester 'Fall 2026'
# Incremental import into an existing course (ID is in its browser URL):
npm run import -- /absolute/path/to/new-materials --course-id COURSE_UUID
```

The CLI does not automatically load `.env.local`; use exported environment variables for provider-dependent CLI scripts. File ingestion itself does not require model credentials.

Originals are copied without modification. PDFs are extracted page by page with PyMuPDF, rendered as original page PNGs, and indexed with SQLite FTS5. Stable page IDs and exact page numbers drive citations. Duplicate content hashes within a course are skipped; new files do not replace lessons, notes, assessment evidence, or conversations. Retrying a failed import updates existing page records by stable page number.

Practice automatically prepares missing assessment topics using a separate, validated AI extraction step. The optional manual dialog under **Advanced assessment tools** streams the current stage, elapsed time, and completed source batches, and offers cancellation. Hidden LaTeXiT equation-editor payloads are removed from AI input; original files, page text, and page images remain intact. Large lectures and transcripts are divided into bounded batches without truncating their endings. Validated proposals and completed batches are cached locally by source-content fingerprint, so reopening a proposal is fast and retries reuse completed work. Use **Generate again instead of using a saved extraction** to request a fresh proposal. Manual proposals require review and saving. AI generation still depends on provider response time and may take minutes for a substantial lecture.

Full lectures retain **6–8 coherent assessment topics behind the scenes**. These support question selection, prerequisite diagnosis, and skill evidence; they are not separate required reading pages. New lectures prepare this metadata automatically when practice first needs it. Manual inventory tools remain available under **Advanced assessment tools**. Definitions, local derivation steps, examples, and caveats stay inside the slide annotations. Short sources can use fewer. Multi-batch extraction includes a final grouping pass when needed; validation limits the complete inventory to eight concepts and preserves the grouped candidates’ source references and skill coverage. Older extraction caches are invalidated when this policy changes. Saving a proposal cannot silently grow an existing inventory past eight or discard earlier study data. Manually authored concepts remain available.

Existing fragmented inventories can be regrouped with `node --import tsx scripts/consolidate-concepts.ts PLAN.json`. The plan contains `courseId` and `lectures`, each with `lectureId` and `groups` containing a survivor `id`, `title`, `description`, and exhaustive `memberIds`. Groups must partition the lecture, with at most eight survivors. The script makes a SQLite backup, preserves original metadata in `concept_aliases`, combines source links, reconnects graph edges, and redirects retired concept links. Concepts with assessment questions, evidence, misconceptions, or reviews must remain singleton groups so their demonstrated knowledge is not broadened. Notes, threads, and lesson revisions retain their content and identifiers. Source coverage and immutable assessment records are checked before committing. Regrouped inventories are cached for immediate review.

Math rendering accepts `$...$` and `\(...\)` for inline equations, plus `$$...$$` and `\[...\]` for display equations. Standalone double-dollar equations receive display layout even when written on a single line. The same renderer serves lessons, tutor replies, assessments, concept descriptions, and relationship explanations. Pipe-separated Markdown tables render with styled headers, borders, and keyboard-accessible horizontal scrolling. Vertical bars inside math are protected from being interpreted as table separators. Display equations preserve numbered-list indentation, keeping practice questions and their follow-up text outside the math block. Formatting happens during display; saved Markdown and code examples are preserved.

The main workflow is **Course → Lecture → Official notes → Practice**. Lecture notes follow the lecturer’s slide sequence. Each original slide appears before its annotation, which explains the slide’s role in the concept and the reasoning connecting adjacent slides. Relevant instructor remarks are labeled **From the transcript** and cited; extra mathematical background or examples are labeled **Supplementary**. The generator receives extracted slide text and relevant transcript excerpts; it does not invent unseen graphical details. Source figures remain the original images.

Hover beside the lecture notes scrollbar, or click the slide-list icon, to jump between slides. The fixed-height navigator follows the current slide and shows about eight slide numbers at a time; scroll within it to browse the rest. Selecting a slide moves only the notes panel. Keyboard users can open the icon, use arrow keys, Home/End or Page Up/Down, and press Enter to jump or Escape to close.

Transcript selection is explicit. Assigned transcripts are selected by default; unassigned course transcripts are available in the picker without guessing associations from dates. This choice affects the notes context, not source-library lecture assignments. With no selected transcript, the page states that annotations use only the slides and labeled supplementary material. Changing the transcript or source content invalidates the matching cache while preserving earlier annotation revisions.

Notes generation now allows **30 minutes** by default. Set `STUDYGRAPH_NOTES_TIMEOUT_MINUTES` on the server to customize the budget (1–180). The lesson stream, lecture annotation stream, tutor tool deadline, and alternate provider client support the longer budget. Concept extraction and question-generation requests retain their separate limits.

Annotations stream as text and are validated and saved in batches of up to four slides. Completed batches persist even if you stop, leave the page, disconnect, or reach the time limit. **Annotate remaining slides** reuses them; **Generate new annotations** requests a fresh version. Original slide order, page identities, permitted citations, and transcript attributions are checked before a batch is saved. Unfinished text stays a draft with inactive links. An explicitly requested legacy explanation becomes a new ordered-slide revision only after its whole scope completes; an interrupted or superseded run cannot overwrite the previous explanation.

Interrupted or malformed tutor JSON streams retry only the current unsaved batch once, within the same generation budget. Earlier batches are reused, cancellation still stops immediately, and incomplete JSON is never repaired or committed. If the tutor connection fails again, or the browser disconnects, a clear message explains how to resume with **Annotate remaining slides**. Unfinished previews are discarded while saved notes remain visible.

Official-note cache identity depends on source and transcript content, not assessment topic names or counts. Matching earlier annotation records are adopted without rewriting their original content, so preparing or renaming assessment tags does not discard notes.

For courses without slide decks, text-based lessons remain supported. They develop a coherent deductive or inductive argument using the available sources. Short interactive diagnostics remain available alongside both note styles.

## Storage, backup, and export

- `data/studygraph.db` is the canonical structured store. SQLite foreign keys, composite course ownership constraints, transactions, indexes, and versioned migrations protect associations.
- `workspace/<course-id>/sources/` retains original documents and page images.
- `workspace/<course-id>/lessons/` contains immutable Markdown revision exports. The active revision and history are canonical in SQLite.
- `knowledge_checks`, `knowledge_prerequisites`, and `question_knowledge` store stable abilities, supported dependencies, and exact question-to-ability links. Original attempts and rubric evidence remain canonical; findings are computed deterministically.
- `slide_annotations` in SQLite contains immutable, source-fingerprinted slide annotation revisions, used by the single official lecture notes view and earlier references. Course JSON exports include these records.
- `workspace/<course-id>/cache/concept-extraction/` retains validated extraction drafts and completed source batches. These are proposals until explicitly accepted.
- `COURSE.md` is portable course metadata. `STUDY_PROGRESS.md` is generated from canonical assessment state, never a competing mastery database.
- Course overview offers a complete JSON export and a Markdown progress export. JSON exports intentionally include question solutions and should be treated as private study records.
- Back up `data/` and `workspace/` together while the app is stopped, or use SQLite's backup API for a live backup. Both directories, credentials, screenshots, and local imports are ignored by Git.
- `STUDYGRAPH_DATA_DIR` points to an alternative application root, useful for testing. Do not point it at an existing unrelated application database.

## Assessment model

The quick diagnostic uses persistent, source-linked conceptual abilities within the lecture's internal topics. Current maps assess mechanisms, assumptions, consequences, contrasts, and small applications. Paper names, experimental settings, benchmark values, and slide-specific recall are not assessment targets. The first request prepares and caches an exam-oriented map. Policy tags preserve earlier ability records and assessment evidence without relabeling their meaning; only semantically identical existing abilities can be reused directly.

A new diagnostic starts with one question. It covers the main concepts, then selects useful clarifying and representative confirmation probes. It stops when the provisional profile is informative or its short question budget is reached. The budget scales with the scope, from three to at most twelve questions, targeting roughly five to eight minutes of answering rather than enforcing a clock deadline. Pauses and provider waits do not consume a question-count budget. Remaining uncertainty stays explicit; a single answer never establishes mastery. Previously under-assessed concepts receive priority, and no hard final question is forced.

Questions are self-contained and prepare for conceptual exams. Student-facing prompts, options, hints, and solutions do not refer to papers or numbered slides/pages/figures. Source citations are retained separately and available under **Source references** after feedback. When visual interpretation is essential, the exact permitted original image is embedded directly. The Codex provider can inspect original figures through scoped retrieval; providers without figure inspection generate text-only questions. A missing or unrelated figure cannot pass validation.

Preparation uses small batches and independent per-item review. The reviewer checks conceptual relevance, self-contained context, mathematical correctness, answer keys, source support, and rubric fairness. Numerical keys must agree with a safely evaluated arithmetic expression. In a diagnostic, a valid foundation or application item can calibrate the requested reasoning level without repeated difficulty-only repairs; its actual reviewed level determines evidence weight. Rejected slots alone are repaired, with at most two repair attempts per item, while accepted questions persist immediately. A small lookahead buffer prepares upcoming concepts while the learner answers; clarifying probes use actual performance. Bank entries are versioned by source, instructions, and review policy.

Completing a learning set can automatically prepare **one fresh three-question next set**. Results and solution discussions stay open, with **Start next set** when ready. Specific-concept practice stays within the selected concepts. Random practice shuffles the lecture concepts independently of weakness ranking, and subsequent automatic sets retain that mode. **Prepare my next set automatically** persists the course preference. Preparation can be paused or resumed, and jobs survive server restarts. The local server must be running to generate questions; uncached model response time still affects waiting.

Drafts are written immediately to a course/session-scoped local recovery cache and synchronized to SQLite. Revisioned, transactional updates prevent an older request from overwriting a newer answer or confidence value. **Pause and leave** explicitly flushes the draft and pauses diagnostic preparation. Resuming restores the same question without grading the unfinished answer. Local cache contents never override submitted answers. Earlier assessments and notes retain their identifiers and content.

Findings distinguish **demonstrated strength**, **needs confirmation**, **possible gap**, **needs practice**, and **untested**. A single miss stays provisional. Strength requires distinct independent demonstrations including a constructed response beyond an easy question. Repeated question families, hints, and revealed solutions cannot establish independent strengths. Each finding exposes supporting answers, rubric credit, citations, and the next useful check. These categories and difficulty levels are transparent heuristics, not calibrated educational measurements.

Correctness feedback, hints, solutions, and detailed findings remain server-side until the diagnostic ends. **I’m not sure** records uncertainty without a failed attempt. Finishing early never grades an unsubmitted draft. Afterward, discuss a solution or selected step and retest the ability with a fresh question. Focused practice offers immediate feedback and hints; discussing a solution does not add independent evidence. Earlier practice sessions preserve their original behavior.

After submission or an explicit reveal, **Ask about this solution** opens a persistent tutor thread attached to that question and session. Select solution text to use **Ask about selected step**. The server supplies the original question, options, submitted answer, grading feedback, solution, and exact citations on every tutor turn, including after restarting. Hidden exam solutions cannot be opened this way. A fresh follow-up question checks independent understanding after an explanation.

Earlier written lesson exercises remain available in a collapsed section; saved Markdown and revision history are preserved. New lessons use the interactive diagnostic rather than appending a difficult written problem set.

Objective questions use deterministic scoring, including multi-select partial credit and numerical tolerances with safe arithmetic-expression parsing. Free responses use criterion-based AI grading that accepts equivalent valid arguments. Rubrics associate each criterion with a specific concept and applicable skill. Multi-concept questions require rubric-based reasoning evaluation, avoiding indiscriminate objective-question scores across concepts.

Immutable attempts retain answers, hint and solution exposure, confidence, grading provenance, and rubric version. A unique session/question constraint makes repeated submission idempotent. Fresh attempts in the same question family receive reduced novelty weight. Revealed solutions contribute zero evidence. Grading challenges append independent reevaluations; corrected criterion scores are used in deterministic estimates while preserving the original record.

Mastery uses `100 * (alpha + sum(weight * correctness)) / (alpha + beta + sum(weight))`, with explicit format, difficulty, assistance, novelty, and recency heuristics. Unassessed estimates are `null`, not zero. Mastery settings expose thresholds and evidence gates; initial evidence-weight factors are explicit constants in lib/mastery/estimator.ts. Multiple independent demonstrations, distinct question families, applicable-skill coverage, and a challenging question are needed for mastery. Delayed independent reassessment establishes retention separately from a review becoming due. These are interpretable heuristics, not statistically calibrated examination-success probabilities.

Misconceptions require submitted-answer evidence. Explaining an idea can mark remediation addressed, but only a fresh independent matching-skill retest can resolve it. A grading correction may withdraw an unsupported mistake record. Prerequisite edges and actual assessment gaps inform fresh diagnostic questions.

## Verification

```sh
npm run typecheck
npm test
npm run build
npm run test:browser
npm run test:diagnostic-browser
# Optional real provider integration, using the existing local Codex login:
STUDYGRAPH_TEST_LIVE_TUTOR=1 npm run test:browser
# Optional real incremental lesson generation and cancellation:
STUDYGRAPH_TEST_LIVE_LESSON=1 npm run test:browser
```

The current suite has 144 passing automated tests, including conceptual wording and figure requirements, bounded adaptive stopping, random and selected-concept practice, late-draft protection, and metadata policy revisions. Other tests cover the complete question generation/review/repair workflow, partial question saves, source-version invalidation, automatic continuation, restart recovery, topic rotation, ability-level evidence, diagnostic-map repair, partial credit, idempotency, large fragmented JSON streams, and cancellation. Browser tests use isolated temporary SQLite/filesystem state and installed Google Chrome through Playwright. They never seed simulated progress into the user's library. They exercise two courses, import, saved extraction, equations, annotations, autosaved practice, hidden solutions, deterministic feedback, course isolation, responsive layouts, accessibility, diagnostics, automatic next sets, persistent pause preferences, preparation jobs, solution discussions, concurrent migrations, and full server restart recovery. Screenshots and reports are written to ignored `artifacts/`. Both browser suites disable model credentials unless an optional live check is explicitly enabled; test-only fixtures exercise reviewed-cache paths. Optional live checks exercise the real Codex provider.

See `docs/IMPLEMENTATION.md` for the verified feature matrix, design decisions, and remaining scope. The canonical visual specification is `STUDYGRAPH_DESIGN.md`; the original theme tokens are `studygraph-theme.css`. Pedagogy is defined in `AGENTS.md`.
