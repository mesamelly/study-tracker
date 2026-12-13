import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { chromium } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
const cwd = process.cwd(),
  root = await fs.mkdtemp(path.join(os.tmpdir(), "studygraph-browser-"));
const url = "http://127.0.0.1:3101";
const env = {
  ...process.env,
  STUDYGRAPH_DATA_DIR: root,
  ...(process.env.STUDYGRAPH_TEST_LIVE_TUTOR === "1" ||
  process.env.STUDYGRAPH_TEST_LIVE_LESSON === "1"
    ? {}
    : { STUDYGRAPH_PROVIDER: "openai", OPENAI_API_KEY: "" }),
};
const errors = [],
  checks = [],
  violations = [];
let server, browser, testPage;
await fs.mkdir("artifacts", { recursive: true });
function launch() {
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3101",
    ],
    { cwd, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  server.stdout.on("data", () => {});
  server.stderr.on("data", (b) => {
    if (String(b).includes("Error")) errors.push(String(b));
  });
}
async function ready() {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Test server did not start");
}
async function action(action, payload) {
  const r = await fetch(url + "/api/action", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, payload }),
  });
  const json = await r.json();
  assert.ok(r.ok, json.error);
  return json.data;
}
async function screenshot(page, name) {
  await page.screenshot({ path: `artifacts/${name}.png`, fullPage: true });
}
async function audit(page, name) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  violations.push(
    ...result.violations.map((v) => ({
      screen: name,
      id: v.id,
      impact: v.impact,
      description: v.description,
      nodes: v.nodes.map((n) => n.target),
    })),
  );
}
try {
  launch();
  await ready();
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  testPage = page;
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url + "/?view=home");
  await page
    .getByRole("heading", { name: "My courses", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "New course", exact: true }).click();
  await page
    .getByLabel("Course title", { exact: true })
    .fill("Calculus test course");
  await page.getByLabel("Course number", { exact: true }).fill("Test A");
  await page.getByRole("button", { name: "Save course", exact: true }).click();
  await page
    .getByRole("heading", { name: "Calculus test course", exact: true })
    .waitFor();
  const courseId = new URL(page.url()).searchParams.get("course");
  assert.ok(courseId);
  const b = await action("createCourse", {
    title: "Independent test course",
    code: "Test B",
  });
  checks.push("Create two independent courses");
  const text = path.join(root, "lecture-1-chain-rule.md");
  await fs.writeFile(
    text,
    "# Chain rule\nFor f(g(x)), the derivative is f prime at g(x) times g prime at x.\n\n## Why multiply?\nA local change passes through two successive transformations.",
  );
  await page
    .getByRole("button", { name: "Import materials", exact: true })
    .click();
  await page
    .getByLabel("Individual files", { exact: true })
    .setInputFiles(text);
  await page
    .getByRole("button", { name: "Import 1 files", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Source library", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: /lecture-1-chain-rule.md/ })
    .first()
    .click();
  await page
    .getByText(
      "A local change passes through two successive transformations.",
      { exact: false },
    )
    .waitFor();
  checks.push("Import real Markdown and inspect source text");
  const snapshot = await action("snapshot", { courseId });
  const lectureId = snapshot.lectures[0].id,
    sourceId = snapshot.sources[0].id;
  const concept = await action("createConcept", {
    courseId,
    lectureId,
    title: "Chain rule",
    description: String.raw`For \(y=f(g(x))\), compose the local derivatives.`,
    skills: ["recall", "application"],
  });
  await action("saveLesson", {
    courseId,
    conceptId: concept.id,
    markdown: `## Intuition\nA change passes through each transformation. The input is \\(x\\), with local derivative \\(f'(g(x))\\).\n\n## Derivation\nFor $y=f(g(x))$, apply the local derivatives:\n\n$$\\frac{dy}{dx}=f'(g(x))g'(x).$$\n\n\\[A=\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}\\]\n\n| Symbol | Meaning |\n|---|---|\n| \\(\\left|x\\right|\\) | Absolute value |\n| $\\|x\\|_2$ | Euclidean norm |\n| \\(P(A|B)\\) | Conditional probability |\n\n[Original source](/?course=${courseId}&view=sources&source=${sourceId}&page=1)`,
  });
  const seedCode = `import {saveQuestion,createAssessment} from './lib/assessment/engine.ts';const q=saveQuestion(${JSON.stringify(courseId)},{prompt:'If g(x)=3x and f(u)=2u, what is the derivative of f(g(x))?',conceptIds:[${JSON.stringify(concept.id)}],format:'numerical',difficulty:'medium',family:'browser-chain-rule-a',options:[],solution:'Multiply the local derivatives: 2 times 3 = 6.',rubric:[{id:'apply',description:'Multiply the local derivatives',points:4,conceptId:${JSON.stringify(concept.id)},skill:'application'}],hints:['Multiply the two local derivatives.'],citations:[${JSON.stringify(`[Source](/?course=${courseId}&view=sources&source=${sourceId}&page=1)`)}],numericAnswer:6,tolerance:0.001,unit:null,correctOptions:[]});console.log(JSON.stringify({questionId:q,sessionId:createAssessment(${JSON.stringify(courseId)},[q])}));`;
  const seed = spawnSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", seedCode],
    { cwd, env, encoding: "utf8" },
  );
  assert.equal(seed.status, 0, seed.stderr);
  const { sessionId } = JSON.parse(seed.stdout);
  // A saved provider result exercises the real streaming/cache path without AI cost.
  const extractionSeedCode = `
    import fs from 'node:fs';
    import path from 'node:path';
    import {createHash} from 'node:crypto';
    import {all,workspace} from './lib/db/index.ts';
    import {inventoryBatches} from './lib/retrieval/source-text.ts';
    const courseId=${JSON.stringify(courseId)}, lectureId=${JSON.stringify(lectureId)};
    const pages=all('SELECT p.*,s.name FROM source_pages p JOIN sources s ON s.id=p.source_id WHERE p.course_id=? AND s.lecture_id=? AND s.kind<>? ORDER BY s.name,p.page',courseId,lectureId,'solution');
    const packets=inventoryBatches(pages.map(p=>({pageId:p.id,page:p.page,name:p.name,text:p.text})));
    const lecture=all('SELECT title FROM lectures WHERE id=?',lectureId)[0].title;
    const fingerprint=createHash('sha256').update(JSON.stringify({version:3,lecture,packets})).digest('hex');
    const directory=path.join(workspace,courseId,'cache','concept-extraction');
    fs.mkdirSync(directory,{recursive:true});
    fs.writeFileSync(path.join(directory,lectureId+'-'+fingerprint+'-complete.json'),JSON.stringify({concepts:[{title:'Chain rule',description:${JSON.stringify(String.raw`Differentiate \(f(g(x))\) using local derivatives.`)},alternativeNames:[],objectives:['Apply the chain rule'],skills:['recall','application'],pageIds:[pages[0].id]}],relationships:[]}));
  `;
  const extractionSeed = spawnSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", extractionSeedCode],
    { cwd, env, encoding: "utf8" },
  );
  assert.equal(extractionSeed.status, 0, extractionSeed.stderr);
  await page.goto(
    `${url}/?view=course&course=${courseId}&lecture=${lectureId}`,
  );
  await page.getByText("Advanced assessment tools", { exact: true }).click();
  await page
    .getByRole("button", { name: "Extract concepts", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Extract concepts from sources", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Review proposed concepts", exact: true })
    .waitFor();
  assert.equal(await page.locator("dialog .katex").count(), 1);
  assert.equal(await page.locator("dialog .katex-error").count(), 0);
  await screenshot(page, "extraction-cached-light");
  await audit(page, "extraction-cached-light");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByLabel("Appearance", { exact: true }).selectOption("dark");
  await page
    .getByRole("button", { name: "Extract concepts", exact: true })
    .click();
  await screenshot(page, "extraction-dark");
  await audit(page, "extraction-dark");
  await page
    .getByRole("button", { name: "Extract concepts from sources", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Review proposed concepts", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Save 1 concepts", exact: true })
    .click();
  const afterExtraction = await action("snapshot", { courseId });
  assert.equal(afterExtraction.concepts.length, 1);
  assert.equal(afterExtraction.concepts[0].mastery.estimate, null);
  const blocked = await fetch(url + "/api/extract", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ courseId: b.id, lectureId }),
  });
  assert.equal(blocked.status, 400);
  checks.push(
    "Stream cached extraction, reopen its proposal, preserve mastery and reject cross-course access",
  );
  await page.goto(`${url}/?view=home`);
  await page
    .getByRole("heading", { name: "My courses", exact: true })
    .waitFor();
  await page.getByLabel("Appearance", { exact: true }).selectOption("light");
  await screenshot(page, "dashboard-light");
  await audit(page, "dashboard-light");
  await page.getByLabel("Appearance", { exact: true }).selectOption("dark");
  await screenshot(page, "dashboard-dark");
  await audit(page, "dashboard-dark");
  await page.goto(
    `${url}/?view=concept&course=${courseId}&lecture=${lectureId}&concept=${concept.id}`,
  );
  await page
    .getByRole("heading", { name: "Chain rule", exact: true })
    .waitFor();
  assert.equal((await page.locator(".katex").count()) > 0, true);
  assert.ok((await page.locator(".lesson-content .katex").count()) >= 8);
  assert.equal(await page.locator(".lesson-content .katex-display").count(), 2);
  assert.equal(await page.locator(".katex-error").count(), 0);
  assert.equal(await page.locator(".lesson-content table").count(), 1);
  assert.equal(await page.locator(".lesson-content td").count(), 6);
  await page.locator(".lesson-content table").scrollIntoViewIfNeeded();
  assert.match(
    await page.locator(".status").first().innerText(),
    /Not assessed/,
  );
  await screenshot(page, "concept-dark");
  await audit(page, "concept-dark");
  await page.getByLabel("Appearance", { exact: true }).selectOption("light");
  await screenshot(page, "concept-light");
  await audit(page, "concept-light");
  checks.push(
    "Markdown tables, LaTeX with vertical bars, DM Sans, Phosphor, both themes and unassessed states",
  );
  await page.getByRole("tab", { name: "Notes", exact: true }).click();
  await page
    .getByLabel("New annotation", { exact: true })
    .fill("I need to account for every intermediate transformation.");
  await page
    .getByRole("button", { name: "Save annotation", exact: true })
    .click();
  await page
    .getByText("I need to account for every intermediate transformation.", {
      exact: true,
    })
    .waitFor();
  await page.getByRole("tab", { name: "Playground", exact: true }).click();
  await page
    .getByRole("heading", { name: "Gradient descent laboratory" })
    .waitFor();
  checks.push("Persistent annotations and trusted interactive visualization");
  await page.goto(
    `${url}/?view=practice&course=${courseId}&session=${sessionId}`,
  );
  await page.getByLabel("Your answer", { exact: true }).fill("2*3");
  await page.waitForTimeout(900);
  await page.reload();
  await page.getByLabel("Your answer", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("Your answer", { exact: true }).inputValue(),
    "2*3",
  );
  assert.equal(
    await page
      .getByText("Multiply the local derivatives: 2 times 3 = 6.", {
        exact: true,
      })
      .count(),
    0,
  );
  await page
    .getByRole("button", { name: "Submit answer", exact: true })
    .click();
  await page
    .getByRole("heading", { name: "Your answer review", exact: true })
    .waitFor();
  await page.getByText("4.0 / 4 points", { exact: true }).waitFor();
  await screenshot(page, "practice-light");
  checks.push(
    "Autosaved answers, hidden solutions and deterministic assessment feedback",
  );
  await page.goto(`${url}/?view=progress&course=${courseId}`);
  await page
    .getByRole("heading", { name: "Your learning, with evidence" })
    .waitFor();
  await screenshot(page, "progress-light");
  await audit(page, "progress-light");
  const other = await action("snapshot", { courseId: b.id });
  assert.equal(other.concepts.length, 0);
  assert.equal(other.sources.length, 0);
  assert.equal(other.attempts.length, 0);
  checks.push("Course isolation through HTTP API");
  // Test local conversation persistence without inventing an AI reply.
  const conversation = await action("createConversation", {
    courseId,
    conceptId: concept.id,
    title: "Tutor connection test",
  });
  let streamed = false;
  if (process.env.STUDYGRAPH_TEST_LIVE_TUTOR === "1") {
    const response = await fetch(url + "/api/tutor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        courseId,
        conversationId: conversation.id,
        text: "Explain the chain rule using only the supplied material. Cite the source and give one short example.",
      }),
      signal: AbortSignal.timeout(150000),
    });
    assert.equal(response.status, 200);
    const events = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.ok(
      events.some((e) => e.type === "text" && e.text.length > 20),
      JSON.stringify(events),
    );
    assert.ok(!events.some((e) => e.type === "error"), JSON.stringify(events));
    streamed = true;
    checks.push("Real Codex tutoring with persisted history");
    const cancelController = new AbortController();
    const pending = fetch(url + "/api/tutor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        courseId,
        conversationId: conversation.id,
        text: "Derive the multivariable chain rule in detail and explain each step.",
      }),
      signal: cancelController.signal,
    })
      .then((r) => r.text())
      .catch(() => {});
    await new Promise((resolve) => setTimeout(resolve, 1200));
    cancelController.abort();
    await pending;
    let interrupted = false;
    for (let i = 0; i < 40; i++) {
      const saved = await action("messages", {
        courseId,
        conversationId: conversation.id,
      });
      if (
        saved.some((m) => m.role === "assistant" && m.status === "interrupted")
      ) {
        interrupted = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    assert.ok(
      interrupted,
      "Cancelled responses must be marked interrupted and retained",
    );
    checks.push("Tutor cancellation retains the interrupted response");
    const gradeSeedCode = `import {saveQuestion,createAssessment} from './lib/assessment/engine.ts';const q=saveQuestion(${JSON.stringify(courseId)},{prompt:'For f(u)=2u and g(x)=3x, find the derivative of f(g(x)) and explain any valid method.',conceptIds:[${JSON.stringify(concept.id)}],format:'free_response',difficulty:'medium',family:'browser-alternative-derivation',options:[],solution:'The chain rule gives 2 times 3 = 6. Directly differentiating the composed function 6x is equally valid.',rubric:[{id:'apply',description:'Find derivative 6 with any mathematically valid reasoning; direct composition is valid.',points:4,conceptId:${JSON.stringify(concept.id)},skill:'application'}],hints:[],citations:[${JSON.stringify(`[Source](/?course=${courseId}&view=sources&source=${sourceId}&page=1)`)}],numericAnswer:null,tolerance:null,unit:null,correctOptions:[]});console.log(JSON.stringify({questionId:q,sessionId:createAssessment(${JSON.stringify(courseId)},[q])}));`;
    const gradedSeed = spawnSync(
      process.execPath,
      ["--import", "tsx", "--input-type=module", "-e", gradeSeedCode],
      { cwd, env, encoding: "utf8" },
    );
    assert.equal(gradedSeed.status, 0, gradedSeed.stderr);
    const freeAssessment = JSON.parse(gradedSeed.stdout);
    const graded = await action("submit", {
      courseId,
      sessionId: freeAssessment.sessionId,
      questionId: freeAssessment.questionId,
      answer:
        "Direct composition gives f(g(x)) = 6x. Differentiating that linear function gives derivative 6.",
    });
    assert.equal(
      graded.questions[0].feedback.score,
      4,
      "A correct alternative solution must receive full credit",
    );
    checks.push("Live rubric grading accepts a valid alternative method");
  }
  const related = await action("createConcept", {
    courseId,
    lectureId,
    title: "Composition",
    skills: ["application"],
  });
  await action("saveEdge", {
    courseId,
    fromId: related.id,
    toId: concept.id,
    type: "Prerequisite of",
    explanation:
      "Composition connects the intermediate functions used by the chain rule.",
  });
  await page.goto(`${url}/?view=graph&course=${courseId}`);
  await page
    .getByRole("heading", { name: "Knowledge graph", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Accessible list", exact: true })
    .click();
  await page
    .getByRole("button", { name: /Chain rule/ })
    .last()
    .waitFor();
  await page
    .getByRole("button", { name: /Composition: Prerequisite of: Chain rule/ })
    .click();
  await page
    .getByRole("button", { name: "Correct relationship", exact: true })
    .click();
  await page
    .getByLabel("Explanation and source grounding", { exact: true })
    .fill(
      "Composition identifies the intermediate variable before applying local derivatives.",
    );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await page
    .getByText(
      "Composition identifies the intermediate variable before applying local derivatives.",
      { exact: true },
    )
    .waitFor();
  checks.push(
    "Interactive graph, relationship correction, and accessible list navigation",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(
    `${url}/?view=concept&course=${courseId}&lecture=${lectureId}&concept=${concept.id}`,
  );
  await page
    .getByRole("heading", { name: "Chain rule", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Toggle course explorer", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Collapse course explorer", exact: true })
    .click();
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    ),
    false,
  );
  await screenshot(page, "concept-mobile-light");
  await page
    .getByRole("button", { name: "Open AI tutor", exact: true })
    .click();
  await page.getByRole("heading", { name: "AI tutor", exact: true }).waitFor();
  await screenshot(page, "tutor-mobile-light");
  checks.push("390px responsive layout without horizontal overflow");
  await browser.close();
  browser = null;
  server.kill("SIGTERM");
  await new Promise((r) => server.once("exit", r));
  launch();
  await ready();
  const restored = await action("assessment", { courseId, sessionId });
  assert.equal(restored.questions[0].feedback.score, 4);
  assert.equal(
    (await action("notes", { courseId, conceptId: concept.id })).length,
    1,
  );
  if (streamed)
    assert.equal(
      (
        await action("messages", { courseId, conversationId: conversation.id })
      ).some((m) => m.role === "assistant" && m.status === "complete"),
      true,
    );
  checks.push(
    "Full server restart preserves sources, lesson, notes, attempts and conversations",
  );
  // Seed test-only questions; exercise actual grading, navigation and discussions.
  const diagnosticSeed = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `
    import {saveQuestion,createAssessment} from './lib/assessment/engine.ts';
    import {planPractice} from './lib/assessment/adaptive.ts';
    const course=${JSON.stringify(courseId)}, concept=${JSON.stringify(concept.id)};
    const plan=planPractice(course,[concept],3);
    plan.targets=Array.from({length:3},()=>({...plan.targets[0],skill:'application'}));
    const questionIds=Array.from({length:3},(_,i)=>saveQuestion(course,{prompt:'For local derivative values 2 and 3, what is their product? Check '+(i+1)+'.',conceptIds:[concept],format:i===1?'numerical':'single_select',difficulty:'easy',family:'short-browser-'+i,options:i===1?[]:['6','5','1'],solution:'Multiply the local derivatives: 2 times 3 equals 6.',rubric:[{id:'core',description:'Compute the local derivative product',points:1,conceptId:concept,skill:'application'}],hints:['Multiply the local factors.'],citations:[${JSON.stringify(`[Source](/?course=${courseId}&view=sources&source=${sourceId}&page=1)`)}],numericAnswer:i===1?6:null,tolerance:i===1?0:null,unit:null,correctOptions:i===1?[]:[0],focus:'Local derivative products',expectedResponse:i===1?'one_value':'choice'}));
    console.log(JSON.stringify({id:createAssessment(course,questionIds,'learning',undefined,plan),questionIds}));
  `,
    ],
    { cwd, env, encoding: "utf8" },
  );
  assert.equal(diagnosticSeed.status, 0, diagnosticSeed.stderr);
  const diagnostic = JSON.parse(diagnosticSeed.stdout);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const diagnosticContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const diagnosticPage = await diagnosticContext.newPage();
  testPage = diagnosticPage;
  diagnosticPage.on("pageerror", (error) => errors.push(error.message));
  await diagnosticPage.goto(
    `${url}/?view=practice&course=${courseId}&concept=${concept.id}&session=${diagnostic.id}`,
  );
  await diagnosticPage
    .getByRole("heading", { name: "Short diagnostic", exact: true })
    .waitFor();
  assert.equal(await diagnosticPage.locator("article.question").count(), 1);
  assert.equal(
    await diagnosticPage
      .getByText("Reference solution", { exact: true })
      .count(),
    0,
  );
  await diagnosticPage.getByRole("radio", { name: "5", exact: true }).check();
  await diagnosticPage
    .getByRole("button", { name: "Submit answer", exact: true })
    .click();
  await diagnosticPage
    .getByRole("button", { name: "Ask about this solution", exact: true })
    .waitFor();
  await diagnosticPage
    .getByRole("button", { name: "Ask about this solution", exact: true })
    .click();
  await diagnosticPage.getByLabel("Ask your tutor", { exact: true }).waitFor();
  await diagnosticPage.waitForFunction(() =>
    document
      .querySelector("#tutor-draft")
      ?.value.includes("Please explain the solution"),
  );
  const solutionThread = new URL(diagnosticPage.url()).searchParams.get(
    "thread",
  );
  assert.ok(solutionThread);
  await diagnosticPage.locator(".solution-content").evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
  });
  await diagnosticPage
    .getByRole("button", { name: "Ask about selected step", exact: true })
    .click();
  await diagnosticPage.waitForFunction(() =>
    document
      .querySelector("#tutor-draft")
      ?.value.includes("Help me understand this step"),
  );
  assert.equal(
    new URL(diagnosticPage.url()).searchParams.get("thread"),
    solutionThread,
  );
  await diagnosticPage
    .getByRole("button", { name: "Next question", exact: true })
    .click();
  await diagnosticPage
    .getByRole("heading", { name: "Question 2", exact: true })
    .waitFor();
  assert.equal(
    await diagnosticPage
      .getByLabel("Your answer", { exact: true })
      .getAttribute("rows"),
    "2",
  );
  await diagnosticPage
    .getByRole("button", { name: "I’m not sure", exact: true })
    .click();
  await diagnosticPage
    .getByText("Saved as uncertainty, without an incorrect attempt.", {
      exact: false,
    })
    .waitFor();
  await diagnosticPage
    .getByRole("button", { name: "Next question", exact: true })
    .click();
  await diagnosticPage
    .getByRole("heading", { name: "Question 3", exact: true })
    .waitFor();
  await diagnosticPage.reload();
  await diagnosticPage
    .getByRole("heading", { name: "Question 3", exact: true })
    .waitFor();
  await diagnosticPage.getByRole("radio", { name: "6", exact: true }).check();
  await diagnosticPage
    .getByRole("button", { name: "Submit answer", exact: true })
    .click();
  await diagnosticPage
    .getByRole("button", { name: "See my practice summary", exact: true })
    .click();
  await diagnosticPage
    .getByRole("heading", { name: "What your answers suggest", exact: true })
    .waitFor();
  await diagnosticPage
    .getByRole("button", { name: "Practise what needs work", exact: true })
    .waitFor();
  await diagnosticPage
    .getByLabel("Appearance", { exact: true })
    .selectOption("light");
  await screenshot(diagnosticPage, "short-practice-summary-light");
  await audit(diagnosticPage, "short-practice-summary-light");
  await diagnosticPage
    .getByLabel("Appearance", { exact: true })
    .selectOption("dark");
  await screenshot(diagnosticPage, "short-practice-summary-dark");
  await audit(diagnosticPage, "short-practice-summary-dark");
  const diagnosticRestored = await action("assessment", {
    courseId,
    sessionId: diagnostic.id,
  });
  assert.equal(diagnosticRestored.questions[1].unsure, true);
  assert.equal(diagnosticRestored.questions[1].submitted, false);
  assert.equal(diagnosticRestored.practiceState.index, 2);
  const sameThread = await action("discussSolution", {
    courseId,
    sessionId: diagnostic.id,
    questionId: diagnostic.questionIds[0],
  });
  assert.equal(sameThread.id, solutionThread);
  await browser.close();
  browser = null;
  checks.push(
    "Short question-at-a-time diagnostic, uncertainty without a failed attempt, persistent position, evidence summary and solution-step tutor discussions",
  );
  const slidePdf = path.join(root, "original-slides.pdf");
  const pdfCreation = spawnSync(
    process.env.STUDYGRAPH_PYTHON || "python3",
    [
      "-c",
      "import fitz,sys\ndoc=fitz.open()\nfor title in ['Local derivatives','Composing a gradient','The parameter update']:\n p=doc.new_page(width=720,height=480)\n p.insert_text((50,80),title,fontsize=24)\n p.insert_text((50,140),'The chain rule combines local derivatives to compute a gradient.',fontsize=14)\ndoc.save(sys.argv[1])",
      slidePdf,
    ],
    { cwd, env, encoding: "utf8" },
  );
  assert.equal(pdfCreation.status, 0, pdfCreation.stderr);
  const slideSeed = spawnSync(
    process.execPath,
    [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      `
    import fs from 'node:fs';
    import {id,now,run,all} from './lib/db/index.ts';
    import {ingestBuffer} from './lib/ingest.ts';
    import {saveLesson} from './lib/store.ts';
    import {buildSlidePlan,streamSlideNotes} from './lib/tutor/slide-notes.ts';
    import {saveQuestion,createAssessment} from './lib/assessment/engine.ts';
    import {planPractice} from './lib/assessment/adaptive.ts';
    const course=${JSON.stringify(courseId)},lecture=id(),concept=id();
    run('INSERT INTO lectures VALUES(?,?,?,?)',lecture,course,'Lecture 2: Annotated slides',2);
    await ingestBuffer(course,'original-slides.pdf',fs.readFileSync(${JSON.stringify(slidePdf)}),lecture);
    const transcript=await ingestBuffer(course,'lecture-transcript.txt',Buffer.from('The chain rule combines local derivatives into a gradient. The instructor explains why a parameter update follows the gradient computation.'),lecture);
    run('INSERT INTO concepts(id,course_id,lecture_id,title,skills,created_at) VALUES(?,?,?,?,?,?)',concept,course,lecture,'Slide-based learning','["application"]',now());
    for(const page of all('SELECT p.id FROM source_pages p JOIN sources s ON s.id=p.source_id WHERE s.lecture_id=? AND s.kind=?',lecture,'slides'))run('INSERT INTO concept_sources VALUES(?,?,?)',course,concept,page.id);
    saveLesson(course,concept,'The earlier saved explanation must remain in revision history.','Original test explanation');
    const plan=buildSlidePlan(course,lecture);
    const transcriptPage=all('SELECT id FROM source_pages WHERE source_id=?',transcript.id)[0];
    const sourceCitation='[Transcript](/?course='+course+'&view=sources&source='+transcript.id+'&page=1)';
    const fixture={name:'test-only annotation seed',async *stream(request){const marker='Requested slides: ';const start=request.prompt.indexOf(marker)+marker.length;const end=request.prompt.indexOf('. Relevant transcript excerpts:',start);const pages=JSON.parse(request.prompt.slice(start,end));yield {type:'text',text:pages.map((page,i)=>'<!-- slide:'+page.pageId+' -->\\n\\nThis slide connects local derivatives to the gradient calculation on the next slide. The local factors multiply: $2 \\\\times 3=6$.\\n\\n**From the transcript:** The instructor explains how the gradient motivates a parameter update. '+sourceCitation).join('\\n\\n')};}};
    for await(const event of streamSlideNotes(plan,undefined,fixture)){}
    const practicePlan=planPractice(course,[concept],3);practicePlan.lectureId=lecture;
    const questions=Array.from({length:3},(_,index)=>saveQuestion(course,{prompt:'If the local factors are 2 and 3, what is their product? Check '+(index+1)+'.',conceptIds:[concept],format:'numerical',difficulty:'easy',family:'lecture-practice-'+index,options:[],solution:'The local product is 2 times 3, or 6.',rubric:[{id:'multiply',description:'Compute the local derivative product',points:1,conceptId:concept,skill:'application'}],hints:[],citations:['[Slides](/?course='+course+'&view=sources&source='+plan.pages[0].source_id+'&page=1)'],numericAnswer:6,tolerance:0,unit:null,correctOptions:[],focus:'Local derivative products',expectedResponse:'one_value'}));
    const practiceId=createAssessment(course,questions,'learning',undefined,practicePlan);
    const figureQuestion=saveQuestion(course,{assessmentPolicy:3,figurePageId:plan.pages[0].id,prompt:'Which local operation combines the changes in the included image?',conceptIds:[concept],format:'single_select',difficulty:'easy',family:'original-figure-browser-fixture',options:['Multiply local factors','Ignore local factors'],solution:'Compose the local changes by multiplying their factors.',rubric:[{id:'compose',description:'Identify local factor composition',points:1,conceptId:concept,skill:'application'}],hints:[],citations:['[Source](/?course='+course+'&view=sources&source='+plan.pages[0].source_id+'&page=1)'],numericAnswer:null,tolerance:null,unit:null,correctOptions:[0],focus:'Local composition',expectedResponse:'choice'});
    const figureSessionId=createAssessment(course,[figureQuestion]);
    console.log(JSON.stringify({lecture,concept,practiceId,figureSessionId,transcriptId:transcript.id,pages:plan.pages.map(p=>p.id)}));
  `,
    ],
    { cwd, env, encoding: "utf8" },
  );
  assert.equal(slideSeed.status, 0, slideSeed.stderr);
  const slides = JSON.parse(slideSeed.stdout);
  browser = await chromium.launch({ channel: "chrome", headless: true });
  const slideContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const slidePage = await slideContext.newPage();
  testPage = slidePage;
  slidePage.on("pageerror", (error) => errors.push(error.message));
  await slidePage.goto(
    `${url}/?view=concept&course=${courseId}&lecture=${slides.lecture}&concept=${slides.concept}`,
  );
  await slidePage.waitForURL(
    (url) =>
      url.searchParams.get("view") === "lecture" &&
      !url.searchParams.has("concept"),
  );
  await slidePage
    .getByRole("heading", { name: "Lecture 2: Annotated slides", exact: true })
    .waitFor();
  assert.equal(await slidePage.locator(".concept-row").count(), 0);
  assert.equal(
    await slidePage.locator(".slide-annotation .metadata button").count(),
    0,
  );
  assert.equal(await slidePage.locator(".annotated-slide").count(), 3);
  assert.deepEqual(
    await slidePage
      .locator(".annotated-slide img")
      .evaluateAll((images) =>
        images.map(
          (image) => image.getAttribute("src").match(/figure\/([\w-]+)/)[1],
        ),
      ),
    slides.pages,
  );
  assert.equal(await slidePage.locator(".katex-error").count(), 0);
  await slidePage.locator(".slide-navigator-rail").hover();
  const slideNavigator = slidePage.getByRole("navigation", {
    name: "Lecture slides",
    exact: true,
  });
  await slideNavigator.waitFor();
  await slideNavigator
    .getByRole("button", { name: "Slide 3", exact: true })
    .click();
  await slidePage.waitForFunction(() => {
    const scroll = document.querySelector(".learning-scroll"),
      slide = document.querySelectorAll(".annotated-slide")[2];
    return (
      Math.abs(
        slide.getBoundingClientRect().top -
          scroll.getBoundingClientRect().top -
          20,
      ) < 3
    );
  });
  assert.equal(await slideNavigator.count(), 0);
  await slidePage
    .locator(".learning-scroll")
    .evaluate((element) => (element.scrollTop = 0));
  checks.push(
    "Scrollbar slide navigator opens on hover and jumps to the selected original slide",
  );
  await slidePage
    .getByRole("button", { name: "Use slides only", exact: true })
    .click();
  await slidePage
    .getByText("No transcript selected.", { exact: false })
    .waitFor();
  assert.equal(
    await slidePage.getByText("Saved annotation", { exact: true }).count(),
    0,
  );
  await slidePage
    .getByLabel("Transcripts to include (optional)", { exact: true })
    .selectOption([slides.transcriptId]);
  await slidePage
    .getByText("Saved annotation", { exact: true })
    .first()
    .waitFor();
  // Reproduce a broken HTTP JSON frame without calling any external provider.
  await slidePage.route("**/api/lecture-notes", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/x-ndjson",
      body:
        JSON.stringify({
          type: "annotation",
          pageId: slides.pages[0],
          markdown: "Unfinished test annotation",
          saved: false,
          elapsedSeconds: 1,
        }) +
        "\n" +
        JSON.stringify({
          type: "annotation",
          markdown: "x".repeat(30000),
        }).slice(0, 25653),
    }),
  );
  await slidePage
    .getByRole("button", { name: "Annotate remaining slides", exact: true })
    .click();
  await slidePage
    .getByRole("alert")
    .filter({ hasText: "The lesson connection was interrupted" })
    .waitFor();
  await slidePage
    .getByText("Saved annotation", { exact: true })
    .nth(2)
    .waitFor();
  assert.equal(
    await slidePage
      .getByText("Unfinished test annotation", { exact: true })
      .count(),
    0,
  );
  assert.equal(
    await slidePage.getByText(/Unterminated string in JSON/).count(),
    0,
  );
  await slidePage.unroute("**/api/lecture-notes");
  checks.push(
    "Interrupted annotation JSON displays resumable feedback and restores saved notes without committing partial text",
  );
  await slidePage
    .getByRole("button", { name: "Annotate remaining slides", exact: true })
    .click();
  await slidePage
    .getByText("All selected slides are annotated.", { exact: true })
    .waitFor();
  const revisions = await action("revisions", {
    courseId,
    conceptId: slides.concept,
  });
  assert.equal(revisions.length, 1);
  assert.ok(
    revisions.some((revision) =>
      revision.content.includes("earlier saved explanation"),
    ),
  );
  for (const theme of ["light", "dark"]) {
    await slidePage
      .getByLabel("Appearance", { exact: true })
      .selectOption(theme);
    await screenshot(slidePage, "annotated-slides-" + theme);
    await audit(slidePage, "annotated-slides-" + theme);
  }
  await slidePage.reload();
  await slidePage
    .getByText("Saved annotation", { exact: true })
    .first()
    .waitFor();
  await slidePage
    .getByText("Earlier explanations and personal notes", { exact: true })
    .click();
  await slidePage
    .getByRole("button", { name: "Slide-based learning", exact: true })
    .click();
  await slidePage
    .getByRole("tab", { name: "Saved explanation", exact: true })
    .waitFor();
  await slidePage
    .getByText(
      "The earlier saved explanation must remain in revision history.",
      { exact: true },
    )
    .waitFor();
  await slidePage
    .getByRole("button", { name: "Open official notes", exact: true })
    .click();
  await slidePage
    .getByRole("button", { name: "Bookmark lecture notes", exact: true })
    .click();
  await slidePage
    .getByRole("button", { name: "Remove lecture bookmark", exact: true })
    .waitFor();
  await slidePage
    .getByRole("button", { name: "Resume lecture practice", exact: true })
    .first()
    .click();
  await slidePage
    .getByRole("heading", { name: "Question 1", exact: true })
    .waitFor();
  assert.equal(
    new URL(slidePage.url()).searchParams.get("session"),
    slides.practiceId,
  );
  await slidePage.getByLabel("Your answer", { exact: true }).fill("6");
  await slidePage.waitForTimeout(850);
  await slidePage
    .getByRole("button", { name: "Official notes", exact: true })
    .click();
  await slidePage
    .getByText("Saved annotation", { exact: true })
    .first()
    .waitFor();
  await slidePage
    .getByRole("button", { name: "Resume lecture practice", exact: true })
    .first()
    .click();
  await slidePage.getByLabel("Your answer", { exact: true }).waitFor();
  assert.equal(
    await slidePage.getByLabel("Your answer", { exact: true }).inputValue(),
    "6",
  );
  await slidePage.goto(
    `${url}/?view=practice&course=${courseId}&lecture=${slides.lecture}&session=${slides.figureSessionId}`,
  );
  const questionFigure = slidePage.getByRole("img", {
    name: "Figure for this question",
    exact: true,
  });
  await questionFigure.waitFor();
  await questionFigure.evaluate((img) => img.decode());
  assert.ok(await questionFigure.evaluate((img) => img.naturalWidth > 0));
  for (const theme of ["light", "dark"]) {
    await slidePage
      .getByLabel("Appearance", { exact: true })
      .selectOption(theme);
    await screenshot(slidePage, "question-figure-" + theme);
    await audit(slidePage, "question-figure-" + theme);
  }
  assert.equal(
    await slidePage.getByText("Reference solution", { exact: true }).count(),
    0,
  );
  checks.push(
    "A visual question embeds its original course image directly while withholding the answer key",
  );
  const lectureAssessment = await action("assessment", {
    courseId,
    sessionId: slides.practiceId,
  });
  assert.equal(lectureAssessment.questions[0].submitted, false);
  assert.equal(lectureAssessment.practicePlan.lectureId, slides.lecture);
  await browser.close();
  browser = null;
  checks.push(
    "Lecture-first official notes, no topic folders, old URL recovery, source ordering, transcript selection, preserved earlier work and resumable lecture practice in both themes",
  );
  if (process.env.STUDYGRAPH_TEST_LIVE_LESSON === "1") {
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const liveContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
    });
    const livePage = await liveContext.newPage();
    testPage = livePage;
    livePage.on("pageerror", (error) => errors.push(error.message));
    const lessonConcept = await action("createConcept", {
      courseId,
      lectureId,
      title: "Streaming chain rule",
      description:
        "Develop one running example to explain why derivatives of a composition multiply.",
      skills: ["application"],
    });
    const lessonUrl = `${url}/?view=concept&course=${courseId}&lecture=${lectureId}&concept=${lessonConcept.id}`;
    await livePage.goto(lessonUrl);
    await livePage
      .getByRole("heading", { name: "Streaming chain rule", exact: true })
      .waitFor();
    const started = Date.now();
    await livePage
      .getByRole("button", { name: "Generate lesson", exact: true })
      .click();
    await livePage.waitForFunction(
      () =>
        (document.querySelector(".lesson-draft > .prose")?.textContent
          ?.length || 0) > 25,
      undefined,
      { timeout: 180000 },
    );
    const firstPreviewMs = Date.now() - started;
    const firstLength = await livePage
      .locator(".lesson-draft > .prose")
      .evaluate((node) => node.textContent.length);
    await livePage.waitForFunction(
      (length) =>
        (document.querySelector(".lesson-draft > .prose")?.textContent
          ?.length || 0) >
        length + 15,
      firstLength,
      { timeout: 30000 },
    );
    const beforeDone = await action("snapshot", { courseId });
    assert.equal(
      beforeDone.concepts.find((item) => item.id === lessonConcept.id).lesson,
      null,
    );
    await screenshot(livePage, "lesson-streaming-light");
    await livePage
      .getByLabel("Appearance", { exact: true })
      .selectOption("dark");
    await screenshot(livePage, "lesson-streaming-dark");
    await livePage
      .locator(".lesson-draft")
      .waitFor({ state: "detached", timeout: 240000 });
    const completed = await action("snapshot", { courseId });
    const savedLesson = completed.concepts.find(
      (item) => item.id === lessonConcept.id,
    ).lesson;
    assert.ok(savedLesson.length >= 200);
    assert.equal(
      (await action("revisions", { courseId, conceptId: lessonConcept.id }))
        .length,
      1,
    );
    assert.equal(
      await livePage.locator(".lesson-content .katex-error").count(),
      0,
    );
    const generationMs = Date.now() - started;
    await screenshot(livePage, "lesson-streamed-complete-dark");
    checks.push(
      "Real Codex text appears and grows before a validated lesson revision is saved",
    );
    await livePage
      .getByRole("button", { name: "Generate a new revision", exact: true })
      .click();
    await livePage.waitForFunction(
      () =>
        (document.querySelector(".lesson-draft > .prose")?.textContent
          ?.length || 0) > 25,
      undefined,
      { timeout: 180000 },
    );
    await livePage
      .getByRole("button", { name: "Stop generation", exact: true })
      .click();
    await livePage
      .getByRole("button", { name: "Close draft", exact: true })
      .waitFor();
    await livePage
      .getByText(
        "Generation stopped. This partial draft has not been saved as a lesson.",
        { exact: true },
      )
      .waitFor();
    await livePage.waitForTimeout(1800);
    const stopped = await action("snapshot", { courseId });
    assert.equal(
      stopped.concepts.find((item) => item.id === lessonConcept.id).lesson,
      savedLesson,
    );
    assert.equal(
      (await action("revisions", { courseId, conceptId: lessonConcept.id }))
        .length,
      1,
    );
    await screenshot(livePage, "lesson-streaming-stopped-dark");
    await audit(livePage, "lesson-streaming-stopped-dark");
    await livePage
      .getByRole("button", { name: "Close draft", exact: true })
      .click();
    checks.push(
      "Stopping a real partial generation preserves the previous lesson and revision history",
    );
    const blocked = await fetch(url + "/api/lesson", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId: b.id, conceptId: lessonConcept.id }),
    });
    assert.equal(blocked.status, 400);
    await fs.writeFile(
      "artifacts/lesson-streaming-live-report.json",
      JSON.stringify(
        {
          firstPreviewMs,
          generationMs,
          characters: savedLesson.length,
          cancellationPreservedLesson: true,
          crossCourseRejected: true,
        },
        null,
        2,
      ),
    );
  }
  const report = { checks, errors, violations };
  await fs.writeFile(
    "artifacts/browser-report.json",
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
  assert.deepEqual(errors, []);
  assert.deepEqual(violations, []);
} catch (error) {
  if (testPage && !testPage.isClosed()) {
    await screenshot(testPage, "browser-failure");
    await fs.writeFile(
      "artifacts/browser-failure.txt",
      testPage.url() + "\n" + (await testPage.locator("body").innerText()),
    );
  }
  await fs.writeFile(
    "artifacts/browser-partial-report.json",
    JSON.stringify({ checks, errors, violations }, null, 2),
  );
  throw error;
} finally {
  if (browser) await browser.close();
  if (server && !server.killed) server.kill("SIGTERM");
  await fs.rm(root, { recursive: true, force: true });
}
