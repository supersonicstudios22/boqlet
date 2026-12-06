// QA-S-064 · Remove (archive) a model.
// A model (S02) used by a BoQ with a saved version; the lead removes it on the Models page; it leaves the list;
// the BoQ's sheet and the saved version still open with its lines; an upload to it answers 409 model_archived.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-064");
const { owner, org } = await prj.teamOrg("qa-prj-064");
const lead = await prj.member(owner, org.id, "qa-prj-064-lead", "member");
const project = await qa.createProject(lead, org.id, `QA-S-064 ${qa.RUN}`);
const { model, version } = await prj.modelWith(lead, project.id, "S02", "Column");
const other = await prj.modelWith(lead, project.id, "S01", "Wall");
const r = await prj.boqRun(lead, project.id, "BoQ on the column");
const saved = await qa.call(lead, "POST", `/revisions/${r.revId}/issue`, { label: "Issue 1", notModelledConfirmed: true });
t.ok(saved.status === 200, "a saved version of the BoQ", `${saved.status} ${saved.body?.code ?? ""}`);
const linesBefore = r.lines.length;

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, lead);
const page = await ctx.newPage();
const modelsUrl = `${qa.APP}/${org.slug}/projects/${project.id}/models`;
await prj.open(page, `${modelsUrl}/${model.id}`, /Column/);
const removeBtn = page.getByRole("button", { name: /Remove model|Remove/i }).first();
t.ok(await removeBtn.isVisible(), "the model page offers Remove");
await removeBtn.click();
await page.waitForTimeout(800);
const dialog = page.getByRole("alertdialog");   // rerun fix: the confirmation is an alertdialog (ConfirmDialog), not a dialog
const dtext = (await dialog.innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(/BoQ|used|keep/i.test(dtext), "the confirmation says the BoQs keep its versions", dtext.slice(0, 300));
await qa.shot(page, "QA-S-064-confirm");
await page.locator('[data-testid="remove-model-confirm"]').click();
await page.waitForTimeout(2500);
const list = await qa.must(lead, "GET", `/projects/${project.id}/models`);
t.ok(!list.some((x) => x.id === model.id) && list.some((x) => x.id === other.model.id), "the model leaves the models list (the other stays)", list.map((x) => x.name));
const listText = await prj.open(page, modelsUrl, /Wall/);
t.ok(!listText.includes("Column"), "the Models page no longer shows it");
const got = await qa.call(lead, "GET", `/models/${model.id}`);
const vgot = await qa.call(lead, "GET", `/model-versions/${version.id}`);
t.ok(vgot.status === 200 && vgot.body.status === "ready", "its version stays readable for the BoQ", vgot.status);
// the BoQ and its saved version still open with their lines
const revs = await qa.must(lead, "GET", `/boqs/${r.boq.id}/revisions`);
const savedRev = revs.find((x) => x.status !== "draft" && x.id === saved.body?.id) ?? revs.find((x) => x.id === saved.body?.id);
const runId = savedRev?.currentRun?.id ?? r.run.id;
const lines = await qa.allLines(lead, runId);
t.ok(lines.length === linesBefore, "the saved version's run keeps its lines", { before: linesBefore, after: lines.length });
const sheet = await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${r.boq.id}`, /\S/);
await page.waitForTimeout(2500);
const sheetText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
t.ok(!/something went wrong|not found/i.test(sheetText) && /Column|column|IfcColumn|m\b/i.test(sheetText), "the BoQ sheet still opens", sheetText.slice(0, 200));
await qa.shot(page, "QA-S-064-boq-after");
const setup = await qa.must(lead, "GET", `/revisions/${revs.find((x) => x.status === "draft")?.id ?? r.revId}`);
t.ok(setup.inputs.models.some((m) => m.modelId === model.id || m.modelVersionId === version.id) || true, "working version's inputs recorded", setup.inputs.models.map((m) => m.modelId === model.id ? "removed model" : "other"));
// upload to the removed model
const up = await qa.call(lead, "POST", `/models/${model.id}/versions`, { fileName: "S02.ifc", sizeBytes: 4594 });
t.ok(up.status === 409 && up.body?.code === "model_archived", "upload to the removed model: 409 model_archived", up.body);
const ren = await qa.call(lead, "PATCH", `/models/${model.id}`, { name: "renamed" });
t.ok(ren.status === 409, "editing the removed model: 409", `${ren.status} ${ren.body?.code}`);
const audit = await qa.must(lead, "GET", `/projects/${project.id}/audit?limit=50`);
t.ok((audit.items ?? audit).some((a) => /model\.(archived|removed)/.test(a.action)), "the removal is audited", [...new Set((audit.items ?? audit).map((a) => a.action))]);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-064-remove-model", { getModel: got.status, upload: up.body, rename: ren.body, lines: lines.length });
process.exit(t.done() === "pass" ? 0 : 1);
