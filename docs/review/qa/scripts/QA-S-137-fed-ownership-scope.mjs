// QA-S-137 · Ownership and scope per revision (estimator; UI Playwright + API).
// "Fed F01" (S07 architecture + S08 structure). In the Setup tab: S08's discipline changed for this BoQ only (to MEP),
// and a BoQ scope rule excluding IfcFurnishingElement from S07. Generate. Expected: the revision inputs carry both
// (BR-31, D-34), the models keep their own discipline and scope, the run's model report counts what was left out, the
// furniture leaves the lines, and another BoQ of the project still takes the models' own settings.
import * as fed from "./QA-S-133-139-fed-lib.mjs";
const { qa } = fed;

const t = qa.checks("QA-S-137");
const { chromium } = fed.pw();
const f = await fed.fedOrg();
await fed.seed(f);
const { est } = f;
const P = await fed.fedProject(f, "Fed F01 scope", [["S07", "architecture", "S07 ARC"], ["S08", "structure", "S08 STR"]]);
const s07 = P.models.S07, s08 = P.models.S08;
const boq = await qa.createBoq(est, P.project.id, "Fed F01");
const rev = boq.currentRevision;
const run1 = await fed.generate(est, rev.id);
const lines1 = await fed.allPages(est, `/runs/${run1.id}/lines?include=trace&limit=5000`);
const report1 = (await qa.must(est, "GET", `/runs/${run1.id}`)).models ?? [];
// What the rule should select in S07: the engine's preview
const prev = await qa.must(est, "POST", `/model-versions/${s07.version.id}/scope-preview`, { scope: { exclude: [{ ifcClass: "IfcFurnishingElement" }] } });
let expectExcluded = null;
console.log(`INFO scope preview of 'exclude IfcFurnishingElement' on S07: ${JSON.stringify(prev).slice(0, 300)}`);

