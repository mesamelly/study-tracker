# Automatic, topic-balanced practice

Implementation checklist:

- [x] Review each question separately, preserve accepted questions, repair only rejected targets.
- [x] Bind question metadata on the server, use bounded source packets, record timing and review provenance.
- [x] Version the question bank by source and instruction content; never repeat answered questions in fresh sets.
- [x] Rotate topic, ability, and reasoning-level coverage across sessions; adapt subsequent sets to submitted evidence.
- [x] Persist resumable generation jobs; start an initial diagnostic after the first reviewed batch.
- [x] Automatically prepare one next set after completion, with results and solutions still available.
- [x] Group findings by topic and expose assessment coverage separately from demonstrated understanding.
- [x] Verify the complete rejection/repair, cancellation, restart, and automatic continuation workflows.

The existing concepts are broad internal lecture topics. Knowledge checks name specific abilities within each topic. Immutable attempts and rubric evidence remain canonical; reading and generation do not increase mastery. Existing notes and active assessments remain available.

Only reviewed question text may reach an assessment. Solutions and grading keys remain server-side until submission or explicit reveal. Difficulty is a reasoning-level heuristic, not a calibrated measure. A valid easier draft is saved at its reviewed level and a new candidate is prepared for the original target.

Background work is bounded by explicit practice intent. Completing a set prepares one child set; it does not start an endless chain. A learner can pause preparation. Jobs and accepted question records survive restarts; source fingerprints prevent stale unused questions from being selected.
