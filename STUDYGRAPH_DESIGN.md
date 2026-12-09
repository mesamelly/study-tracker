# StudyGraph — Visual Design Specification

**Theme:** Soft Studio Blue  
**Purpose:** Implementation-ready design direction for a coding agent  
**Status:** Design proposal; not an implemented or browser-tested application

## 1. Design intent

Build a quiet, inviting personal learning studio: the softness comes from cool powder-blue surfaces, restrained pastel course colors and clear typography, **not** from rounded cards, gradients, or playful decoration. The application should feel like a modern digital textbook crossed with a well-organized desktop workspace. Optimize for hours of reading mathematical material and frequent switching among concepts, lectures, and AI conversations.

User-selected preferences are binding: Soft studio aesthetic, blue accent, sans-serif UI, balanced information density, sharp component shapes, both light and dark appearances. The exact colors, dimensions, DM Sans typeface, Phosphor icon family, and breakpoint choices below are proposed implementation defaults. The revised interface must avoid all-caps UI labels and middle-dot separators. It should also use subtle colored rectangular title treatments where they materially improve scannability and section separation.

### Non-negotiables
- Blue is the global interaction color. Pastels distinguish courses, not actions.
- Flat surfaces, thin dividers, mostly rectangular components; no pill-heavy or glassmorphism aesthetic.
- Content and mathematics take precedence over ornamentation. No oversized dashboard hero, gradient backgrounds, excessive cards, or gratuitous illustrations.
- Preserve the established multi-course hierarchy, persistent concept pages, linked sources, graph navigation, practice, progress and contextual AI chat.
- Support both themes with equal quality and a system-following option. Do not merely invert a light theme.
- Preserve existing functionality, data, routes and tutoring instructions in AGENTS.md. Visual changes must not modify tutoring behavior or study records.
- Introduce subtle colored rectangular title backgrounds ('title blocks') for major headings, panel headings and key content sections to improve scanability without making the interface feel busy or childish.

## 2. Color system

