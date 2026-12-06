// QA-S-072 · Needs input: blocking questions, answer, regenerate (estimator; UI Playwright). S01 (2 blocking questions).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-072");
const { org, project, people } = await run.runOrg("s072", ["est"]);
const { est } = people;
const { model, version } = await run.modelWith(est, project.id, "S01", "Wall");
const boq = await qa.createBoq(est, project.id, "Needs input", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
  // 1. Generate from the UI.
  await page.goto(base);
  await page.getByTestId("generate").click();
  await page.locator('[data-testid="current-run"][data-status="needs_input"]').waitFor({ timeout: 900_000 });
  const first = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun;
  t.ok(first.status === "needs_input" && first.stats.blockingQuestions === 2, "the first run needs input with 2 blocking questions", `${first.status} ${first.stats.blockingQuestions}`);
  const needs = await page.getByTestId("needs-input").innerText();
  t.ok(/2 questions need an answer before this BoQ is complete/.test(needs), "the header says how many questions block", needs);
  await qa.shot(page, "QA-S-072-needs-input");
  const firstLines = await run.lineMap(est, first.id);

  // 2. Questions tab: plain words, effect, the lines the elements feed.
  await page.getByTestId("needs-input").click();
  await page.getByTestId("questions-tab").waitFor();
  const rows = page.getByTestId("question-row");
  await rows.first().waitFor();
  t.ok(await rows.count() === 2, "two question rows", await rows.count());
  const summary = await page.getByTestId("questions-summary").innerText();
  t.ok(/2 unanswered · 2 blocking/.test(summary), "the summary counts 2 unanswered, 2 blocking", summary);
  const msgs = await page.getByTestId("question-message").allInnerTexts();
  t.ok(msgs.every((m) => /^What is [“'"].+[”'"] \((layer )?material\)\?/.test(m)), "questions read in plain words", msgs);
  const affects = await page.getByTestId("question-affects").allInnerTexts();
  t.ok(affects.length === 2 && affects.every((a) => /Affects Wall, -, 300 mm \(5(\.00)? m²\)/.test(a)), "each question names the line its element feeds, with its quantity (review C-15)", affects);
  await qa.shot(page, "QA-S-072-questions");
  const qs = await run.questions(est, first.id);
  // Answer each: the first by a one-click candidate, the second through the term picker.
  const firstRow = rows.nth(0);
  const candidate = firstRow.getByTestId("question-candidate").first();
  const candidates = await firstRow.getByTestId("question-candidate").count();
  t.ok(candidates > 0, "a name question offers one-click candidate terms (review C-16)", candidates);
  const term1 = await candidate.getAttribute("data-term");
  await candidate.click();
  const waitRows = async (n) => { for (let i = 0; i < 60; i++) { if ((await page.locator('[data-testid="question-row"][data-answered="false"]').count()) === n) return true; await qa.sleep(250); } return false; };
  t.ok(await waitRows(1), "the answered question leaves the \"unanswered\" list");
  const second = page.locator('[data-testid="question-row"][data-answered="false"]').first();
  await second.getByTestId("answer-control").click();
  await page.keyboard.type("concrete");
  const option = page.locator('[data-testid="answer-control-list"] [role="option"]').first();
  await option.waitFor({ timeout: 10_000 });
  const optText = await option.innerText();
  await option.click();
  t.ok(await waitRows(0), "both answered through the tab (a candidate click and the term picker)");
  await page.getByTestId("questions-state").selectOption("answered");
  await qa.sleep(800);
  t.ok(await page.locator('[data-testid="question-row"][data-answered="true"]').count() === 2, "the \"answered\" filter lists both with their answers");
  await qa.shot(page, "QA-S-072-answered");
  const decisions = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  t.ok(decisions.length === 2 && qs.every((q) => decisions.some((d) => d.questionId === q.id)), "both answers are stored as project decisions", decisions.map((d) => `${d.questionId}=${d.answer}`));
  t.ok(decisions.some((d) => d.answer === term1), "the candidate click stored its term", term1);
  // Answering changes no run (BR-06).
  const firstAgain = await qa.must(est, "GET", `/runs/${first.id}`);
  t.ok(firstAgain.status === "needs_input" && firstAgain.finishedAt === first.finishedAt, "answering doesn't change the finished run");

  // 3. Regenerate from the header.
  await page.goto(base);
  const apply = page.getByTestId("pending-apply");
  await apply.waitFor({ timeout: 15_000 });
  // The answers are counted once the run's questions load (the banner first names only the changed dictionary).
  let banner = "";
  for (let i = 0; i < 30 && !/2 answers/.test(banner); i++) { banner = await page.getByTestId("pending-banner").innerText(); if (!/2 answers/.test(banner)) await qa.sleep(500); }
  t.ok(/2 answers( and dictionaries)? not applied yet/.test(banner), "the header says 2 answers aren't applied yet (the answers' project-dictionary entries named as \"dictionaries\")", banner.replace(/\s+/g, " "));
  // The header's status line: the line count and "N questions need an answer" must not overprint each other.
  const box = async (id) => page.getByTestId(id).first().boundingBox();
  const [lc, ni] = [await box("run-line-count"), await box("needs-input")];
  const overlap = lc && ni && lc.x + lc.width > ni.x + 1 && ni.x + ni.width > lc.x && lc.y < ni.y + ni.height && ni.y < lc.y + lc.height;
  t.ok(lc && ni && !overlap, "the header's line count and \"questions need an answer\" don't overlap (1440 px)", { lineCount: lc, needsInput: ni });
  await page.goto(`${base}?tab=questions`);
  const regen = page.getByTestId("questions-regenerate");
  await regen.waitFor({ timeout: 15_000 });
  t.ok((await regen.innerText()).includes("Regenerate (2 new answers)"), "the Questions tab offers \"Regenerate (2 new answers)\"", await regen.innerText());
  await page.goto(base);
  await page.getByTestId("pending-apply").click();
  await page.locator(`[data-testid="current-run"][data-status="complete"]`).waitFor({ timeout: 900_000 });
  const after = await qa.must(est, "GET", `/boqs/${boq.id}`);
  const second2 = after.currentRevision.currentRun;
  t.ok(second2.id !== first.id && second2.status === "complete", "the new run is complete and current", `${second2.status}`);
  t.ok(second2.stats.decisionsApplied >= 2, "the new run applied the 2 decisions", second2.stats.decisionsApplied);
  const firstFinal = await qa.must(est, "GET", `/runs/${first.id}`);
  const firstLinesAfter = await run.lineMap(est, first.id);
  t.ok(firstFinal.status === "needs_input" && JSON.stringify(firstLinesAfter) === JSON.stringify(firstLines), "the first run is unchanged (status and lines, BR-06)");
  const q2 = await run.questions(est, second2.id);
  t.ok(q2.every((q) => q.decision), "the new run's questions are all answered", q2.map((q) => q.id));
  t.ok(await page.getByTestId("pending-banner").count() === 0, "no pending answers after the run");
  await qa.shot(page, "QA-S-072-complete");
  t.ok(ctx.qa.problems().length === 0, "no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-072", { questions: qs.map((q) => q.id), decisions: decisions.map((d) => ({ q: d.questionId, a: d.answer })), picked: optText, first: first.stats, second: second2.stats });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
