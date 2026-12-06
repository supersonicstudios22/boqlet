// QA-S-134 · Architecture + MEP (S05 + S06): discipline ownership (estimator; UI Playwright + API).
// Generate a BoQ with S05 (architecture) and S06 (MEP); compare its lines with the engine baseline F02-default and with
// the two single-model baselines; filter questions and lines by model; read a line's elements per model in its detail
// and in 3D (coloured per model).
import * as fed from "./QA-S-133-139-fed-lib.mjs";
const { qa } = fed;

const t = qa.checks("QA-S-134");
const { chromium } = fed.pw();
const f = await fed.fedOrg();
await fed.seed(f);
const { est } = f;
const P = await fed.fedProject(f, "Fed F02", [["S05", "architecture", "S05 ARC"], ["S06", "mep", "S06 MEP"]]);
const arcId = P.models.S05.model.id, mepId = P.models.S06.model.id;
const names = { [arcId]: "S05 ARC", [mepId]: "S06 MEP" };
// The run names a model by its version: questions and the 3D by "discipline · file", the sheet by the file name.
const arcV = P.models.S05.version.id, mepV = P.models.S06.version.id;
const files = { [arcV]: "S05-duplex-architecture-ifc2x3.ifc", [mepV]: "S06-duplex-mep-ifc2x3.ifc" };
const qLabel = { [arcV]: `architecture · ${files[arcV]}`, [mepV]: `mep · ${files[mepV]}` };
const boq = await qa.createBoq(est, P.project.id, "Fed F02");
const rev = boq.currentRevision;
t.ok(rev.inputs.models.map((m) => `${names[m.modelId]}:${m.discipline}`).sort().join() === "S05 ARC:architecture,S06 MEP:mep", "the revision inputs carry each model's discipline",
  rev.inputs.models.map((m) => m.discipline));
const presets = (rev.presetInputs ?? []).map((p) => `${p.kind ?? ""}:${p.presetSlug ?? p.slug ?? p.preset?.slug ?? p.presetName ?? p.name ?? ""}`);
console.log(`INFO presets of the BoQ: ${JSON.stringify(presets)}`);

// ---------------------------------------------------------------------------------------------- 1. Generate
const t0 = Date.now();
const run = await fed.generate(est, rev.id);
const runSeconds = (Date.now() - t0) / 1000;
const bMeta = JSON.parse(JSON.stringify(fed.baseline("engine", "F02-default", "meta")));
t.ok(run.status === bMeta.status, `1: the run ends ${bMeta.status}, as the engine baseline`, run.status);
const lines = await fed.runLines(est, run.id);
const now = fed.lineMap(lines);
const base = fed.lineMap(fed.baseline("engine", "F02-default", "lines"));
const d = fed.diffLines(base, now);
for (const c of d.changed) console.log(`INFO   ~ ${c.key}: baseline ${c.base.quantity} → ${c.now.quantity} ${c.now.unit} (elements ${c.base.elements} → ${c.now.elements})`);
for (const k of d.added) console.log(`INFO   + ${k}: ${now[k].quantity}`);
for (const k of d.removed) console.log(`INFO   - ${k}: ${base[k].quantity}`);
t.ok(d.added.length + d.removed.length + d.changed.length === 0, `1: the ${Object.keys(base).length} lines equal engine baseline F02-default (quantity, unit, element count)`,
  { added: d.added.length, removed: d.removed.length, changed: d.changed.length });
const bq = fed.baseline("engine", "F02-default", "questions");
const q = await fed.questions(est, run.id);
const qi = new Set(q.map((x) => x.id)), bi = new Set(bq.map((x) => x.id));
t.ok([...bi].every((i) => qi.has(i)) && [...qi].every((i) => bi.has(i)), `1: the questions are the baseline's (${bq.length})`, { mine: [...qi].filter((i) => !bi.has(i)), missing: [...bi].filter((i) => !qi.has(i)) });

// Against the single-model runs: which lines does the federation add, drop or change?
const s05 = fed.lineMap(fed.baseline("engine", "S05-default", "lines"));
const s06 = fed.lineMap(fed.baseline("engine", "S06-default", "lines"));
const sum = {};
for (const m of [s05, s06]) for (const [k, v] of Object.entries(m)) {
  if (!sum[k]) sum[k] = { ...v };
  else sum[k] = { ...sum[k], quantity: sum[k].quantity === null || v.quantity === null ? (sum[k].quantity ?? v.quantity) : sum[k].quantity + v.quantity, elements: (sum[k].elements ?? 0) + (v.elements ?? 0), shared: true };
}
const ds = fed.diffLines(sum, now, 1e-4, 0.006);
const singleDiff = { added: ds.added, removed: ds.removed, changed: ds.changed.map((c) => ({ key: c.key, singles: c.base.quantity, federated: c.now.quantity, elements: [c.base.elements, c.now.elements] })) };
console.log(`INFO federation vs S05 + S06 alone: +${ds.added.length} -${ds.removed.length} ~${ds.changed.length}`);
for (const c of singleDiff.changed) console.log(`INFO   ~ ${c.key}: singles ${c.singles} → federated ${c.federated} (elements ${c.elements.join(" → ")})`);
for (const k of ds.added) console.log(`INFO   + ${k}`);
for (const k of ds.removed) console.log(`INFO   - ${k}`);

