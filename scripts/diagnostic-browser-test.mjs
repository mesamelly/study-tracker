import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const cwd = process.cwd(),
  root = await fs.mkdtemp(
    path.join(os.tmpdir(), "studygraph-diagnostic-browser-"),
  );
const env = {
  ...process.env,
  STUDYGRAPH_DATA_DIR: root,
  STUDYGRAPH_PROVIDER: "openai",
  OPENAI_API_KEY: "",
};
const url = "http://127.0.0.1:3102",
  errors = [],
  checks = [],
  violations = [];
let browser, server, page;
function launch() {
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3102",
    ],
    { cwd, env, stdio: "ignore" },
  );
}
async function ready() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error("Diagnostic test server did not start");
}
async function action(action, payload) {
  const response = await fetch(url + "/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
  });
  const result = await response.json();
  assert.ok(response.ok, result.error);
  return result.data;
}
async function audit(name) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  violations.push(
    ...result.violations.map((v) => ({
      screen: name,
      id: v.id,
      targets: v.nodes.map((n) => n.target),
    })),
  );
}
await fs.mkdir("artifacts", { recursive: true });
try {
  const seed = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `
import {id,now,run,one} from './lib/db/index.ts';
import {createCourse} from './lib/store.ts';
import {ingestBuffer} from './lib/ingest.ts';
import {saveCheckInventory} from './lib/assessment/knowledge.ts';
import {screeningPlan} from './lib/assessment/diagnostic.ts';
import {createAssessment} from './lib/assessment/engine.ts';
import {saveReviewedFixture as saveQuestion} from './tests/fixtures/reviewed-question.ts';
const course=createCourse({title:'Diagnostic test course',code:'Test'}),other=createCourse({title:'Independent course'}),lecture=id();
run('INSERT INTO lectures VALUES(?,?,?,?)',lecture,course,'Lecture 1: Chain rule',0);
const concepts=Array.from({length:6},(_,i)=>{const cid=id();run('INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)',cid,course,lecture,'Derivative topic '+(i+1),'["conceptual","application"]',now());return cid;});
const source=await ingestBuffer(course,'derivative-notes.md',Buffer.from('Local derivatives multiply along a path. Contributions add where paths meet. For local factors 2 and 3, the product is 6.'),lecture);
const page=one('SELECT id FROM source_pages WHERE source_id=?',source.id).id;
for(const cid of concepts)run('INSERT INTO concept_sources VALUES(?,?,?)',course,cid,page);
const checks=saveCheckInventory(course,concepts,{checks:concepts.flatMap((conceptId,i)=>[
 {key:'identify-'+i,conceptId,title:'Identify local derivative factors '+(i+1),description:'Distinguish the individual local derivative factors before composing them.',skill:'conceptual',pageIds:[page],prerequisites:[]},
 {key:'calculate-'+i,conceptId,title:'Compute the local derivative product '+(i+1),description:'Calculate the product of two local derivatives along one computation path.',skill:'application',pageIds:[page],prerequisites:['identify-'+i]}
])});
const citation='[Notes](/?course='+course+'&view=sources&source='+source.id+'&page=1)';
function question(check,level,purpose,constructed){return saveQuestion(course,{knowledgeId:check.id,purpose,prompt:'For local derivative factors 2 and 3, what is their product?',conceptIds:[check.concept_id],format:constructed?'numerical':'single_select',difficulty:level,family:id(),options:constructed?[]:['6','5','1'],solution:'Multiply the local derivatives: 2 times 3 equals 6.',rubric:[{id:'core',description:'Compute the local derivative product',points:1,conceptId:check.concept_id,skill:check.skill}],hints:['Multiply the two factors.'],citations:[citation],numericAnswer:constructed?6:null,tolerance:constructed?0:null,unit:null,correctOptions:constructed?[]:[0],focus:check.title,expectedResponse:constructed?'one_value':'choice'});}
const plan=screeningPlan(course,concepts,lecture);
const questions=plan.targets.map(target=>question(checks.find(c=>c.id===target.knowledgeId),target.difficulty,'screen',target.responseStyle==='constructed'));
const session=createAssessment(course,questions,'learning',undefined,plan);
// Only the isolated test database contains these fixture questions. A real
// provider is deliberately unavailable, so accidental generation fails visibly.
for(const check of checks)for(const purpose of ['screen','isolate','prerequisite','confirm','apply'])for(const level of ['easy','medium','hard'])for(const constructed of [true,false])for(let i=0;i<6;i++)question(check,level,purpose,constructed);
const emptyLecture=id();
run('INSERT INTO lectures VALUES(?,?,?,?)',emptyLecture,course,'Lecture 2: Concepts not yet prepared',1);
await ingestBuffer(course,'unprepared-lecture.md',Buffer.from('Local derivatives compose along a computation path.'),emptyLecture);
console.log(JSON.stringify({course,other,lecture,session,emptyLecture,concepts}));
`,
    ],
    { cwd, env, encoding: "utf8" },
  );
  assert.equal(seed.status, 0, seed.stderr);
  const fixture = JSON.parse(seed.stdout);
  launch();
  await ready();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(
    url +
      "/?view=practice&course=" +
      fixture.course +
      "&lecture=" +
      fixture.lecture +
      "&session=" +
      fixture.session,
  );
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  for (let index = 0; index < 10; index++) {
    await page
      .getByRole("heading", { name: "Question " + (index + 1), exact: true })
      .waitFor();
    const session = await action("assessment", {
        courseId: fixture.course,
        sessionId: fixture.session,
      }),
      q = session.questions[index];
    assert.equal(q.solution, null);
    assert.equal(q.feedback, null);
    assert.equal(session.knowledgeProfile, null);
    assert.equal(session.insights, null);
    if (index === 2) {
      await page
        .getByRole("button", { name: "I’m not sure", exact: true })
        .click();
    } else {
      const correct = index !== 1 && index !== 4;
      if (q.format === "numerical")
        await page
          .getByLabel("Your answer", { exact: true })
          .fill(correct ? "6" : "5");
      else
        await page
          .getByRole("radio", { name: correct ? "6" : "5", exact: true })
          .check();
      if (index === 6) {
        await page.waitForTimeout(800);
        await page.reload();
        await page
          .getByRole("heading", { name: "Question 7", exact: true })
          .waitFor();
        if (q.format === "numerical")
          assert.equal(
            await page.getByLabel("Your answer", { exact: true }).inputValue(),
            correct ? "6" : "5",
          );
      }
      await page
        .getByLabel("Confidence (optional)", { exact: true })
        .selectOption(index === 0 ? "1" : "3");
      await page
        .getByRole("button", { name: "Submit answer", exact: true })
        .click();
      await page
        .getByText(
          "Answer saved. Feedback is held until the diagnostic ends.",
          { exact: true },
        )
        .waitFor();
    }
    assert.equal(
      await page.getByText("Reference solution", { exact: true }).count(),
      0,
    );
    if (index === 0) {
      const snapshot = await action("snapshot", { courseId: fixture.course });
      assert.equal(snapshot.attempts.length, 0);
      const blocked = await fetch(url + "/api/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "expose",
          payload: {
            courseId: fixture.course,
            sessionId: fixture.session,
            questionId: q.id,
            kind: "solution",
          },
        }),
      });
      assert.equal(blocked.status, 400);
    }
    if (index < 9)
      await page
        .getByRole("button", {
          name: index >= 5 ? "Next diagnostic check" : "Next question",
          exact: true,
        })
        .click();
  }
  await page
    .getByRole("button", { name: "See my knowledge profile", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your knowledge profile", exact: true })
    .waitFor();
  const completed = await action("assessment", {
    courseId: fixture.course,
    sessionId: fixture.session,
  });
  assert.equal(completed.questions.length, 10);
  assert.equal(completed.status, "completed");
  assert.ok(completed.knowledgeProfile.some((c) => c.state === "untested"));
  assert.equal(completed.questions.filter((q) => q.submitted).length, 9);
  assert.equal(completed.practiceState.preparationError, null);
  checks.push(
    "Six mixed-difficulty checks followed by four answer-dependent checks, hidden feedback, uncertainty without failure and restart-safe draft/position",
  );
  for (const theme of ["light", "dark"]) {
    await page.getByLabel("Appearance", { exact: true }).selectOption(theme);
    await page.screenshot({
      path: "artifacts/knowledge-profile-" + theme + ".png",
      fullPage: true,
    });
    await audit(theme);
  }
  // Finishing prepares a fresh child set while the parent results stay open.
  await page
    .getByRole("button", { name: "Start next set", exact: true })
    .waitFor();
  const automaticParent = await action("assessment", {
    courseId: fixture.course,
    sessionId: fixture.session,
  });
  assert.equal(automaticParent.nextSet.status, "ready");
  const nextId = automaticParent.nextSet.sessionId;
  assert.notEqual(nextId, fixture.session);
  await page
    .getByRole("button", { name: "Start next set", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  for (let index = 0; index < 3; index++) {
    const child = await action("assessment", {
        courseId: fixture.course,
        sessionId: nextId,
      }),
      q = child.questions[index];
    assert.equal(q.solution, null);
    if (q.format === "numerical")
      await page.getByLabel("Your answer", { exact: true }).fill("6");
    else await page.getByRole("radio", { name: "6", exact: true }).check();
    await page
      .getByRole("button", { name: "Submit answer", exact: true })
      .click();
    if (index < 2) {
      await page.getByText("Reference solution", { exact: true }).waitFor();
      await page
        .getByRole("button", { name: "Next question", exact: true })
        .click();
      await page
        .getByRole("heading", { name: `Question ${index + 2}`, exact: true })
        .waitFor();
    }
  }
  await page
    .getByRole("heading", { name: "Your knowledge profile", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Start next set", exact: true })
    .waitFor();
  const completedChild = await action("assessment", {
    courseId: fixture.course,
    sessionId: nextId,
  });
  assert.equal(completedChild.status, "completed");
  assert.equal(completedChild.questions.filter((q) => q.submitted).length, 3);
  assert.ok(completedChild.nextSet.sessionId);
  await action("finishAssessment", {
    courseId: fixture.course,
    sessionId: nextId,
  });
  const sameChild = await action("assessment", {
    courseId: fixture.course,
    sessionId: nextId,
  });
  assert.equal(sameChild.nextSet.id, completedChild.nextSet.id);
  await page
    .getByLabel("Prepare my next set automatically", { exact: true })
    .uncheck();
  await page.reload();
  await page
    .getByRole("heading", { name: "Your knowledge profile", exact: true })
    .waitFor();
  assert.equal(
    await page
      .getByLabel("Prepare my next set automatically", { exact: true })
      .isChecked(),
    false,
  );
  checks.push(
    "Automatic next sets use submitted performance, complete on the last answer, preserve results and hidden keys, and deduplicate repeated completion; pause persists",
  );
  await page.goto(
    `${url}/?view=practice&course=${fixture.course}&lecture=${fixture.lecture}&session=${fixture.session}`,
  );
  await page
    .getByRole("heading", { name: "Your knowledge profile", exact: true })
    .waitFor();
  await page.locator(".knowledge-finding summary").first().click();
  await page
    .getByRole("heading", { name: "Supporting evidence", exact: true })
    .waitFor();
  await page.screenshot({
    path: "artifacts/knowledge-evidence-dark.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Practise this ability", exact: true })
    .first()
    .click();
  await page
    .getByRole("heading", { name: "Focused practice", exact: true })
    .waitFor();
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  const focusedId = new URL(page.url()).searchParams.get("session"),
    focused = await action("assessment", {
      courseId: fixture.course,
      sessionId: focusedId,
    });
  assert.equal(
    new Set(focused.practicePlan.targets.map((t) => t.knowledgeId)).size,
    1,
  );
  assert.ok(
    focused.questions.every(
      (q) => !completed.questions.some((old) => old.id === q.id),
    ),
  );
  if (focused.questions[0].format === "numerical")
    await page.getByLabel("Your answer", { exact: true }).fill("6");
  else await page.getByRole("radio", { name: "6", exact: true }).check();
  await page
    .getByRole("button", { name: "Submit answer", exact: true })
    .click();
  await page.getByText("Reference solution", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: "Ask about this solution", exact: true })
    .click();
  await page.getByLabel("Ask your tutor", { exact: true }).waitFor();
  await page.waitForFunction(() =>
    document
      .querySelector("#tutor-draft")
      ?.value.includes("Please explain the solution"),
  );
  checks.push(
    "Specific findings show original evidence and citations; focused practice uses fresh questions for the chosen ability and supports solution discussions",
  );
  // A source-versioned unused bank serves the initial diagnostic without a provider.
  const warmJob = await action("startPractice", {
    courseId: fixture.course,
    lectureId: fixture.lecture,
    kind: "diagnostic",
    count: 6,
  });
  await page.goto(
    `${url}/?view=practice&course=${fixture.course}&lecture=${fixture.lecture}&job=${warmJob.id}`,
  );
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  const warmId = new URL(page.url()).searchParams.get("session");
  assert.ok(warmId);
  const warm = await action("assessment", {
    courseId: fixture.course,
    sessionId: warmId,
  });
  assert.equal(warm.generation.status, "ready");
  assert.equal(warm.questions.length, 1);
  assert.equal(warm.practicePlan.conceptualPolicy, 3);
  assert.ok(warm.practicePlan.diagnosticBudget.maxQuestions <= 12);
  assert.ok(
    warm.questions.every((q) => q.solution === null && q.feedback === null),
  );
  for (const theme of ["light", "dark"]) {
    await page.getByLabel("Appearance", { exact: true }).selectOption(theme);
    await page.screenshot({
      path: `artifacts/conceptual-diagnostic-${theme}.png`,
      fullPage: true,
    });
    await audit("conceptual-diagnostic-" + theme);
  }
  await page.getByRole("radio", { name: "6", exact: true }).check();
  await page
    .getByRole("button", { name: "Pause and leave", exact: true })
    .click();
  await page.waitForURL((u) => u.searchParams.get("view") === "lecture");
  const paused = await action("assessment", {
    courseId: fixture.course,
    sessionId: warmId,
  });
  assert.equal(paused.practiceState.paused, true);
  assert.equal(paused.questions[0].submitted, false);
  assert.equal(paused.responses[paused.questions[0].id], "[0]");
  const draftRevision = (paused.practiceState.draftRevision || Date.now()) + 1;
  await action("draftAnswers", {
    courseId: fixture.course,
    sessionId: warmId,
    responses: paused.responses,
    confidence: {},
    revision: draftRevision,
  });
  await action("draftAnswers", {
    courseId: fixture.course,
    sessionId: warmId,
    responses: { [paused.questions[0].id]: "[1]" },
    confidence: {},
    revision: draftRevision - 1,
  });
  const orderedDraft = await action("assessment", {
    courseId: fixture.course,
    sessionId: warmId,
  });
  assert.equal(orderedDraft.responses[paused.questions[0].id], "[0]");
  checks.push(
    "An older draft arriving late cannot overwrite the latest saved answer",
  );
  await page
    .getByRole("button", { name: "Resume lecture practice", exact: true })
    .first()
    .click();
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  assert.equal(new URL(page.url()).searchParams.get("session"), warmId);
  assert.equal(
    await page.getByRole("radio", { name: "6", exact: true }).isChecked(),
    true,
  );
  let diagnosticResult;
  for (let index = 0; index < 12; index++) {
    const current = await action("assessment", {
      courseId: fixture.course,
      sessionId: warmId,
    });
    if (current.status === "completed") {
      diagnosticResult = current;
      break;
    }
    const question = current.questions[current.practiceState.index || 0];
    if (question.format === "numerical")
      await page.getByLabel("Your answer", { exact: true }).fill("6");
    else await page.getByRole("radio", { name: "6", exact: true }).check();
    await page
      .getByRole("button", { name: "Submit answer", exact: true })
      .click();
    const after = await action("assessment", {
      courseId: fixture.course,
      sessionId: warmId,
    });
    if (after.status === "completed") {
      diagnosticResult = after;
      break;
    }
    await page
      .getByRole("button", { name: "Next question", exact: true })
      .click();
    await page
      .getByRole("heading", {
        name: `Question ${(after.practiceState.index || 0) + 2}`,
        exact: true,
      })
      .waitFor();
  }
  assert.ok(diagnosticResult);
  assert.equal(diagnosticResult.status, "completed");
  assert.equal(diagnosticResult.diagnosticProgress.coveredConcepts, 6);
  assert.ok(
    diagnosticResult.questions.length <=
      diagnosticResult.practicePlan.diagnosticBudget.maxQuestions,
  );
  await page
    .getByRole("heading", { name: "Your knowledge profile", exact: true })
    .waitFor();
  checks.push(
    "Adaptive conceptual diagnostic starts with one check, pauses without grading a draft, resumes position, and stops within its lecture-sized question budget",
  );
  await page
    .getByRole("button", { name: "Random practice", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Random practice", exact: true })
    .waitFor();
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  const randomId = new URL(page.url()).searchParams.get("session");
  const randomSet = await action("assessment", {
    courseId: fixture.course,
    sessionId: randomId,
  });
  assert.equal(randomSet.practicePlan.kind, "random");
  assert.equal(
    new Set(randomSet.practicePlan.targets.map((t) => t.conceptId)).size,
    3,
  );
  for (let index = 0; index < 2; index++) {
    if (randomSet.questions[index].format === "numerical")
      await page.getByLabel("Your answer", { exact: true }).fill("6");
    else await page.getByRole("radio", { name: "6", exact: true }).check();
    await page
      .getByRole("button", { name: "Submit answer", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Next question", exact: true })
      .click();
    await page
      .getByRole("heading", { name: `Question ${index + 2}`, exact: true })
      .waitFor();
  }
  await page.getByLabel("Your answer", { exact: true }).fill("2*3");
  await page.reload();
  await page
    .getByRole("heading", { name: "Question 3", exact: true })
    .waitFor();
  assert.equal(
    await page.getByLabel("Your answer", { exact: true }).inputValue(),
    "2*3",
  );
  const unfinished = await action("assessment", {
    courseId: fixture.course,
    sessionId: randomId,
  });
  assert.equal(unfinished.questions[2].submitted, false);
  assert.equal(unfinished.status, "active");
  checks.push(
    "General random mode samples different concepts and preserves an unfinished typed answer through immediate reload",
  );
  await page.goto(
    `${url}/?view=practice&course=${fixture.course}&lecture=${fixture.lecture}&session=${warmId}`,
  );
  await page
    .getByRole("heading", { name: "Your knowledge profile", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Practise this concept", exact: true })
    .first()
    .click();
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  const conceptSet = await action("assessment", {
    courseId: fixture.course,
    sessionId: new URL(page.url()).searchParams.get("session"),
  });
  assert.equal(conceptSet.practicePlan.scope.length, 1);
  assert.ok(
    conceptSet.practicePlan.targets.every(
      (t) => t.conceptId === conceptSet.practicePlan.scope[0],
    ),
  );
  checks.push(
    "Concept practice after diagnostic confines the next set to the chosen concept without changing the completed diagnostic",
  );
  const capturedScopes = [];
  const captureScope = async (route) => {
    const request = route.request().postDataJSON();
    if (request?.action !== "startPractice") return route.continue();
    capturedScopes.push(request.payload);
    // Check the UI request before any model work. This lecture has no topic
    // inventory yet, and the test provider deliberately has no credentials.
    await route.fulfill({
      status: 400,
      json: { error: "Browser test stopped before question generation." },
    });
  };
  await page.route("**/api/action", captureScope);
  await page.goto(
    `${url}/?view=practice&course=${fixture.course}&lecture=${fixture.emptyLecture}`,
  );
  await page.getByLabel("Practice goal", { exact: true }).waitFor();
  for (const goal of ["diagnostic", "targeted", "random"]) {
    await page.getByLabel("Practice goal", { exact: true }).selectOption(goal);
    await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/action") &&
          response.request().postDataJSON()?.action === "startPractice",
      ),
      page
        .getByRole("button", { name: "Generate practice", exact: true })
        .click(),
    ]);
    const payload = capturedScopes.at(-1);
    assert.equal(payload.lectureId, fixture.emptyLecture);
    assert.equal("conceptIds" in payload, false);
    assert.equal(payload.kind, goal);
  }
  await page.unroute("**/api/action", captureScope);
  checks.push(
    "Lecture-wide requests omit the optional concept list before topics are prepared in diagnostic, adaptive and random modes",
  );
  await page.goto(
    `${url}/?view=practice&course=${fixture.course}&lecture=${fixture.lecture}`,
  );
  await page
    .getByLabel("Practice goal", { exact: true })
    .selectOption("concepts");
  const generateSpecific = page.getByRole("button", {
    name: "Generate practice",
    exact: true,
  });
  assert.equal(await generateSpecific.isDisabled(), true);
  await page
    .getByText("Select at least one concept, or use the whole lecture.", {
      exact: true,
    })
    .waitFor();
  await page.locator('.concept-checks input[type="checkbox"]').first().check();
  await generateSpecific.click();
  await page
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  const selectedSet = await action("assessment", {
    courseId: fixture.course,
    sessionId: new URL(page.url()).searchParams.get("session"),
  });
  assert.deepEqual(selectedSet.practicePlan.scope, [fixture.concepts[0]]);
  assert.ok(
    selectedSet.practicePlan.targets.every(
      (target) => target.conceptId === fixture.concepts[0],
    ),
  );
  checks.push(
    "Specific-concept setup requires a selection and generates questions only for the selected concept",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const closeTutor = page.getByRole("button", {
    name: "Collapse AI tutor",
    exact: true,
  });
  if (await closeTutor.isVisible()) await closeTutor.click();
  const closeExplorer = page.getByRole("button", {
    name: "Collapse course explorer",
    exact: true,
  });
  if (await closeExplorer.isVisible()) await closeExplorer.click();
  await page.goto(
    url +
      "/?view=practice&course=" +
      fixture.course +
      "&lecture=" +
      fixture.lecture +
      "&session=" +
      fixture.session,
  );
  await page
    .getByRole("heading", { name: "Your knowledge profile", exact: true })
    .waitFor();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
    false,
  );
  await page.screenshot({
    path: "artifacts/knowledge-profile-mobile.png",
    fullPage: true,
  });
  checks.push("Knowledge findings remain usable at 390px width");
  await browser.close();
  browser = null;
  server.kill("SIGTERM");
  await new Promise((r) => server.once("exit", r));
  launch();
  await ready();
  const restored = await action("assessment", {
    courseId: fixture.course,
    sessionId: fixture.session,
  });
  assert.equal(restored.questions.length, 10);
  assert.equal(restored.status, "completed");
  assert.deepEqual(
    restored.questions.map((q) => q.answer),
    completed.questions.map((q) => q.answer),
  );
  const other = await action("knowledgeProfile", {
    courseId: fixture.other,
    conceptIds: [],
  });
  assert.deepEqual(other, []);
  checks.push(
    "Server restart preserves ability-level evidence, solutions and assessment history with course isolation",
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(violations, []);
  await fs.writeFile(
    "artifacts/diagnostic-browser-report.json",
    JSON.stringify({ checks, errors, violations }, null, 2),
  );
  console.log(JSON.stringify({ checks, errors, violations }, null, 2));
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({
      path: "artifacts/diagnostic-browser-failure.png",
      fullPage: true,
    });
    await fs.writeFile(
      "artifacts/diagnostic-browser-failure.txt",
      page.url() + "\n" + (await page.locator("body").innerText()),
    );
  }
  throw error;
} finally {
  if (browser) await browser.close();
  if (server && !server.killed) server.kill("SIGTERM");
  await fs.rm(root, { recursive: true, force: true });
}
