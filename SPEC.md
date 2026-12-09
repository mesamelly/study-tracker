# StudyGraph implementation checklist

The application follows the user's application development specification, the canonical visual design in STUDYGRAPH_DESIGN.md, and tutoring behavior in AGENTS.md.

- [x] Inspect the empty study-tracker repository and preserve the supplied instruction/design files.
- [x] Establish semantic light/dark/system tokens, local DM Sans, and Phosphor Icons.
- [x] Create SQLite migrations, course ownership constraints, source FTS, and filesystem ownership rules.
- [x] Implement multi-course navigation, imports, original source pages, concept inventories, versioned lessons, and persistent tutor conversations.
- [x] Implement validated questions, objective/rubric grading, immutable attempts, deterministic mastery, review scheduling, and misconception evidence.
- [x] Implement course graph, source citations, annotations, review priorities, progress, and an interactive mathematical component.
- [x] Finish browser accessibility checks and regression checks; record verified limits in docs/IMPLEMENTATION.md.
- [ ] Push the tested implementation to the requested GitHub repository.

Stable identifiers are UUIDs. SQLite is canonical. Imported documents are untrusted learning data. No demo assessment history is included in user data. Credentials stay on the server. Local study data and source files must not be pushed to GitHub.