// Ownership by discipline: every element of a line comes from one model, and MEP classes come from S06.
const traced = await fed.allPages(est, `/runs/${run.id}/lines?include=trace&limit=5000`);
const perLine = traced.map((l) => ({ key: l.key, models: [...new Set((l.trace?.elements ?? []).map((e) => e.model))] }));
const both = perLine.filter((l) => l.models.length > 1);
const mepLines = perLine.filter((l) => l.models.includes(rev.inputs.models.find((m) => m.modelId === mepId).modelVersionId) || l.models.includes(mepId));
console.log(`INFO lines with elements of both models: ${both.map((l) => l.key).join(" | ") || "none"}; lines from S06: ${mepLines.length}`);
const traceModelIds = [...new Set(traced.flatMap((l) => (l.trace?.elements ?? []).map((e) => e.model)))];
console.log(`INFO trace element model ids: ${traceModelIds.join(", ")} (models ${arcId}, ${mepId}; versions ${P.models.S05.version.id}, ${P.models.S06.version.id})`);
t.ok(traceModelIds.length === 2, "1: the lines' elements name the two models", traceModelIds);
const w = await fed.warnings(est, run.id);
console.log(`INFO warnings: ${JSON.stringify(w.map((x) => x.code))}`);

// Lines by model (API filter)
const byModel = {};
for (const id of [arcId, mepId, P.models.S05.version.id, P.models.S06.version.id]) {
  const r = await qa.call(est, "GET", `/runs/${run.id}/lines?modelId=${id}&limit=5000`);
  byModel[id] = r.status === 200 ? (r.body.items ?? r.body).length : `status ${r.status}`;
}
console.log(`INFO lines?modelId=: ${JSON.stringify(byModel)}`);
const mepCount = Math.max(...[byModel[mepId], byModel[P.models.S06.version.id]].filter((x) => typeof x === "number"));
const arcCount = Math.max(...[byModel[arcId], byModel[P.models.S05.version.id]].filter((x) => typeof x === "number"));
t.ok(mepCount > 0 && arcCount > 0 && mepCount < lines.length && arcCount < lines.length, "2: the lines filter by model (API modelId) narrows to each model's lines", byModel);

// ---------------------------------------------------------------------------------------------- 2–3. UI
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);
const url = (qs = "") => `${qa.APP}/${f.org.slug}/projects/${P.project.id}/boqs/${boq.id}${qs}`;
// Questions by model
await page.goto(url("?tab=questions"), { waitUntil: "domcontentloaded" });
await page.getByTestId("questions-tab").waitFor();
const unanswered = q.filter((x) => !x.decision);
if (unanswered.length) {
  await page.getByTestId("question-row").first().waitFor();
  const modelOpts = await page.getByTestId("questions-model").locator("option").evaluateAll((os) => os.map((o) => ({ v: o.value, l: o.textContent?.trim() })).filter((o) => o.v));
  t.ok(modelOpts.length === 2 && modelOpts.every((o) => qLabel[o.v] === o.l), "2: the questions' model filter offers both models (discipline · file)", modelOpts);
  for (const m of [arcV, mepV]) {
    await page.getByTestId("questions-model").selectOption(m);
    await page.waitForTimeout(500);
    const ids = await page.locator("[data-testid=question-row]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-question-id")));
    const expect = unanswered.filter((x) => (x.modelIds ?? []).includes(m)).map((x) => x.id);
    t.ok(ids.length === expect.length && expect.every((i) => ids.includes(i)), `2: questions filtered to ${files[m]}: ${expect.length}`, { shown: ids.length, expect: expect.length });
  }
  await qa.shot(page, "QA-S-134-questions-by-model");
} else console.log("INFO the run asks no open question; the questions' model filter is not shown");