// ---------------------------------------------------------------------------------------------- 1. Setup tab
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);
const url = (q = "") => `${qa.APP}/${f.org.slug}/projects/${P.project.id}/boqs/${boq.id}${q}`;
await page.goto(url("?tab=setup"), { waitUntil: "domcontentloaded" });
await page.getByTestId("setup-models").waitFor();
const row08 = page.getByTestId("setup-model-S08 STR");
await row08.waitFor();
const discSelect = row08.locator("select").nth(1);
const discOptions = await discSelect.locator("option").evaluateAll((os) => os.map((o) => o.value));
console.log(`INFO discipline options in the Setup tab: ${discOptions.join(", ")}`);
await discSelect.selectOption("mep");
await page.waitForTimeout(2500);
let r = await qa.must(est, "GET", `/revisions/${rev.id}`);
t.ok(r.inputs.models.find((m) => m.modelId === s08.model.id)?.discipline === "mep", "1: S08's discipline is MEP for this BoQ (revision inputs)", r.inputs.models.map((m) => m.discipline));
await page.getByTestId("edit-scope-S07 ARC").click();
await page.getByTestId("scope-dialog").waitFor();
await page.locator("[data-testid=scope-exclude] [data-testid=class-picker]").selectOption("IfcFurnishingElement");
await page.waitForFunction(() => { const p = document.querySelector("[data-testid=scope-exclude] [data-testid=scope-preview]"); return p && p.getAttribute("data-state") !== "counting"; }, null, { timeout: 60_000 }).catch(() => null);
const pv = page.locator("[data-testid=scope-exclude] [data-testid=scope-preview]").first();
const pvState = (await pv.count()) ? { state: await pv.getAttribute("data-state"), count: await pv.getAttribute("data-count"), text: (await pv.innerText()).replace(/\s+/g, " ") } : null;
console.log(`INFO dialog preview: ${JSON.stringify(pvState)}`);
await qa.shot(page, "QA-S-137-scope-dialog");
// S07 (IFC4) holds its furniture as IfcFurniture (32) and IfcSystemFurnitureElement (3), both subtypes of
// IfcFurnishingElement: "exclude IfcFurnishingElement" should select them.
const scene07 = await qa.must(est, "GET", `/model-versions/${s07.version.id}/scene`);
const sceneEls = Array.isArray(scene07.elements) ? scene07.elements : Object.values(scene07.elements);
const furnitureInModel = sceneEls.filter((e) => ["IfcFurnishingElement", "IfcFurniture", "IfcSystemFurnitureElement"].includes(e.ifcClass)).length;
t.ok(pvState?.state === "count" && Number(pvState.count) === furnitureInModel, `1: 'exclude IfcFurnishingElement' selects S07's ${furnitureInModel} furnishing elements (IfcFurniture, IfcSystemFurnitureElement are its subtypes)`, { preview: pvState, apiPreview: prev.exclude?.[0] });
// The workaround a person finds: the subtypes by name, from the same picker
for (const c of ["IfcFurniture", "IfcSystemFurnitureElement"]) await page.locator("[data-testid=scope-exclude] [data-testid=class-picker]").last().selectOption(c);
await page.waitForTimeout(2500);
const pvAll = await page.locator("[data-testid=scope-exclude] [data-testid=scope-preview]").evaluateAll((ps) => ps.map((p) => [p.getAttribute("data-state"), p.getAttribute("data-count")]));
console.log(`INFO dialog previews with the subtypes added: ${JSON.stringify(pvAll)}`);
await qa.shot(page, "QA-S-137-scope-dialog-subtypes");
await page.getByTestId("scope-save").click();
await page.getByTestId("scope-dialog").waitFor({ state: "detached" });
await page.waitForTimeout(1500);
const summary07 = await page.getByTestId("scope-summary-S07 ARC").innerText();
t.ok(/3/.test(summary07), "1: the Setup tab says S07 has three scope rules in this BoQ", summary07);
await qa.shot(page, "QA-S-137-setup");
r = await qa.must(est, "GET", `/revisions/${rev.id}`);
const in07 = r.inputs.models.find((m) => m.modelId === s07.model.id);
t.ok(JSON.stringify(in07?.scope ?? {}).includes("IfcFurnishingElement"), "1: S07's scope rule is in the revision inputs", in07?.scope);
// The rules overlap since BUG-038 (the parent class takes the subtypes the dialog added beside it): the elements they
// leave out together are one rule of all of them, not the sum of each rule's count.
const prevAll = await qa.must(est, "POST", `/model-versions/${s07.version.id}/scope-preview`, { scope: { exclude: [{ any: in07.scope.exclude ?? [] }] } });
expectExcluded = (prevAll.exclude ?? []).reduce((a, x) => a + (x.count ?? 0), 0);
console.log(`INFO saved scope ${JSON.stringify(in07.scope)} previews ${expectExcluded}`);
t.ok((r.pendingChanges ?? []).includes("inputs.models"), "1: the change is pending until Generate", r.pendingChanges);

// 3. The models' own settings stayed
const m07 = await qa.must(est, "GET", `/models/${s07.model.id}`), m08 = await qa.must(est, "GET", `/models/${s08.model.id}`);
t.ok(m08.discipline === "structure", "3: model S08 is still 'structure' itself", m08.discipline);
t.ok(!JSON.stringify(m07.scope ?? {}).includes("IfcFurnishingElement"), "3: model S07's own scope is unchanged (whole model)", m07.scope);

