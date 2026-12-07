// QA-S-120 · Save version with approval off; QA-S-121 · Save refused while changes are pending.
// Org qa-ver-off (Team, approval off), project P-ver, BoQ "Ver A" on S01 (2 blocking questions; a small sample keeps
// the shared engine queue free, brief "prefer small samples").
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-120");
const s = await v.setup({ prefix: "qa-ver-off", sample: "S01" });
const { owner, people: P, boq, project } = s;
const A = boq.currentRevision.id;
t.ok(s.run.stats.blockingQuestions > 0, "pre: the run has open blocking questions", s.run.stats.blockingQuestions);

// --- 1. Save version through the UI as the estimator: note + "not in the models" tick
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, P.est);
const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
await page.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
const saveBtn = page.getByTestId("save-version");
await saveBtn.waitFor({ timeout: 30_000 });
t.ok(await saveBtn.isEnabled(), "estimator sees an enabled Save version");
await saveBtn.click();
const dialog = page.getByTestId("save-version-dialog");
await dialog.waitFor();
t.ok(await dialog.getByTestId("save-open-questions").isVisible(), "the dialog says blocking questions are open");
const submit = dialog.getByTestId("save-version-submit");
t.ok(await submit.isDisabled(), "Save is disabled until the 'not in the models' tick");
await dialog.getByTestId("version-note").fill("Tender issue — první verze, Čačak ✓");
await dialog.getByTestId("save-not-modelled-tick").check();
await qa.shot(page, "QA-S-120-save-dialog");
await submit.click();
await dialog.waitFor({ state: "hidden", timeout: 30_000 });

// --- API: A issued, open questions counted, next working version B
const revs = await v.revisions(owner, boq.id);
const a = revs.find((r) => r.id === A);
const working = revs.find((r) => r.status !== "issued");
t.ok(a?.status === "issued" && a.label === "A", "version A is issued", { status: a?.status, label: a?.label });
t.ok(a?.openQuestionsAtSave === s.run.stats.blockingQuestions, "A records its open blocking questions (BR-22)", a?.openQuestionsAtSave);
t.ok(a?.issueNote === "Tender issue — první verze, Čačak ✓", "the note is kept with Unicode", a?.issueNote);
t.ok(a?.issuedBy?.id === P.est.id, "issued by the estimator");
t.ok(a?.frozen?.runId === s.run.id && a?.frozen?.exportIds?.length === 1, "A is frozen with its run and one Excel export", a?.frozen);
t.ok(working && working.status === "draft" && working.label === "B", "a new working version B, draft (BR-21)", { label: working?.label, status: working?.status });
t.ok(working?.basedOnRevisionId === A, "B.basedOnRevisionId = A");
const norm = (i) => JSON.stringify({ ...i, models: (i?.models ?? []).map(({ newerVersionAvailable, ...m }) => m) });
t.ok(norm(working?.inputs) === norm(a?.inputs), "B has the same inputs as A", norm(working?.inputs) === norm(a?.inputs) ? undefined : { a: a?.inputs, b: working?.inputs });
t.ok(revs.filter((r) => r.status !== "issued").length === 1, "one working version only (BR-21)");
const b0 = await v.getBoq(owner, boq.id);
t.ok(b0.currentRevision.id === working?.id && b0.latestIssuedRevisionId === A, "the BoQ points at B and at A as last saved");
t.ok(v.audit(project.id, "version.saved").length === 1, "version.saved audited");

// --- 2. The Versions tab
await page.goto(v.boqUrl(s, "?tab=versions"), { waitUntil: "domcontentloaded" });
const row = page.locator('[data-testid="saved-version"][data-label="A"]');
await row.waitFor({ timeout: 20_000 });
t.ok(await row.getByTestId("saved-open-questions").isVisible(), "Versions tab marks A with its open questions");
t.ok((await row.textContent()).includes("Tender issue"), "Versions tab shows the note");
await qa.shot(page, "QA-S-120-versions-tab");