Use the accompanying `studygraph-theme.css` as the copy-ready canonical CSS token set. All tokens are also embedded at the end of this document so the spec is usable by itself. Components reference semantic variables, never literal palette hex values. The selected muted blue (#7194CE) is the decorative brand color; stronger accessible blues serve text links, buttons and selected indicators.

| Role | CSS suffix (prefix `--sg-`) | Light | Dark |
|---|---|---|---|
| App background | bg | #F8FAFD | #171E2B |
| Reading surface | surface | #FFFFFF | #1D2635 |
| Navigation | sidebar | #EFF3FA | #151C29 |
| Tutor / utility panel | panel | #F3F6FB | #192230 |
| Hover surface | hover | #E8EEF7 | #243247 |
| Selected surface | selected | #E3ECFA | #283D5C |
| Main text | text | #243247 | #E8EDF7 |
| Secondary text | muted | #53647C | #A9B8CF |
| Structural divider | border | #D8E1EF | #334258 |
| Control outline | control-border | #65758C | #8499B4 |
| Interactive blue | accent | #365F9F | #A9C5F5 |
| Interactive hover | accent-hover | #294E8B | #C1D6FA |
| Text on primary button | accent-foreground | #FFFFFF | #17243A |
| Brand/decorative blue | blue-decorative | #7194CE | #7194CE |
| Success | success | #28654F | #8BD4B2 |
| Warning | warning | #80520A | #F2C37A |
| Error | danger | #A13645 | #F5A0A9 |

Use semantic status backgrounds with corresponding text. Do not use color alone to distinguish statuses. Pale dividers are only structural; use `control-border` or another sufficiently contrasting treatment when a boundary is necessary to identify an interactive control. Decorative blue is not intended for small text on light backgrounds. Course colors are tinted surfaces with normal text and a folder icon, not alternate text colors.

Course color options (stable per course; user-editable): blue, sage, lavender, rose, sand, cyan. Assign colors deterministically at creation, then store the user's selection. Use the associated `course-*` variables in either theme. Never conflate a course's color with mastery status.

## 3. Typography and geometry

Use DM Sans throughout (system sans-serif fallback). DM Sans has a friendly, geometric character with clear letterforms; keep body text at weight 400 and use 500–600 for navigation and controls. Use native mathematical fonts from KaTeX for equations; monospace only for code, tensor shapes and technical identifiers. No decorative serif UI headings.

| Element | Size | Weight | Line height |
|---|---|---|---|
| Page title | 30px / 1.875rem | 650–700 | 1.2 |
| Section heading | 22px / 1.375rem | 600–650 | 1.3 |
| Subheading | 18px / 1.125rem | 600 | 1.35 |
| Lesson body | 16px / 1rem | 400 | 1.7 |
| App UI / chat | 15px / .9375rem | 400–500 | 1.45–1.65 |
| Navigation / controls | 13–14px | 400–600 | 1.45 |
| Captions / metadata | 12px / .75rem | 400–500 | 1.45 |

Use relative units for type; allow user zoom. Lesson prose should be constrained to about 65–85 characters per line, maximum reading column 760px. Math, wide tables and source figures may occupy the full available width. Prefer margins of 12–16px between paragraphs, 24–32px before major sections, and 8–12px between closely related items.

**Spacing:** 4px base grid; 4, 8, 12, 16, 20, 24, 32, 40, 48px. 24–32px main content padding, 12–16px panel padding, 34px standard tree row, 36px desktop control height. Touch targets at least 44px where touch interaction is expected. Avoid fixed heights on text containers.

**Shape:** radius 0px on structural panels; 2px on tags and compact controls; 4px on buttons, inputs, cards, chat messages; 6px maximum on floating dialogs. No pill buttons except genuinely circular icons, graph nodes or progress markers. Avoid large rounded chat bubbles. Keep shadows off normal surfaces; only subtle elevation on menus, popovers and modal dialogs.

**Icons:** use Phosphor Icons (`@phosphor-icons/react`) instead of Lucide. Use `weight="regular"` and 16px for tree rows and inline controls, 20px for primary navigation, and 24–32px for course-card folder artwork. Reserve `weight="duotone"` for course-folder illustrations, not ordinary controls; use `weight="fill"` sparingly for meaningful toggles such as bookmarks. Use `currentColor` and semantic theme tokens. Keep a single icon family throughout, including existing shadcn controls. Provide accessible names on icon-only buttons; decorative icons are hidden from assistive technology. No emoji in navigation.

**UI copy and separators (required):** Use sentence case for navigation group labels, headings, buttons, tabs, status labels, and metadata. For example, write “My courses”, “Course explorer”, “Quick actions”, and “Lecture 6: Transformers”. Never apply `text-transform: uppercase`, the Tailwind `uppercase` utility, or exaggerated tracking to UI labels. Preserve acronyms and proper names (AI, CNN, PDF, MIT, GPT), source text, equations, code, and user-authored content exactly as appropriate. Remove decorative middle-dot and bullet-like inline separators between metadata fields and navigation links. Use separate rows, whitespace, or a semantic breadcrumb chevron; use commas or colons in natural prose when needed. For example, put “6.7960” and “Fall 2026” on separate lines, display “10 lectures” and “65% assessed” in separate aligned fields, and use “Lecture 8, slide 12” for source metadata. Render “Graph” and “Practice” as individual controls rather than a single punctuated string. Do not replace dots with another ubiquitous decorative separator. This rule does not remove mathematical dot products, decimals in course numbers, legitimate list bullets, or functional graph nodes and grid marks.


## 3A. Readability title blocks and colored rectangles

To improve readability, introduce **subtle colored rectangular containers** around important titles and header-like elements. These should not look like badges or pills; they should read as calm editorial title bands that separate sections and give the eye anchor points.

### Where to use colored title rectangles
Use them selectively in places where they improve scanning speed:

1. **Page titles on major content screens**  
   Example: concept page title, lecture page title, practice page title, progress page title.  
   Treatment: full-width or fit-content rectangular title block with a pale tinted background, 1px border, and normal sentence-case title text.

2. **Section headers inside concept lessons**  
   Example: “Intuition”, “Mathematical derivation”, “Worked example”, “Common mistakes”, “Related concepts”.  
   Treatment: compact rectangular label block above the section content. These should be visually consistent so long concept pages are easy to skim.

3. **Panel headings**  
   Example: “Course explorer”, “AI tutor”, “Source figure”, “Related concepts”.  
   Treatment: low-contrast tinted header strip spanning the width of the container.

4. **Important metadata groupings**  
   Example: mastery state, active concept context, selected source citation, or current practice mode.  
   Treatment: small rectangular emphasis containers, not status pills.

5. **Cards that benefit from a visual heading split**  
   Example: course cards, source cards, practice question cards, conversation summaries.  
   Treatment: optional colored header row inside the card, especially when the card contains multiple information zones.

### Where not to use them
- Do not wrap every tiny heading or label in a colored rectangle.
- Do not use them for ordinary body subparagraphs.
- Do not turn navigation tree rows into boxed tags.
- Avoid stacking many highly saturated colored blocks next to each other.
- Avoid rounded pills, noisy banners, gradients, or “sticky note” styling.

### Visual rules
- Keep the shapes **rectangular and quiet**: 2–4px radius max.
- Use **very light tinted backgrounds** with readable text and a 1px border.
- Prefer a **left accent border** or slightly darker title text instead of stronger fills.
- Differentiate hierarchy by scale:
  - **Level 1 title block**: page titles.
  - **Level 2 title block**: panel and section titles.
  - **Level 3 title block**: inline callout titles or metadata headings.
- Use semantic variants rather than arbitrary per-component styles.

### Recommended variants
| Variant | Use case | Light mode background | Dark mode background |
|---|---|---|---|
| `primary` | Main page or concept title | `--sg-title-primary-bg` | `--sg-title-primary-bg` |
| `secondary` | Section headers and panel headers | `--sg-title-secondary-bg` | `--sg-title-secondary-bg` |
| `course` | Course-specific cards or lecture group titles | corresponding `--sg-course-*` tint | corresponding `--sg-course-*` tint |
| `info` | Context blocks, source context, related content | `--sg-info-bg` | `--sg-info-bg` |

### Example applications
- A concept page opens with a rectangular title block containing the concept title, lecture name, and a small metadata stack below it.
- Each lesson section starts with a compact blue-tinted rectangle labeled “Mathematical derivation” or “Worked example”.
- The AI tutor panel has a shallow tinted rectangular header so it feels structurally separated from messages.
- Practice cards use a lightly tinted header row reading “Question 3” or “Your answer review”.

### Implementation guidance
Create reusable primitives rather than one-off styling:
- `TitleBlock` for major page headings.
- `SectionHeaderBlock` for lesson sections.
- `PanelHeaderBlock` for side panels and cards.
- `InlineInfoBlock` for emphasized metadata or context.

These should accept variants (`primary`, `secondary`, `info`, `course`) and render consistent padding, border, spacing, and typography.

## 4. Application shell

Desktop is the primary study environment. Use one stable global header and three independently scrollable, resizable panels on concept pages.

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ StudyGraph   Course switcher     Search / ⌘K       Theme    Settings    │ 52px
├───────────────────┬───────────────────────────────┬──────────────────────┤
│ Course explorer   │ 6.7960 / Lecture 8 / Init.   │ AI tutor             │
│                   │                               │ Context: Init.      │
│ ▾ Deep Learning   │ Weight initialization         │ Thread selector      │
│   ▸ Lecture 7     │ Overview  Derive  Practice    │                      │
│   ▾ Lecture 8     │ ────────────────────────────  │ You: Why ...?        │
│     Initialization│ The core intuition            │ Tutor: ...           │
│     Normalization │                               │                      │
│     Residuals     │ [Original slide / chart]      │ [Save to notes]      │
│ ▸ NLP             │                               │                      │
│ ▸ Economics       │ Mathematical derivation       │ Quick actions        │
│                   │ [LaTeX equation]              │                      │
│ Graph   Practice  │ Related concepts               │ Ask a question ...   │
└───────────────────┴───────────────────────────────┴──────────────────────┘
       260px                fluid / min 420px                360px
```

- Header: compact wordmark, course switcher, global search, theme/settings. No persistent marketing-style top nav.
- Left sidebar: initial 260px, resize 220–340px; collapsible to a rail. Course folders and lectures form a nested tree, 14px indentation per level. Active row uses blue-tinted background, 2px leading blue rule, medium text weight. Persist expansion and selection by stable ID, not title. Provide visible create-course action and course overflow menu.
- Center: use remaining width, reading surface, breadcrumb, title, subtle metadata, underline-style tabs. Constrain prose while allowing wide figures. Do not wrap every paragraph in a card.
- Right tutor: initial 360px, resize 300–480px; collapsible. Header displays active course/concept, thread selector and history. Keep composer anchored to bottom, messages scroll independently. Preserve draft per thread. If following new tokens, auto-scroll only while user is already near bottom; show jump-to-latest otherwise.
- Resizers: visible divider, larger invisible hit area, accessible keyboard adjustment and collapse controls. Persist widths locally; clamp to viewport. On desktop, restoring a width must not make central content unusably narrow.

### Responsive rules
- >=1280px: three panels by default; allow collapse/resize. Use center minimum 420px, dynamically collapse a panel if enlarged widths no longer fit.
- 1024–1279px: two visible panels by default; tutor or navigation can open as a drawer, user may choose which stays open.
- 768–1023px: center-first layout, side panels as drawers.
- <768px: single column, mobile navigation and tutor full-screen/drawer views. Keep breadcrumbs abbreviated; provide touch targets and no page-level horizontal overflow. Math/code can scroll within their own containers.
- Responsive behavior must work with zoom and keyboard, not just device presets.

## 5. Screen-level direction

### 5.1 Course homepage

Use a simple heading “My courses”, secondary semester/active-course filters, and a visible New course button. Grid of rectangular course cards (3 columns on wide screens, 2 on medium, 1 on small; adjust by available width). Each card has a 32–40px tinted folder icon or a narrow color strip, title, course number/semester, lecture count, optional next exam, and understated progress line. Entire card opens the course; separate keyboard-accessible overflow menu for rename/archive. No fake progress: show “Not assessed” where evidence is absent. Recently studied appears as a compact list below, not a second giant card grid.

### 5.2 Course and lecture pages

Course overview: name, semester, exam information, continue studying, lecture list and scoped shortcuts to graph, practice, source library and progress. Lecture pages contain title, source availability, concise overview and ordered concept list. Expandable tree is the primary navigation; graph is complementary, not mandatory. Use stable routes and breadcrumbs, with back/forward navigation and restore last viewed concept per course. Drag reorder is optional; provide a non-drag alternative. Distinguish missing sources and unfinished lesson generation from an empty course.

### 5.3 Concept lesson

Layout: breadcrumbs, title, mastery/source metadata, tabs (Learn, Derivations, Examples, Practice, Sources), body, related concepts. Use ordinary headings and readable prose. Render original PDF figures with their aspect ratio intact and source captions (lecture, page/slide); allow expand/zoom. In dark mode preserve the original slide background; frame it against dark surfaces rather than inverting or recoloring the image. Use native math display, not rasterized equations. Wide equations get local scrolling and copy-LaTeX action. Preserve original mathematical notation and include accessible math markup where supported.

Learning components:
- Intuition: prose with optional small accent rule, not a large decorative callout.
- Derivation: numbered steps, clear assumptions, equations and explanation underneath. No color-coded math without labels.
- Worked example: flat bordered block, separate input/result and solution reveal when appropriate.
- Exam trap: warning icon, subtle semantic background, precise title; avoid highlighting every sentence.
- Related concepts: compact clickable links with relation labels (prerequisite, alternative, used by, etc.), optionally local graph.
- Text/equation selection: contextual “Ask tutor” action; explicit save and link-to-notes controls; selected context shown in composer as removable rectangular tag.

### 5.4 AI tutor

Use a workspace style, not oversized messenger bubbles. User messages appear in compact blue-tinted rectangular blocks; tutor replies are mostly unboxed prose with markdown, equations, source links and inline code. Header: tutor label, course/concept context, thread dropdown and collapse. Message-level actions: copy, save explanation, open cited source, regenerate if supported. Quick actions: explain simply, derive step by step, worked example, quiz me. Only show available actions and avoid decorative inert buttons. Composer: multiline textarea, send/stop actions, selected-source context and clear busy/error indicators. Stream without reflowing the navigation; retain complete history, restore after reload, and visibly distinguish an interrupted response. Switching courses must not leak context or threads; preserve old sessions separately.

### 5.5 Knowledge graph

Use a subtle dot/grid background, restrained line strokes and rectangular node labels (4px radius); no neon/glow, gradients or constant animation. Default to current-concept neighborhood (1–2 hops), then course/global scopes as explicit switches. Courses use pastel tint, while the selected node uses accent outline and a distinct selected marker. Directed edges use arrows, typed relationship labels on focus/selection; optional dashed cross-course links. Provide legend, search, zoom, fit, minimap for dense views, keyboard navigation and a list alternative. For large graphs, dim unrelated nodes and collapse lecture clusters. Do not use color as the sole way to identify mastery or edge type. Respect saved graph layout, and don't reset pan/zoom on unrelated UI state changes.

### 5.6 Source library and PDF viewer

Compact searchable file list with course and lecture metadata, upload/processing/error state and re-index action. Split-view PDF reader with page thumbnails on demand, page number, zoom and original file access. Citations in notes/chat should open exact page/slide when metadata exists; if missing, state that rather than invent a page. Keep source pages unchanged in both themes. Provide transcription excerpts as selectable text.

### 5.7 Practice and progress

Use clean assessment pages with a single visible primary action. Question text stays prominent; hints and solutions remain collapsed until requested. Options use rectangular rows, clear selected states and radio/checkbox semantics. Provide written grading feedback, not only green/red. For progress, show the four evidence dimensions (recognize/explain/calculate/derive) and not-assessed status. Use slim bars, plain numbers, and a table/list for lecture coverage; avoid oversized gamified scores or visual clutter. Do not fabricate mastery or infer mastery from time spent reading.

## 6. Component states and accessibility

| Component | Default | Hover / active | Focus / disabled |
|---|---|---|---|
| Primary button | accent + accent-foreground | accent-hover | 2px focus outline; disabled via real disabled state and subdued style |
| Secondary button | surface, text, control-border | hover surface | same focus; no elevation |
| Text link | accent; underline in prose | stronger underline | visible focus |
| Input / select | surface, control-border | accent on focus | labelled; errors with text and icon |
| Navigation row | transparent | hover; selected uses selected tint + accent rule | keyboard focus separate from selection |
| Modal / popover | surface + border | no decorative hover | focus trap for modal, Escape, return focus |
| Tabs | muted label | accent underline + stronger text | keyboard arrow navigation, proper tab semantics |

Target WCAG 2.2 AA contrast (4.5:1 normal text, 3:1 large text and essential non-text indicators where applicable), keyboard-only navigation, semantic headings and landmarks, accessible tree/tabs/dialog semantics, `aria-live` for concise streaming status rather than every token, and reduced-motion support. Check actual rendered foreground/background combinations including hover, selected, disabled and chart states. The main foreground/muted/accent pairs have been numerically checked against the core surfaces, but this is not a full accessibility audit.

Charts: use semantic series tokens, text labels and legends, dashed/solid lines or markers as needed. Include table/summary for important quantitative plots. Use chart axis labels in muted text rather than decorative blue. Keep animation short (140ms) and respect `prefers-reduced-motion`. No animated background.

Loading: skeleton with matching dimensions for lesson/file list; use explicit indexing/generation status, allow cancellation/retry if supported. Empty states: brief actionable text, no decorative illustration. Error: retain input and previous content; show meaningful error and recovery action. Never replace saved content with a spinner while generating a revision.

## 7. Technical integration instructions

Assume the proposed Next.js / React / TypeScript / Tailwind / shadcn-style stack; inspect the actual repo first and adapt to its existing versions and component conventions. Do not replace a working stack just to match this document.

1. Import `studygraph-theme.css` once in the global stylesheet or copy the embedded CSS into the existing theme stylesheet. Establish `--sg-*` as canonical design tokens. Do not spread hex colors through components.
2. Map existing Tailwind and shadcn semantic roles (`background`, `foreground`, `card`, `muted`, `muted-foreground`, `primary`, `primary-foreground`, `border`, `input`, `ring`) to the corresponding tokens. Use the syntax appropriate for the installed Tailwind version. Existing shadcn components that expect HSL channels must be adapted to full CSS colors, not wrapped blindly in `hsl()`. For example `background: var(--sg-bg)`; `color: var(--sg-text)`; `border-color: var(--sg-control-border)` for form controls.
3. Build a theme provider for `light | dark | system`, persist choice in local storage or a cookie and apply resolved `data-theme="light"` or `data-theme="dark"` on the document root before paint. If system mode is active, listen to `matchMedia('(prefers-color-scheme: dark)')` changes. Use a small pre-hydration script or server-rendered cookie-aware setup compatible with the app's CSP; avoid flash/hydration mismatch. Keep native form controls synchronized via `color-scheme`.
4. Load DM Sans with the existing font pipeline. For Next.js App Router, use `DM_Sans` from `next/font/google` with `subsets: ['latin']`, `display: 'swap'`, and `variable: '--font-dm-sans'`, and apply its variable class to the root `html` element. Use the variable font and retain the system fallback; for offline builds use a properly licensed local font supplied by the project. Do not introduce a third-party runtime font request. Keep KaTeX's math fonts intact.
5. Create or adapt reusable components: `AppShell`, `CourseTree`, `CourseCard`, `Breadcrumbs`, `ResizablePanel`, `LessonContent`, `SourceFigure`, `MathBlock`, `TutorPanel`, `ChatMessage`, `StatusLabel`, `ConceptGraph`, `ThemeSwitcher`. Use one component for both appearances. Keep existing accessible primitives but migrate their icon imports to Phosphor. Follow the icon and UI copy rules below. Add `TitleBlock`, `SectionHeaderBlock`, `PanelHeaderBlock`, and `InlineInfoBlock` primitives for the colored-rectangle readability system.
6. Use Markdown and KaTeX rendering with safe sanitization and no arbitrary executable HTML from agent output. Preserve source citation links and typed links to concepts. Configure graph/chart libraries to use resolved CSS tokens; if a canvas renderer cannot read variables, resolve them via `getComputedStyle` and update when theme changes. Keep original source images unchanged.
7. Persist theme, panel widths, expansion state, course color and last-viewed concept with the appropriate existing storage layer. Do not move study data or provider secrets into localStorage. Keep accessibility labels, keyboard shortcuts and focus management intact.
8. Integrate in small vertical slices: theme/shell → course dashboard and tree → concept and tutor → graph/sources/practice/progress. Reuse current application behavior. No mock data shipped as real user history or mastery. Don't build a separate app if one already exists.


### Typography, copy and icon migration

- Remove previous Inter font imports and competing `font-sans` definitions; map the framework sans-serif role to `--sg-font-sans`. Do not globally override mathematical or monospace fonts.
- Install with the project's existing package manager (npm example: `npm install @phosphor-icons/react`). Import named icons, not the whole library. For server components follow the library's SSR entry point guidance. Reference: https://github.com/phosphor-icons/react.
- Use a shared icon wrapper or client-side `IconContext.Provider` with `size: 20`, `weight: 'regular'`, and `color: 'currentColor'`. Explicitly set smaller icons in the tree. Example imports: `FolderIcon`, `FolderOpenIcon`, `BookOpenIcon`, `GraphIcon`, `ChatCircleIcon`, `MagnifyingGlassIcon`, `CaretRightIcon`, `CaretDownIcon`, `SunIcon`, `MoonIcon`, and `GearIcon`. Verify named exports against the installed version. Migrate icons in menus, dialogs, tabs, and existing UI primitives too. Remove Lucide dependencies only after confirming no imports remain; do not break working controls.
- Audit UI-owned string literals and dynamic metadata formatters for all-caps labels and middle-dot separators. Remove the CSS uppercase utility and excessive letter spacing where used for section labels. Keep normal casing and punctuation in imported materials and generated learning content. For repeated metadata, use a wrapping flex/grid layout with `gap`, or separate lines, not `join('\u00b7')` or CSS pseudo-element punctuation.
- Suggested label styles: 13px, weight 500–600, normal casing and normal tracking for group headings; 12px, weight 400–500 for secondary metadata. Use semantic headings rather than visually shouting section labels.

### Suggested component CSS (illustrative, not required to replace existing styles)

```css
.sg-primary {
  background: var(--sg-accent);
  color: var(--sg-accent-foreground);
  min-height: var(--sg-control-height);
  border-radius: var(--sg-radius-md);
  padding: 0 var(--sg-space-3);
  font-weight: 600;
  transition: background var(--sg-transition);
}
.sg-primary:hover:not(:disabled) { background: var(--sg-accent-hover); }
.sg-tree-row[aria-current='page'] {
  background: var(--sg-selected);
  box-shadow: inset 2px 0 var(--sg-accent);
  color: var(--sg-text);
  font-weight: 600;
}
.sg-lesson-prose {
  max-width: var(--sg-reading-width);
  margin-inline: auto;
  font-size: var(--sg-text-reading);
  line-height: var(--sg-line-reading);
}
.sg-math-scroll { overflow-x: auto; max-width: 100%; padding-block: 8px; }
```


### Additional title block CSS guidance

```css
.sg-title-block {
  display: flex;
  flex-direction: column;
  gap: var(--sg-space-2);
  padding: var(--sg-space-4) var(--sg-space-5);
  background: var(--sg-title-primary-bg);
  border: 1px solid var(--sg-title-primary-border);
  border-left: 4px solid var(--sg-accent);
  border-radius: var(--sg-radius-md);
}
.sg-title-block--secondary {
  background: var(--sg-title-secondary-bg);
  border-color: var(--sg-title-secondary-border);
  border-left-width: 3px;
}
.sg-panel-header-block {
  padding: var(--sg-space-3) var(--sg-space-4);
  background: var(--sg-title-secondary-bg);
  border-bottom: 1px solid var(--sg-title-secondary-border);
}
.sg-inline-info-block {
  padding: var(--sg-space-3) var(--sg-space-4);
  background: var(--sg-info-bg);
  border: 1px solid var(--sg-border);
  border-left: 3px solid var(--sg-accent);
  border-radius: var(--sg-radius-sm);
}
```

## 8. Acceptance checklist

Before calling the design implemented, test the actual application, not only isolated mockups.

- [ ] All selected preferences are visible: soft blue studio, sans-serif UI, balanced spacing, sharp geometry, light and dark.
- [ ] Major headings, section titles, and panel headers use subtle colored rectangles where helpful, with consistent hierarchy and without visual clutter.
- [ ] DM Sans is loaded in both themes; mathematical fonts and code styles remain intact.
- [ ] All UI-owned headings, labels, tabs and controls use sentence case (with proper nouns and acronyms preserved); no uppercase utility or decorative middle-dot metadata separators remain.
- [ ] Phosphor is used consistently across navigation and UI primitives; icons remain accessible and correctly sized in both themes.
- [ ] Theme persists after reload; system mode follows OS; no noticeable incorrect-theme flash.
- [ ] At 1440px, course tree, lesson and tutor fit and scroll independently; at 1024px and 390px, navigation and tutor remain accessible without page overflow.
- [ ] Two courses can be expanded, switched and reopened without mixing chat or source scope; selected location and panel sizes restore correctly.
- [ ] Long lecture names, long streamed responses, long equations, tables and tall source slides remain readable.
- [ ] Original PDF figures retain contrast, labels and proportions in both themes.
- [ ] Graph nodes, edges and labels stay legible; selected node and status are distinguishable without color alone.
- [ ] Buttons, tree, tabs, theme menu, drawers and resizers work with keyboard; focus is always visible.
- [ ] Empty, loading, error, disabled, selected and interrupted-stream states are handled.
- [ ] Check WCAG contrast with automated tooling and manual review, including theme-specific graph and chart styles.
- [ ] No regressions to tutor streaming, saved messages, source links, existing course data or practice flow.
- [ ] Capture light/dark screenshots of course dashboard and concept workspace at desktop size; inspect mobile screenshots. If browser testing is unavailable, disclose what remains unverified.

## 9. Coding agent handoff

Read this file and existing AGENTS.md and SPEC.md (if present). Treat this spec as the visual source of truth; preserve functional and tutoring requirements from those files. Inspect the current project and report which components already exist. Implement the theme using shared semantic tokens first, then apply the design to real pages without replacing working functionality. Prioritize the course dashboard, hierarchical explorer, concept lesson and persistent tutor before polishing the graph and secondary views. Use existing fixtures for tests only. Report files changed, tests run, screenshots generated, and deviations or blockers. Do not claim features are complete until verified.

## Appendix A — Canonical CSS design tokens

The following matches `studygraph-theme.css`. Maintain a single copy in the application; the appendix exists for portability.

```css
/* StudyGraph / Soft Studio Blue — canonical theme tokens.
   Load once in the root stylesheet. Use semantic tokens in components. */
:root {
  color-scheme: light;
  --sg-bg: #F8FAFD;
  --sg-surface: #FFFFFF;
  --sg-sidebar: #EFF3FA;
  --sg-panel: #F3F6FB;
  --sg-hover: #E8EEF7;
  --sg-selected: #E3ECFA;
  --sg-text: #243247;
  --sg-muted: #53647C;
  --sg-border: #D8E1EF;
  --sg-control-border: #65758C;
  --sg-accent: #365F9F;
  --sg-accent-hover: #294E8B;
  --sg-accent-foreground: #FFFFFF;
  --sg-blue-decorative: #7194CE;
  --sg-focus: #365F9F;
  --sg-success: #28654F;
  --sg-success-bg: #E5F4ED;
  --sg-warning: #80520A;
  --sg-warning-bg: #FCF1DB;
  --sg-danger: #A13645;
  --sg-danger-bg: #FBE9EC;
  --sg-info: #365F9F;
  --sg-info-bg: #E3ECFA;
  --sg-graph-edge: #8798AE;
  --sg-graph-grid: #E1E8F2;
  --sg-series-1: #365F9F;
  --sg-series-2: #28654F;
  --sg-series-3: #80520A;
  --sg-series-4: #A13645;
  --sg-series-5: #74569B;
  --sg-course-blue: #DEE9FA;
  --sg-course-sage: #DEEEE5;
  --sg-course-lavender: #EAE4F5;
  --sg-course-rose: #F5E3E8;
  --sg-course-sand: #F3E9D8;
  --sg-course-cyan: #DDEFF2;
  --sg-shadow-popover: 0 4px 16px #24324712;
  --sg-font-sans: var(--font-dm-sans, 'DM Sans'), system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  --sg-font-mono: ui-monospace, 'SFMono-Regular', Consolas, monospace;
  --sg-radius-none: 0px;
  --sg-radius-sm: 2px;
  --sg-radius-md: 4px;
  --sg-radius-lg: 6px;
  --sg-space-1: 4px;
  --sg-space-2: 8px;
  --sg-space-3: 12px;
  --sg-space-4: 16px;
  --sg-space-5: 20px;
  --sg-space-6: 24px;
  --sg-space-8: 32px;
  --sg-space-10: 40px;
  --sg-space-12: 48px;
  --sg-text-xs: 0.75rem;
  --sg-text-sm: 0.8125rem;
  --sg-text-base: 0.9375rem;
  --sg-text-reading: 1rem;
  --sg-text-h3: 1.125rem;
  --sg-text-h2: 1.375rem;
  --sg-text-h1: 1.875rem;
  --sg-line-ui: 1.45;
  --sg-line-reading: 1.7;
  --sg-header-height: 52px;
  --sg-sidebar-width: 260px;
  --sg-tutor-width: 360px;
  --sg-reading-width: 760px;
  --sg-row-height: 34px;
  --sg-control-height: 36px;
  --sg-transition: 140ms ease;
}
:root[data-theme='dark'] {
  color-scheme: dark;
  --sg-bg: #171E2B;
  --sg-surface: #1D2635;
  --sg-sidebar: #151C29;
  --sg-panel: #192230;
  --sg-hover: #243247;
  --sg-selected: #283D5C;
  --sg-text: #E8EDF7;
  --sg-muted: #A9B8CF;
  --sg-border: #334258;
  --sg-control-border: #8499B4;
  --sg-accent: #A9C5F5;
  --sg-accent-hover: #C1D6FA;
  --sg-accent-foreground: #17243A;
  --sg-blue-decorative: #7194CE;
  --sg-focus: #A9C5F5;
  --sg-success: #8BD4B2;
  --sg-success-bg: #203D34;
  --sg-warning: #F2C37A;
  --sg-warning-bg: #423523;
  --sg-danger: #F5A0A9;
  --sg-danger-bg: #492B36;
  --sg-info: #A9C5F5;
  --sg-info-bg: #283D5C;
  --sg-graph-edge: #8195B0;
  --sg-graph-grid: #29374A;
  --sg-series-1: #A9C5F5;
  --sg-series-2: #8BD4B2;
  --sg-series-3: #F2C37A;
  --sg-series-4: #F5A0A9;
  --sg-series-5: #C5ADEA;
  --sg-course-blue: #2B405E;
  --sg-course-sage: #29443B;
  --sg-course-lavender: #3B3450;
  --sg-course-rose: #49323E;
  --sg-course-sand: #44392C;
  --sg-course-cyan: #24434C;
  --sg-shadow-popover: 0 4px 16px #00000035;
}
/* Resolve system preference in the theme provider. Set data-theme to
   'light' or 'dark' before first paint. Without it, tokens default to light. */
html { background: var(--sg-bg); color: var(--sg-text); }
body { font-family: var(--sg-font-sans); font-size: var(--sg-text-base); line-height: var(--sg-line-ui); }
:focus-visible { outline: 2px solid var(--sg-focus); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  :root { --sg-transition: 0ms; }
}

/* UI-owned labels and metadata only; leave lesson/source content untouched. */
.sg-section-label {
  font-size: var(--sg-text-sm);
  font-weight: 600;
  text-transform: none;
  letter-spacing: normal;
  color: var(--sg-muted);
}
.sg-metadata {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--sg-space-1) var(--sg-space-3);
  font-size: var(--sg-text-xs);
  color: var(--sg-muted);
}
.sg-metadata--stacked {
  flex-direction: column;
  align-items: flex-start;
  gap: var(--sg-space-1);
}
```