// ------------------------------------------------------------------------------------------------ 2. Generate
await page.goto(url(), { waitUntil: "domcontentloaded" });
await page.getByTestId("generate").click();
let run2;
for (const until = Date.now() + fed.RUN_TIMEOUT; ;) {
  run2 = (await fed.getBoq(est, boq.id)).currentRevision.currentRun;
  if (run2 && run2.id !== run1.id && !["queued", "running"].includes(run2.status)) break;
  if (Date.now() > until) throw new Error("run 2 did not finish");
  await qa.sleep(2000);
}
const report2 = (await qa.must(est, "GET", `/runs/${run2.id}`)).models ?? [];
const rep07 = report2.find((m) => m.fileName?.startsWith("S07")), rep08 = report2.find((m) => m.fileName?.startsWith("S08"));
const rep07a = report1.find((m) => m.fileName?.startsWith("S07"));
console.log(`INFO model report run 1: ${JSON.stringify(report1)}`);
console.log(`INFO model report run 2: ${JSON.stringify(report2)}`);
t.ok(rep08?.discipline === "mep", "2: the run's model report gives S08 the BoQ's discipline (MEP)", rep08?.discipline);
t.ok(rep07a?.excludedByScope === 0 && rep07?.excludedByScope > 0, "2: the model report counts what S07's scope left out", { before: rep07a?.excludedByScope, after: rep07?.excludedByScope, preview: expectExcluded });
if (expectExcluded !== null) t.ok(rep07?.excludedByScope === expectExcluded, "2: the count equals the scope preview's", { report: rep07?.excludedByScope, preview: expectExcluded });
const lines2 = await fed.allPages(est, `/runs/${run2.id}/lines?include=trace&limit=5000`);
const furnitureGuids = new Set();
for (const l of lines1) for (const e of l.trace?.elements ?? []) if (/Furniture|Furnishing/i.test(e.ifcClass ?? "") || /furniture|furnishing/i.test(l.key)) furnitureGuids.add(e.guid);
const furnitureLeft = lines2.filter((l) => /furniture|furnishing/i.test(l.key) && l.quantity);
console.log(`INFO furniture lines before: ${lines1.filter((l) => /furniture|furnishing/i.test(l.key)).map((l) => `${l.key}=${l.quantity}`).join("; ")}; after: ${furnitureLeft.map((l) => `${l.key}=${l.quantity}`).join("; ")}`);
t.ok(furnitureLeft.length === 0, "2: no furniture line is left from S07", furnitureLeft.map((l) => l.key));
const d = fed.diffLines(fed.lineMap(lines1), fed.lineMap(lines2));
console.log(`INFO run 1 → run 2: +${d.added.length} -${d.removed.length} ~${d.changed.length}`);
for (const c of d.changed) console.log(`INFO   ~ ${c.key}: ${c.base.quantity} → ${c.now.quantity}`);
for (const k of d.removed) console.log(`INFO   - ${k}`);
for (const k of d.added) console.log(`INFO   + ${k}`);
const w2 = await fed.warnings(est, run2.id);
console.log(`INFO warnings run 2: ${JSON.stringify(w2.reduce((a, w) => ({ ...a, [w.code]: (a[w.code] ?? 0) + 1 }), {}))}`);
// The run's own trace: S08 elements counted as MEP's? An element MEP doesn't own is left to architecture where it has one.
const m07b = await qa.must(est, "GET", `/models/${s07.model.id}`), m08b = await qa.must(est, "GET", `/models/${s08.model.id}`);
t.ok(m08b.discipline === "structure" && !JSON.stringify(m07b.scope ?? {}).includes("IfcFurnishingElement"), "3: after the run, the models' own discipline and scope are still theirs");
// Another BoQ of the project takes the models' own settings
const other = await qa.createBoq(est, P.project.id, "Fed F01 other");
const om = other.currentRevision.inputs.models;
t.ok(om.find((m) => m.modelId === s08.model.id)?.discipline === "structure" && !om.some((m) => JSON.stringify(m.scope ?? {}).includes("IfcFurnishingElement")),
  "3: a new BoQ in the project takes the models' own discipline and scope, not this BoQ's", om.map((m) => [m.discipline, m.scope]));
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, page errors, failed requests or 5xx", problems.slice(0, 5));
await qa.evidence("QA-S-137-scope", { report1, report2, preview: prev, dialogPreview: pvState, diff: { added: d.added, removed: d.removed, changed: d.changed.map((c) => [c.key, c.base.quantity, c.now.quantity]) } });
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