// --- 3. The frozen Excel twice (BR-25), and once through the UI
const exportId = a.frozen.exportIds[0];
const early = qa.sql(`SELECT j.status FROM exports e JOIN jobs j ON j.id = e.job_id WHERE e.id = ${qa.quote(exportId)}`);
if (early !== "succeeded") {
  // The frozen file is still being written (the engine queue is shared): what does the Versions tab say?
  ctx.qa.clear();
  // BUG-118: the row reads "Writing the Excel…" and offers no download until the job has written the file.
  await page.waitForFunction(() => { const c = document.querySelector('[data-testid="saved-version"][data-label="A"] [data-testid="version-excel-state"]'); return c && c.getAttribute("data-state") !== "reading"; }, null, { timeout: 20_000 }).catch(() => {});
  const state = await row.getByTestId("version-excel-state").getAttribute("data-state").catch(() => null);
  const offered = await row.getByTestId("version-excel").count();
  const jobNow = qa.sql(`SELECT j.status FROM exports e JOIN jobs j ON j.id = e.job_id WHERE e.id = ${qa.quote(exportId)}`);
  const notes = ctx.qa.problems();
  console.log(`INFO before the frozen Excel is written (job ${early}, now ${jobNow}): the row is "${state}"; console ${JSON.stringify(notes.map((p) => p.text))}`);
  t.ok(notes.length === 0, "UI: before the frozen Excel is written there is no failed request in the console", notes.map((p) => p.text));
  t.ok((state === "writing" && offered === 0) || jobNow === "succeeded", "UI: before the frozen Excel is written the row says so and offers no download (BUG-118)", { state, offered, jobNow });
  ctx.qa.clear();
}
const ex = await v.waitExport(owner, exportId);
t.ok(ex.status === "ready" || ex.status === "succeeded" || ex.status === "complete", "the frozen export is ready", ex.status);
const list = await qa.must(owner, "GET", `/revisions/${A}/exports`);
t.ok((list.items ?? list).some((e) => e.id === exportId), "listRevisionExports lists the frozen export");
const d1 = await v.downloadBytes(P.viewer, exportId);
await qa.sleep(1500);
const d2 = await v.downloadBytes(P.est, exportId);
const h = (b) => (b ? createHash("sha256").update(b).digest("hex") : null);
t.ok(d1 && d1.length > 1000 && h(d1) === h(d2), "the frozen Excel is the same file each time (BR-25)", { size: d1?.length, h1: h(d1)?.slice(0, 12), h2: h(d2)?.slice(0, 12) });
t.ok(d1 && d1.subarray(0, 2).toString() === "PK", "it is an xlsx (zip)");
const [download] = await Promise.all([page.waitForEvent("download", { timeout: 30_000 }).catch(() => null), row.getByTestId("version-excel").click()]);
if (download) {
  const file = await download.path();
  const bytes = (await import("node:fs")).readFileSync(file);
  t.ok(h(bytes) === h(d1), "the Versions tab's download is the same file", download.suggestedFilename());
} else t.ok(false, "the Versions tab's download starts");

// --- 4. Every write to A: 409 revision_locked for every role (BR-20)
const writes = [
  ["updateRevisionInputs", "PATCH", `/revisions/${A}`, { inputs: { dictionaryVersionIds: [] } }],
  ["generateRun", "POST", `/revisions/${A}/runs`, undefined],
  ["submitRevision", "POST", `/revisions/${A}/submit`, { reviewerIds: [P.appr.id], notModelledConfirmed: true }],
  ["issueRevision", "POST", `/revisions/${A}/issue`, { notModelledConfirmed: true, label: "A2" }],
  ["approveRevision", "POST", `/revisions/${A}/approve`, {}],
  ["requestRevisionChanges", "POST", `/revisions/${A}/request-changes`, { comment: "x" }],
  ["reopenRevision", "POST", `/revisions/${A}/reopen`, undefined],
  ["addReviewComment", "POST", `/revisions/${A}/comments`, { text: "x" }],
];
const matrix = {};
const roles = { owner, lead: P.lead, est: P.est, appr: P.appr, viewer: P.viewer };
for (const [role, who] of Object.entries(roles)) {
  for (const [op, m, route, body] of writes) {
    const r = await qa.call(who, m, route, body);
    matrix[`${role} ${op}`] = `${r.status} ${v.code(r)}`;
    t.ok(r.status === 409 || r.status === 403, `${role} ${op} on saved A is refused`, `${r.status} ${v.code(r)}`);
  }
  // The edits import on A (multipart with A's own frozen Excel)
  const form = new FormData();
  form.append("file", new Blob([d1]), "A.xlsx");
  const r = await fetch(`${qa.API}/revisions/${A}/edits-import`, { method: "POST", headers: { Cookie: who.cookie, Origin: qa.APP }, body: form });
  const body = await r.json().catch(() => ({}));
  matrix[`${role} importBoqEdits`] = `${r.status} ${body.code}`;
  t.ok(r.status === 409 || r.status === 403, `${role} importBoqEdits on saved A is refused`, `${r.status} ${body.code}`);
}
// Writers whose role allows the operation must get revision_locked (BR-20), not another code.
for (const op of ["updateRevisionInputs", "generateRun", "issueRevision"]) {
  for (const role of ["owner", "lead", "est"]) t.ok(matrix[`${role} ${op}`] === "409 revision_locked", `${role} ${op} answers 409 revision_locked`, matrix[`${role} ${op}`]);
}
t.ok(matrix["owner importBoqEdits"] === "409 revision_locked", "owner importBoqEdits on A answers 409 revision_locked", matrix["owner importBoqEdits"]);
const aAfter = (await v.revisions(owner, boq.id)).find((r) => r.id === A);
t.ok(JSON.stringify(aAfter.frozen) === JSON.stringify(a.frozen) && aAfter.status === "issued" && aAfter.label === "A", "A is unchanged after the attempts");
await qa.evidence("QA-S-120-locked-matrix", matrix);

