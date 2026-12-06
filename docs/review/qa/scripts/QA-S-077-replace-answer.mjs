// QA-S-077 · Replacing a colleague's answer (estimator, lead; two browsers). S01 in two BoQs of one project.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-077");
const { org, project, people } = await run.runOrg("s077", ["lead", "est"]);
const { est, lead } = people;
const { model, version } = await run.modelWith(est, project.id, "S01", "Wall");
const inputs = { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] };
const boqA = await qa.createBoq(est, project.id, "Tender A", inputs);
const boqB = await qa.createBoq(est, project.id, "Cost check", inputs);
const rA = await run.generateAndWait(est, boqA.currentRevision.id);
await run.generateAndWait(est, boqB.currentRevision.id);
const qs = await run.questions(est, rA.id);
const target = qs.find((q) => q.field === "material");
// The lead answers the name question.
await qa.must(lead, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: target.id, kind: target.kind, answer: "concrete" }] });

const browser = await chromium.launch();
try {
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqA.id}?tab=questions`;
  const lctx = await qa.signedInContext(browser, lead);
  const lpage = await lctx.newPage();
  await lpage.goto(base);
  await lpage.getByTestId("questions-state").selectOption("answered");
  const lrow = lpage.locator(`[data-question-id="${CSS(target.id)}"]`);
  await lrow.getByTestId("question-answer").waitFor({ timeout: 30_000 });
  const before = await lrow.getByTestId("question-answer").innerText();

  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  await page.goto(base);
  await page.getByTestId("questions-state").selectOption("answered");
  const row = page.locator(`[data-question-id="${CSS(target.id)}"]`);
  await row.getByTestId("answer-control").waitFor({ timeout: 30_000 });
  const pick = async () => {
    await row.getByTestId("answer-control").click();
    await page.keyboard.press("Control+A").catch(() => {});
    await page.keyboard.type("masonry");
    const opt = page.locator('[data-testid="answer-control-list"] [role="option"]').first();
    await opt.waitFor({ timeout: 10_000 });
    await opt.click();
  };
  // Cancel first: nothing changes.
  await pick();
  const dialog = page.getByTestId("reopen-warning");
  await dialog.waitFor({ timeout: 15_000 });
  const text = (await dialog.innerText()).replace(/\s+/g, " ");
  t.ok(text.includes("Run lead") && /concrete/i.test(text), "the dialog says who answered before and what (review C-17)", text.slice(0, 300));
  t.ok(await page.getByTestId("applies-to").count() === 1 && /Tender A/.test(text) && /Cost check/.test(text), "the dialog names the BoQs the answer affects", text.slice(0, 300));
  await qa.shot(page, "QA-S-077-dialog");
  await dialog.getByRole("button", { name: /cancel/i }).click();
  await qa.sleep(1000);
  let ds = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  t.ok(ds.find((d) => d.questionId === target.id)?.answer === "concrete", "Cancel keeps the colleague's answer");
  // Replace.
  await pick();
  await dialog.waitFor({ timeout: 15_000 });
  await page.getByTestId("reopen-confirm").click();
  await qa.sleep(1500);
  ds = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  const now = ds.find((d) => d.questionId === target.id);
  t.ok(now && now.answer !== "concrete" && now.decidedBy?.id === est.id, "the estimator's answer replaced the lead's", now?.answer);
  // The lead sees it live.
  let live = false;
  for (let i = 0; i < 40 && !live; i++) { live = (await lrow.getByTestId("question-answer").innerText().catch(() => before)) !== before; if (!live) await qa.sleep(500); }
  t.ok(live, "the lead's open page shows the new answer without a reload", { before, after: await lrow.getByTestId("question-answer").innerText().catch(() => null) });
  await qa.shot(lpage, "QA-S-077-lead-live");
  // History keeps both; the lead is told once.
  const hist = await qa.must(lead, "GET", `/projects/${project.id}/decisions/history?questionId=${encodeURIComponent(target.id)}`);
  t.ok(hist.length === 2 && hist[0].answer === now.answer && hist[1].answer === "concrete" && hist[1].supersededBy?.id === est.id && hist[1].supersededAt, "the decision history keeps both answers, newest first, with who replaced it (review D-25)", hist.map((h) => `${h.answer} by ${h.decidedBy?.name} superseded by ${h.supersededBy?.name ?? "-"}`));
  const notes = await qa.must(lead, "GET", `/notifications`);
  const items = notes.items ?? notes;
  const replaced = items.filter((n) => /decision\.replaced/.test(n.kind ?? n.type ?? ""));
  t.ok(replaced.length === 1, "the lead gets one decision.replaced notification", items.slice(0, 5).map((n) => n.kind ?? n.type));
  // Replacing one's own answer asks nothing.
  await row.getByTestId("answer-control").click();
  await page.keyboard.type("timber");
  await page.locator('[data-testid="answer-control-list"] [role="option"]').first().click();
  await qa.sleep(1500);
  t.ok(await page.getByTestId("reopen-warning").count() === 0, "replacing one's own answer asks nothing");
  for (const c of [ctx, lctx]) t.ok(c.qa.problems().length === 0, "no console errors, failed requests or 5xx", c.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-077", { question: target.id, dialog: text, history: hist.map((h) => ({ answer: h.answer, by: h.decidedBy?.name, supersededBy: h.supersededBy?.name })), notifications: replaced.length });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);

function CSS(s) { return s.replace(/["\\]/g, "\\$&"); }