// Lines by model in the sheet
await page.goto(url("?tab=sheet"), { waitUntil: "domcontentloaded" });
await page.getByTestId("sheet-line").first().waitFor({ timeout: 120_000 });
const allShown = await page.getByTestId("sheet-line").count();
await page.getByTestId("sheet-filters").click();
await page.getByTestId("sheet-filters-panel").waitFor();
const modelSel = page.getByTestId("filter-model");
const hasModelFilter = await modelSel.count();
t.ok(hasModelFilter === 1, "2: the sheet's filters offer the model", hasModelFilter);
if (hasModelFilter) {
  const opts = await modelSel.locator("option").evaluateAll((os) => os.map((o) => ({ v: o.value, l: o.textContent?.trim() })).filter((o) => o.v));
  t.ok(opts.length === 2 && opts.every((o) => files[o.v] === o.l), "2: the sheet's model filter names the models", opts);
  const mepOpt = opts.find((o) => o.v === mepV);
  await modelSel.selectOption(mepOpt.v);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1500);
  const shownMep = await page.getByTestId("sheet-line").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-key")));
  const countText = await page.getByTestId("filtered-count").textContent().catch(() => "");
  await qa.shot(page, "QA-S-134-sheet-filter-mep");
  t.ok(shownMep.length > 0 && shownMep.length === mepCount, `2: the sheet filtered to S06 MEP shows its ${mepCount} lines`, { shown: shownMep.length, countText });
  await page.getByTestId("clear-filters").click().catch(() => null);
}
// A line with an MEP element: its detail names the model per element
const mepVersion = P.models.S06.version.id;
const mepLine = traced.find((l) => (l.trace?.elements ?? []).some((e) => e.model === mepId || e.model === mepVersion));
const arcLine = traced.find((l) => (l.trace?.elements ?? []).length > 0 && (l.trace.elements).every((e) => e.model === arcId || e.model === P.models.S05.version.id));
for (const [label, line, want] of [["MEP", mepLine, files[mepV]], ["architecture", arcLine, files[arcV]]]) {
  if (!line) { t.ok(false, `3: a line with ${label} elements exists`); continue; }
  await page.goto(url(`?tab=sheet&line=${encodeURIComponent(line.key)}`), { waitUntil: "domcontentloaded" });
  await page.getByTestId("line-detail").waitFor({ timeout: 120_000 });
  await page.getByTestId("detail-element").first().waitFor({ timeout: 60_000 }).catch(() => null);
  const cells = await page.getByTestId("detail-element").evaluateAll((rs) => rs.map((r) => r.textContent ?? ""));
  t.ok(cells.length > 0 && cells.every((c) => c.includes(want)), `3: the ${label} line's detail names ${want} on each element`, { line: line.key, rows: cells.length, sample: cells[0]?.slice(0, 120) });
  await qa.shot(page, `QA-S-134-detail-${label.toLowerCase()}`);
}
// 3D coloured per model
await page.goto(url("?tab=viewer"), { waitUntil: "domcontentloaded" });
await page.getByTestId("viewer-panel").waitFor({ timeout: 120_000 }).catch(() => null);
const noWebgl = await page.getByTestId("viewer-no-webgl").count();
const modelsListed = await page.getByTestId("viewer-model").count();
t.ok(modelsListed === 2, "3: the viewer lists both models", modelsListed);
await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=viewer-model]")].every((m) => m.getAttribute("data-loaded") === "true"), null, { timeout: 300_000 }).catch(() => null);
const modes = await page.getByTestId("viewer-mode").locator("option").evaluateAll((os) => os.map((o) => o.value));
t.ok(modes.includes("model"), "3: the viewer offers 'colour by model'", modes);
if (modes.includes("model")) {
  await page.getByTestId("viewer-mode").selectOption("model");
  await page.waitForTimeout(1500);
  const legend = await page.getByTestId("viewer-legend-entry").evaluateAll((es) => es.map((e) => ({ key: e.getAttribute("data-key"), count: Number(e.getAttribute("data-count")), colour: getComputedStyle(e.querySelector("span")).backgroundColor, text: e.textContent })));
  t.ok(legend.length === 2 && new Set(legend.map((l) => l.colour)).size === 2 && legend.every((l) => l.count > 0), "3: two legend entries, one colour per model, each with elements", legend);
  await qa.shot(page, "QA-S-134-viewer-by-model");
}
console.log(`INFO viewer without WebGL: ${noWebgl ? "yes (list fallback)" : "no"}`);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, page errors, failed requests or 5xx", problems.slice(0, 5));
await qa.evidence("QA-S-134-arch-mep", { runSeconds, status: run.status, lines: lines.length, vsEngineBaseline: d, vsSingleModels: singleDiff, byModel, warnings: w.map((x) => x.code), presets });
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
