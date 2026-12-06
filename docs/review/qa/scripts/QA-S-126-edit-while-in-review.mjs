// QA-S-126 · While in review: edits withdraw it; Generate and the edits import are refused.
// The code's behaviour (QA-PLAN "Doc and code disagreements" 4): line edits, manual lines, input changes and answers
// withdraw the review; Generate and the edits import answer 409 revision_in_review.
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-126");
const s = await v.setup({ prefix: "qa-ver-rv", approval: true, sample: "S01", people: ["est", "appr", "appr2", "viewer"] });
const { owner, people: P, boq, project } = s;
const R = boq.currentRevision.id;
const xlsx = await v.runXlsx(P.est, s.run.id);
t.ok(xlsx && xlsx.subarray(0, 2).toString() === "PK", "pre: a workbook of the run to import");
const status = async () => (await v.getBoq(owner, boq.id)).currentRevision.status;
const withdrawn = () => v.audit(project.id, "revision.review_withdrawn");
const submitNow = async () => { const r = await v.submit(P.est, R, [P.appr.id, P.appr2.id], "please review"); if (r.status !== 200) throw new Error(`submit ${r.status} ${JSON.stringify(r.body)}`); };

await submitNow();
t.ok((await status()) === "in_review", "pre: in review");
// 1. Generate: refused
const gen = await qa.call(P.est, "POST", `/revisions/${R}/runs`);
t.ok(gen.status === 409 && v.code(gen) === "revision_in_review", "Generate while in review: 409 revision_in_review", `${gen.status} ${v.code(gen)}`);
// 2. Edits import: refused
const imp = await v.importEdits(P.est, R, xlsx);
t.ok(imp.status === 409 && imp.body?.code === "revision_in_review", "edits import while in review: 409 revision_in_review", `${imp.status} ${imp.body?.code}`);
// "Import lines" (line-import/read) while in review
t.ok((await status()) === "in_review", "still in review after the refused Generate and import");

// UI while in review: the sheet is read-only, the strip offers Withdraw with a hint
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, P.est);
const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
await page.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
await page.getByTestId("review-strip").waitFor();
await page.getByTestId("sheet-line").first().waitFor();
t.ok(await page.getByTestId("withdraw-review").isVisible(), "UI: the estimator sees Withdraw review");
t.ok((await page.getByTestId("generate").count()) === 0, "UI: no Generate while in review");
await page.getByTestId("sheet-line").nth(1).dblclick();
await qa.sleep(400);
t.ok((await page.getByTestId("cell-editor").count()) === 0, "UI: the sheet is read-only while in review (edits go through Withdraw)");
t.ok((await page.getByTestId("add-line").count()) === 0 || !(await page.getByTestId("add-line").first().isEnabled()), "UI: no Add line while in review");
await qa.shot(page, "QA-S-126-in-review-readonly");

// 3. A line edit by API withdraws the review (BR-23), reviewers told
const e1 = await v.editLine(P.est, boq.id, s.run.id, 4.5);
t.ok(e1.status === 200, "line edit while in review is accepted", e1.status);
t.ok((await status()) === "draft", "the line edit sent the version back to draft", await status());
let w = withdrawn();
t.ok(w.length === 1 && w[0][3].includes('"edited"'), "revision.review_withdrawn audited (reason edited)", w[0]?.[3]);
for (const role of ["appr", "appr2"]) {
  t.ok((await v.notifications(P[role])).some((n) => n.kind === "revision.review_withdrawn"), `${role} told the review was withdrawn`);
}
// Generate (allowed again), then input change in review
await v.runOn(P.est, R);
await submitNow();
const inputs = (await v.getBoq(owner, boq.id)).currentRevision.inputs;
const pi = await qa.call(P.est, "PATCH", `/revisions/${R}`, { inputs: { dictionaryVersionIds: [] } });
t.ok(pi.status === 200 && (await status()) === "draft", "an input change while in review withdraws it", `${pi.status} ${await status()}`);
await qa.must(P.est, "PATCH", `/revisions/${R}`, { inputs: { dictionaryVersionIds: inputs.dictionaryVersionIds } });
// Patching the same inputs (no change) must not withdraw
await v.runOn(P.est, R);
await submitNow();
const same = await qa.call(P.est, "PATCH", `/revisions/${R}`, { inputs: { dictionaryVersionIds: inputs.dictionaryVersionIds } });
t.ok(same.status === 200 && (await status()) === "in_review", "an input PATCH that changes nothing keeps the review", `${same.status} ${await status()}`);
// A manual line while in review withdraws
const ml = await qa.call(P.est, "POST", `/boqs/${boq.id}/manual-items`, { item: { id: "qa-site-setup", description: "Site setup", unit: "item", quantity: 1, kind: "other" } });
t.ok(ml.status === 201 && (await status()) === "draft", "a manual line while in review withdraws it", `${ml.status} ${v.code(ml)} ${await status()}`);
// The viewer and the approver cannot edit lines in review
await v.runOn(P.est, R);
await submitNow();
for (const role of ["viewer", "appr"]) {
  const r = await v.editLine(P[role], boq.id, s.run.id, 9);
  t.ok(r.status === 403, `${role} cannot edit a line (and so cannot withdraw by editing)`, `${r.status} ${v.code(r)}`);
}
t.ok((await status()) === "in_review", "still in review after the refused edits");

// 4. Withdraw through the UI
await page.reload({ waitUntil: "domcontentloaded" });
await page.getByTestId("withdraw-review").click();
await page.getByTestId("withdraw-confirm").click();
await page.getByTestId("review-strip").waitFor({ state: "detached" });
t.ok((await status()) === "draft", "Withdraw returns the version to draft");
w = withdrawn();
t.ok(w.some((row) => row[3].includes('"withdrawn"')), "revision.review_withdrawn audited (reason withdrawn)");
// reopenRevision by role and on a draft
const again = await qa.call(P.est, "POST", `/revisions/${R}/reopen`);
t.ok(again.status === 409 && v.code(again) === "invalid_transition", "Withdraw on a draft: 409 invalid_transition", `${again.status} ${v.code(again)}`);
await submitNow();
const vw = await qa.call(P.viewer, "POST", `/revisions/${R}/reopen`);
t.ok(vw.status === 403, "the viewer cannot withdraw", `${vw.status} ${v.code(vw)}`);
const aw = await qa.call(P.appr, "POST", `/revisions/${R}/reopen`);
t.ok(aw.status === 200 && (await status()) === "draft", "an approver can withdraw", `${aw.status} ${v.code(aw)}`);
// Positive control: once draft, the import is accepted
const imp2 = await v.importEdits(P.est, R, xlsx);
t.ok(imp2.status === 202, "the edits import is accepted again on the draft", `${imp2.status} ${imp2.body?.code}`);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 5));
await browser.close();
const r = t.done();
console.log(`QA-S-126: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
