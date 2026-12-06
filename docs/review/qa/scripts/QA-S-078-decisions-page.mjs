// QA-S-078 · Decisions page: sentences, edit, clear, history, CSV (lead; approver read-only; UI Playwright + API).
// Decisions from S01 (two name questions) and S05 (two contradictions and a room name).
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-078");
const { org, project, people } = await run.runOrg("s078", ["lead", "appr"]);
const { lead, appr } = people;
const s01 = await run.modelWith(lead, project.id, "S01", "Wall");
const s05 = await run.modelWith(lead, project.id, "S05", "Duplex");
const boq1 = await qa.createBoq(lead, project.id, "Wall", { models: [{ modelId: s01.model.id, modelVersionId: s01.version.id, discipline: "architecture" }] });
const boq5 = await qa.createBoq(lead, project.id, "Duplex", { models: [{ modelId: s05.model.id, modelVersionId: s05.version.id, discipline: "architecture" }] });
const r1 = await run.generateAndWait(lead, boq1.currentRevision.id);
const r5 = await run.generateAndWait(lead, boq5.currentRevision.id);
const qs = [...(await run.questions(lead, r1.id)), ...(await run.questions(lead, r5.id))];
await run.answer(lead, project.id, qs);
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, lead, { acceptDownloads: true });
  const page = await ctx.newPage();
  const url = `${qa.APP}/${org.slug}/projects/${project.id}/decisions`;
  await page.goto(url);
  await page.getByTestId("decision-row").first().waitFor({ timeout: 30_000 });
  const rows = page.getByTestId("decision-row");
  t.ok(await rows.count() === qs.length, `the page lists the ${qs.length} decisions`, await rows.count());
  const sentences = await page.getByTestId("decision-question").allInnerTexts();
  t.ok(sentences.every((s) => s.length > 10 && !/^(name|contradiction|unmatched):/.test(s) && /[.?]$/.test(s.trim())), "each decision reads as a sentence, not an id (review C-18)", sentences.slice(0, 5));
  // Columns aligned (G-049): every row's cells start at the header's x positions.
  const xs = await page.locator('[data-testid="decision-row"]').evaluateAll((els) => els.map((r) => [...r.children].map((c) => Math.round(c.getBoundingClientRect().left))));
  const head = await page.locator('[role="columnheader"]').evaluateAll((els) => els.map((c) => Math.round(c.getBoundingClientRect().left)));
  t.ok(xs.every((r) => JSON.stringify(r) === JSON.stringify(head)), "columns are aligned with the header (G-049)", { head, first: xs[0] });
  await qa.shot(page, "QA-S-078-page");

  // 2. Edit one (a contradiction: another option, with a note); clear one (a name question of S01).
  const contra = qs.find((q) => q.kind === "contradiction");
  const other = contra.answer.options.find((o) => o.value !== run.answerFor(contra));
  const crow = page.locator(`[data-testid="decision-row"][data-question-id="${contra.id}"]`);
  await crow.getByTestId("decision-edit").click();
  const dlg = page.getByTestId("decision-edit-dialog");
  await dlg.waitFor();
  await dlg.getByText(other.label.slice(0, 25)).first().click();
  await dlg.locator("textarea").fill("Checked on site — 1,5 m² ✓");
  await page.getByTestId("decision-save").click();
  await dlg.waitFor({ state: "detached", timeout: 15_000 });
  let ds = await qa.must(lead, "GET", `/projects/${project.id}/decisions`);
  const edited = ds.find((d) => d.questionId === contra.id);
  t.ok(edited.answer === other.value && edited.note === "Checked on site — 1,5 m² ✓", "Edit saves the new answer and note", [edited.answer, edited.note]);
  const name = qs.find((q) => q.field === "material");
  const nrow = page.locator(`[data-testid="decision-row"][data-question-id="${name.id}"]`);
  await nrow.getByTestId("decision-clear").click();
  await page.getByTestId("reopen-confirm").click({ timeout: 3000 }).catch(() => {});
  await nrow.waitFor({ state: "detached", timeout: 15_000 });
  ds = await qa.must(lead, "GET", `/projects/${project.id}/decisions`);
  t.ok(!ds.some((d) => d.questionId === name.id), "Clear removes the decision");
  const dict = await run.projectDictionary(lead, project.id);
  t.ok(!dict.doc?.entries?.some((e) => e.id === `answer:${name.field}:${name.raw}`), "clearing also removes the answer's project-dictionary entry", dict.doc?.entries?.map((e) => e.id));
  const r1b = await run.generateAndWait(lead, boq1.currentRevision.id);
  const back = (await run.questions(lead, r1b.id)).find((q) => q.id === name.id);
  t.ok(back && !back.decision && r1b.status === "needs_input", "the cleared question returns unanswered on the next run", r1b.status);

  // 3. History of the edited question.
  await crow.getByTestId("decision-history").click();
  const hrows = page.getByTestId("decision-history-row");
  await hrows.first().waitFor();
  const htext = await hrows.allInnerTexts();
  t.ok(await hrows.count() === 2 && (await page.locator('[data-testid="decision-history-row"][data-current="true"]').count()) === 1, "the history shows the current and the earlier answer (review D-25)", htext.map((s) => s.replace(/\s+/g, " ").slice(0, 120)));
  await qa.shot(page, "QA-S-078-history");
  await page.keyboard.press("Escape");

  // 4. CSV.
  const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }), page.getByTestId("decisions-export").click()]);
  const csv = await readFile(await download.path(), "utf8");
  const lines = csv.trim().split(/\r?\n/);
  const header = lines[0];
  t.ok(/status/.test(header) && /replaced_at/.test(header) && /replaced_by/.test(header), "the CSV has status, replaced_at, replaced_by", header);
  t.ok(lines.some((l) => /,current,|,current$|"current"/.test(l)) && lines.some((l) => /replaced/.test(l)) && lines.some((l) => /cleared/.test(l)), "the CSV carries current, replaced and cleared answers", lines.length);
  t.ok(csv.includes("Checked on site — 1,5 m² ✓"), "the CSV keeps the note's Unicode and decimal comma intact");
  t.ok(/\.csv$/.test(download.suggestedFilename()), "the download is a .csv", download.suggestedFilename());
  t.ok(ctx.qa.problems().length === 0, "lead: no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));

  // 5. The approver: read-only.
  const actx = await qa.signedInContext(browser, appr);
  const apage = await actx.newPage();
  await apage.goto(url);
  await apage.getByTestId("decision-row").first().waitFor({ timeout: 30_000 });
  const writes = await apage.locator('[data-testid="decision-edit"], [data-testid="decision-clear"]').count();
  t.ok(writes === 0, "the approver sees no Edit or Clear", writes);
  t.ok(await apage.getByTestId("decision-history").count() > 0, "the approver can open the history");
  const apost = await qa.call(appr, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: contra.id, kind: contra.kind, answer: run.answerFor(contra) }] });
  const adel = await qa.call(appr, "DELETE", `/decisions/${edited.id}`);
  t.ok(apost.status === 403 && adel.status === 403, "the approver's edit and clear are refused (403)", [apost.status, adel.status]);
  const acsv = await qa.call(appr, "GET", `/projects/${project.id}/decisions.csv`);
  t.ok(acsv.status === 200, "the approver may export the CSV", acsv.status);
  await qa.shot(apage, "QA-S-078-approver");
  t.ok(actx.qa.problems().length === 0, "approver: no console errors, failed requests or 5xx", actx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-078", { decisions: qs.length, sentences: sentences.slice(0, 5), csvHeader: header, csvLines: lines.length, history: htext.length });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