// --- notModelledConfirmed is required with approval off
const noTick = await qa.call(P.est, "POST", `/revisions/${working.id}/issue`, { note: "x" });
t.ok(noTick.status === 400 && noTick.body?.details?.field === "notModelledConfirmed", "saving without the tick answers 400 naming notModelledConfirmed", `${noTick.status} ${v.code(noTick)}`);
// roles that may not save: approver and viewer get 403
for (const role of ["appr", "viewer"]) {
  const r = await qa.call(P[role], "POST", `/revisions/${working.id}/issue`, { notModelledConfirmed: true });
  t.ok(r.status === 403, `${role} cannot save a version (approval off)`, `${r.status} ${v.code(r)}`);
}
const problems120 = ctx.qa.problems();
t.ok(problems120.length === 0, "no console errors or failed requests on the BoQ page", problems120.slice(0, 5));
const r120 = t.done();
ctx.qa.clear();

// =========================================================================================== QA-S-121
const u = qa.checks("QA-S-121");
const B = working.id;
// a line edit on the working version: pending change
const edit = await v.editLine(P.est, boq.id, s.run.id, 3.25);
u.ok(edit.status === 200, "line edit on B", edit.status);
const pend = await v.getBoq(P.est, boq.id);
u.ok((pend.currentRevision.pendingChanges ?? []).length > 0, "B lists pending changes", pend.currentRevision.pendingChanges);
const refused = await qa.call(P.est, "POST", `/revisions/${B}/issue`, { notModelledConfirmed: true });
u.ok(refused.status === 409 && v.code(refused) === "not_ready", "save with a pending edit: 409 not_ready", `${refused.status} ${v.code(refused)}`);
u.ok(Array.isArray(refused.body?.details?.pendingChanges) && refused.body.details.pendingChanges.length > 0, "the 409 names the pending changes", refused.body?.details);
// an answer is pending too
const qs = await v.questions(P.est, s.run.id);
const ans = await v.answer(P.est, project.id, qs.filter((q) => q.blocking).slice(0, 1));
u.ok(ans.status === 200, "answer one blocking question", ans.status);
const pend2 = await v.getBoq(P.est, boq.id);
u.ok((pend2.currentRevision.pendingChanges ?? []).length >= 2, "the answer is a pending change too", pend2.currentRevision.pendingChanges);
// UI: the save button explains and Generate is offered
await page.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
const save2 = page.getByTestId("save-version");
await save2.waitFor();
const disabled = await save2.isDisabled();
await page.getByTestId("generate").waitFor();
const box = await save2.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await qa.sleep(1200);
const tip = await page.locator('[data-slot="tooltip"]').allTextContents().catch(() => []);
const header = (await page.getByTestId("boq-header").textContent()) ?? "";
u.ok(disabled, "UI: Save version is disabled while changes are pending");
u.ok(/generate again/i.test(header), "UI: the header explains, in visible text, that the BoQ must be generated again", header.replace(/\s+/g, " ").slice(0, 200));
console.log(`INFO the disabled Save's tooltip on hover: ${JSON.stringify(tip)}`);
u.ok(await page.getByTestId("generate").isVisible(), "UI: Generate is offered");
await qa.shot(page, "QA-S-121-pending");
// Generate, then save: label B (sequential, BR-26)
const run2 = await v.runOn(P.est, B);
u.ok(["complete", "needs_input"].includes(run2.status), "Generate finishes", run2.status);
const after = await v.getBoq(P.est, boq.id);
u.ok((after.currentRevision.pendingChanges ?? []).length === 0, "nothing pending after Generate", after.currentRevision.pendingChanges);
// double submit: two saves at once, one wins
const [x1, x2] = await Promise.all([
  qa.call(P.est, "POST", `/revisions/${B}/issue`, { notModelledConfirmed: true, note: "second" }),
  qa.call(P.est, "POST", `/revisions/${B}/issue`, { notModelledConfirmed: true, note: "second" }),
]);
const statuses = [x1.status, x2.status].sort();
u.ok(statuses[0] === 200 && statuses[1] === 409, "two saves at once: one 200, one 409", [`${x1.status} ${v.code(x1)}`, `${x2.status} ${v.code(x2)}`]);
const revs2 = await v.revisions(owner, boq.id);
u.ok(revs2.filter((r) => r.status === "issued").map((r) => r.label).join(",") === "A,B" || revs2.filter((r) => r.status === "issued").map((r) => r.label).sort().join(",") === "A,B", "saved versions are A and B", revs2.map((r) => `${r.label}:${r.status}`));
u.ok(revs2.filter((r) => r.status !== "issued").length === 1 && revs2.find((r) => r.status !== "issued").label === "C", "the next working version is C", revs2.map((r) => `${r.label}:${r.status}`));
const problems121 = ctx.qa.problems();
u.ok(problems121.length === 0, "no console errors or failed requests", problems121.slice(0, 5));
await browser.close();
const r121 = u.done();
console.log(`QA-S-120: ${r120.toUpperCase()}`);
console.log(`QA-S-121: ${r121.toUpperCase()}`);
process.exit(r120 === "pass" && r121 === "pass" ? 0 : 1);
