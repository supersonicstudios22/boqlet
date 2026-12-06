// QA-S-076 · Questions tab: filters, bulk answer, dismiss, suggestions, 3D (estimator; viewer read-only; UI Playwright).
// S07: a needs-input run with name, contradiction and unmatched questions.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-076");
const { org, project, people } = await run.runOrg("s076", ["est", "viewer"]);
const { est, viewer } = people;
const arc = await run.modelWith(est, project.id, "S07", "ARC");
const boq = await qa.createBoq(est, project.id, "Questions", { models: [{ modelId: arc.model.id, modelVersionId: arc.version.id, discipline: "architecture" }] });
const r0 = await run.generateAndWait(est, boq.currentRevision.id);
const browser = await chromium.launch();
const rowIds = (page, scope = "") => page.locator(`${scope} [data-testid="question-row"]`).evaluateAll((els) => els.map((e) => e.getAttribute("data-question-id")));
try {
  const qs = await run.questions(est, r0.id);
  const byId = new Map(qs.map((q) => [q.id, q]));
  const kinds = [...new Set(qs.map((q) => q.kind))];
  t.ok(r0.status === "needs_input" && ["unknown_name", "contradiction", "unmatched"].every((k) => kinds.includes(k)), "the S07 run needs input with name, contradiction and unmatched questions", { status: r0.status, kinds, n: qs.length });
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
  await page.goto(`${base}?tab=questions`);
  await page.getByTestId("question-row").first().waitFor({ timeout: 30_000 });
  const all = await rowIds(page);
  t.ok(all.length === qs.length, "the tab lists every unanswered question (alike groups and the info section included)", [all.length, qs.length]);
  await qa.shot(page, "QA-S-076-tab");

  // 1. Filters: kind, unanswered; model filter only when federated.
  for (const k of ["contradiction", "unmatched", "unknown_name"]) {
    await page.getByTestId("questions-kind").selectOption(k);
    await qa.sleep(400);
    const ids = await rowIds(page);
    t.ok(ids.length === qs.filter((q) => q.kind === k).length && ids.every((id) => byId.get(id)?.kind === k), `the kind filter "${k}" narrows to exactly those questions`, ids.length);
  }
  await page.getByTestId("questions-kind").selectOption("");
  t.ok(await page.getByTestId("questions-model").count() === 0, "one model: no model filter (it appears for a federated BoQ)");
  // Order: unanswered, blocking first, then kind, then occurrences (most first).
  const main = await page.locator('[data-testid="questions-list"] > [data-testid="question-row"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-question-id")));
  const seq = main.map((id) => byId.get(id)).filter(Boolean);
  const sortedOk = seq.every((q, i) => i === 0 || !(seq[i - 1].blocking === q.blocking && seq[i - 1].kind === q.kind) || (seq[i - 1].occurrences ?? 0) >= (q.occurrences ?? 0));
  t.ok(sortedOk && seq.findIndex((q) => !q.blocking) >= seq.filter((q) => q.blocking).length - 1, "names are sorted by occurrences, blocking first (FL-7)", seq.slice(0, 6).map((q) => `${q.blocking ? "B" : "-"}${q.kind[0]}${q.occurrences}`));
  // A contradiction in words: the file says …; the geometry measures … (difference).
  const contra = qs.find((q) => q.code === "question.contradiction");
  const contraText = await page.locator(`[data-question-id="${contra.id}"] [data-testid="question-message"]`).innerText();
  t.ok(/the file (says|gives).*; the geometry measures/.test(contraText), "a contradiction reads \"the file says …; the geometry measures …\"", contraText);
  t.ok(/[−-]\s?\d+(\.\d+)?\s?%|\+\s?\d+(\.\d+)?\s?%/.test(contraText), "the contradiction gives the difference in % (e.g. \"(−10 %)\")", contraText);

  // 2. Bulk: two name questions of one category, one term, "also add to project dictionary" on.
  const names = qs.filter((q) => q.kind === "unknown_name" && q.answer.category === "material" && !q.blocking);
  const pair = names.slice(0, 2);
  const dictBefore = await run.projectDictionary(est, project.id);
  t.ok(await page.getByTestId("to-project-dictionary").isChecked(), "\"also add to project dictionary\" is on by default");
  await page.locator('[data-testid="questions-info"] > summary').click().catch(() => {});
  for (const q of pair) await page.locator(`[data-question-id="${q.id}"] [data-testid="question-select"]`).check();
  await page.getByTestId("bulk-bar").waitFor();
  await page.getByTestId("bulk-answer").click();
  await page.keyboard.type("in situ");
  const opt = page.locator('[data-testid="bulk-answer-list"] [role="option"]').first();
  await opt.waitFor({ timeout: 10_000 });
  const optText = await opt.innerText();
  await opt.click();
  await page.getByTestId("bulk-apply").click();
  await page.getByTestId("bulk-bar").waitFor({ state: "detached", timeout: 15_000 });
  const d1 = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  const bulkDecisions = d1.filter((d) => pair.some((q) => q.id === d.questionId));
  t.ok(bulkDecisions.length === 2 && new Set(bulkDecisions.map((d) => d.answer)).size === 1, "bulk answer writes one decision per question, same term", bulkDecisions.map((d) => `${d.questionId}=${d.answer}`));
  t.ok(/concrete/i.test(optText) && /in[- ]situ/i.test(optText), "the picker offers \"concrete › in situ\"", optText.replace(/\s+/g, " "));
  const dictAfter = await run.projectDictionary(est, project.id);
  t.ok(dictAfter.number > dictBefore.number && pair.every((q) => dictAfter.text.includes(q.raw)), "the project dictionary got the entries", { before: dictBefore.number, after: dictAfter.number });
  await qa.shot(page, "QA-S-076-bulk");

  // 3. Dismiss an info question.
  const info = qs.find((q) => !q.blocking && q.kind === "unmatched");
  await page.locator(`[data-question-id="${info.id}"] [data-testid="dismiss"]`).click();
  await qa.sleep(1500);
  const d2 = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  const dismissed = d2.find((d) => d.questionId === info.id);
  t.ok(dismissed && dismissed.answer === null, "dismiss stores a null answer for the info question", dismissed?.answer);
  t.ok(await page.locator(`[data-question-id="${blocking0()?.id}"] [data-testid="dismiss"]`).count() === 0, "a blocking question offers no Dismiss");
  function blocking0() { return qs.find((q) => q.blocking); }

  // 4. One click accepts a preselected suggestion (a contradiction's recommended option).
  const sug = qs.find((q) => q.kind === "contradiction" && q.answer.options?.some((o) => o.recommended) && !d2.some((d) => d.questionId === q.id));
  const rec = sug.answer.options.find((o) => o.recommended);
  const radio = page.locator(`[data-question-id="${sug.id}"] [data-testid="answer-control"] [role="radio"], [data-question-id="${sug.id}"] [data-testid="answer-control"] input[type="radio"]`);
  const recRadio = page.locator(`[data-question-id="${sug.id}"] [data-testid="answer-control"]`).getByText(rec.label.slice(0, 20), { exact: false }).first();
  const preselected = await page.locator(`[data-question-id="${sug.id}"] [data-testid="answer-control"] [aria-checked="true"], [data-question-id="${sug.id}"] [data-testid="answer-control"] input:checked`).count();
  t.ok(preselected === 1, "the recommended option is preselected", { radios: await radio.count(), preselected });
  await recRadio.click();
  await qa.sleep(1500);
  const d3 = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  t.ok(d3.some((d) => d.questionId === sug.id && d.answer === rec.value), "one click on the preselected suggestion saves it (TF-173)", d3.find((d) => d.questionId === sug.id)?.answer);

  // 5. Show in 3D.
  const with3d = qs.find((q) => q.guids?.length && !d3.some((d) => d.questionId === q.id));
  const link = page.locator(`[data-question-id="${with3d.id}"] [data-testid="question-show-in-3d"]`);
  const href = await link.getAttribute("href");
  // Up to 300 GlobalIds travel in the link (`guids=`); a larger selection travels as `?question=` (D-55, viewer-tab.tsx).
  const linkGuids = new URL(href, qa.APP).searchParams.get("guids")?.split(",") ?? [];
  const viaQuestion = new URL(href, qa.APP).searchParams.get("question");
  const linkOk = with3d.guids.length > 300 ? viaQuestion === with3d.id : JSON.stringify([...linkGuids].sort()) === JSON.stringify([...with3d.guids].sort());
  t.ok(/tab=viewer/.test(href) && linkOk, "\"Show in 3D\" opens the viewer on the question's elements (`guids=` up to 300, else `?question=`, D-55)", { href: href.slice(0, 160), guids: with3d.guids.length });
  const geometry = page.waitForResponse((r) => /\/geometry|\/scene|meshes/.test(r.url()), { timeout: 60_000 }).catch(() => null);
  await link.click();
  await page.waitForURL(/tab=viewer/, { timeout: 15_000 });
  const g = await geometry;
  t.ok(g && g.status() < 400, "the viewer loads the model's geometry", g ? `${g.status()} ${g.url().slice(0, 100)}` : "no geometry request");
  await qa.sleep(4000);
  await qa.shot(page, "QA-S-076-3d");
  // The viewer draws the focused elements strongly and frames them (no DOM marker: see the screenshot QA-S-076-3d.png).
  const loadedModels = await page.locator('[data-testid="viewer-model"][data-loaded="true"]').count();
  t.ok(loadedModels > 0 && /guids=|question=/.test(page.url()), "the viewer opens on the question's elements (drawn strongly and framed: screenshot)", { loadedModels, url: page.url().slice(-80) });
  t.ok(ctx.qa.problems().length === 0, "estimator: no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));

  // 6. Viewer: read-only.
  const vctx = await qa.signedInContext(browser, viewer);
  const vpage = await vctx.newPage();
  await vpage.goto(`${base}?tab=questions`);
  await vpage.getByTestId("questions-state").waitFor({ timeout: 30_000 });
  await vpage.getByTestId("questions-state").selectOption("all");
  await vpage.getByTestId("question-row").first().waitFor();
  const controls = await vpage.locator('[data-testid="answer-control"], [data-testid="dismiss"], [data-testid="question-candidate"], [data-testid="clear-answer"], [data-testid="bulk-bar"], [data-testid="to-project-dictionary"]').count();
  const enabledBoxes = await vpage.locator('[data-testid="question-select"]:not([disabled])').count();
  const shownAnswers = await vpage.getByTestId("question-answer").count();
  t.ok(controls === 0 && enabledBoxes === 0, "the viewer sees no answer controls (read-only, Q44)", { controls, enabledBoxes });
  t.ok(shownAnswers >= 3, "the viewer sees the answers", shownAnswers);
  const vpost = await qa.call(viewer, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: info.id, kind: info.kind, answer: "exclude" }] });
  t.ok(vpost.status === 403, "a viewer's answer is refused (403)", vpost.status);
  await qa.shot(vpage, "QA-S-076-viewer");
  t.ok(vctx.qa.problems().length === 0, "viewer: no console errors, failed requests or 5xx", vctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-076", { questions: qs.length, kinds, bulk: bulkDecisions.map((d) => [d.questionId, d.answer]), dictionary: [dictBefore.number, dictAfter.number], contradiction: contraText, href, picked: optText });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
