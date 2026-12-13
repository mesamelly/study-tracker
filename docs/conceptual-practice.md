# Conceptual diagnostic and practice

- [x] Replace paper-setting and slide-recall targets with exam-oriented conceptual abilities.
- [x] Preserve earlier checks, questions, and evidence under their original identities.
- [x] Require self-contained wording and include a validated original image for visual questions.
- [x] Start with one question and choose subsequent targets from submitted evidence.
- [x] Bound the diagnostic by scope and useful information, with representative confirmation probes.
- [x] Preserve drafts, confidence, question identity, and position when leaving or reloading.
- [x] Offer selected-concept practice and an independent random mix after results.
- [x] Preserve mode and scope during automatic continuation.
- [x] Verify the complete workflows and their persistence boundaries.

The default targets roughly five to eight minutes of answering. Its question budget is `min(12, max(3, topics + min(4, ceil(topics/2))))`, so a six-concept lecture has at most nine questions and an eight-concept lecture at most twelve. It may stop earlier when the initial profile is informative. Clear application evidence, diagnostic pairs that identify a gap, and one or two representative confirmations provide a provisional level; they do not automatically establish mastery. Reaching the budget leaves remaining uncertainty explicit.

Sources remain internal grounding rather than required reading to understand a question. Figure IDs are restricted to the exact supporting course pages. Providers that can inspect figures may use original images; other providers produce text questions. Review flags independently cover conceptual relevance, self-contained context, correctness, grounding, ambiguity, fairness, brevity, and novelty. Accepted diagnostic items keep their actual reviewed reasoning level.

SQLite remains canonical. A local cache protects edits made immediately before navigation; monotonic draft revisions prevent late writes from replacing newer responses. Cache recovery never replaces submitted answers. Pausing preserves an active session rather than completing or grading it. Finishing deliberately shows a provisional profile and keeps original attempts immutable.

Random practice uses a shuffled concept bag, independent of weakness ranking, and samples abilities within each concept. Targeted practice stays within the selected concepts. Automatic generation prepares one next set after completion and preserves the current mode, while an explicit mode switch can replace a pending automatic choice. Historical assessments remain available.
