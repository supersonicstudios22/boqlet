// QA-S-136 · Models that don't meet in space (estimator; UI Playwright).
// The plan's pair S03 (Simple-Scene, IFC2x3) + S09 (SampleHouse, IFC4): two different buildings, no shared GlobalId,
// but both modelled about the origin, so their extents overlap (S03 x -29.6…8.9, y -15.0…9.3; S09 x -9.2…7.6,
// y -2.8…5.9, from the engine's element boxes): no alignment question, no federation_coordinates warning, and the
// lines are the two models' lines summed. Then a pair that really does not meet, S09 + S12 (S12 lies at x 15.4…34.8,
// z 54.4…83.0): the federation_coordinates warning at the top of the sheet (BR-32), no alignment question (grids are
// not read), and the viewer shows both models as modelled.
import * as fed from "./QA-S-133-139-fed-lib.mjs";
const { qa } = fed;

const t = qa.checks("QA-S-136");
const { chromium } = fed.pw();
const f = await fed.fedOrg();
await fed.seed(f);
const { est } = f;
const P = await fed.fedProject(f, "Fed apart", [["S03", "architecture", "S03 scene"], ["S09", "architecture", "S09 house"]]);
const boq = await qa.createBoq(est, P.project.id, "Fed apart");
const run = await fed.generate(est, boq.currentRevision.id);
t.ok(["complete", "needs_input"].includes(run.status), "1: the run finishes", run.status);
const w = await fed.warnings(est, run.id);
t.ok(!w.some((x) => x.code === "federation_coordinates"), "1: S03 + S09 overlap in space: no federation_coordinates warning", w.map((x) => x.code));
const q =await fed.questions(est, run.id);
t.ok(!q.some((x) => x.kind === "alignment"), "1: no alignment question (no shared GlobalId, no map conversion on both)", q.filter((x) => x.kind === "alignment").map((x) => x.id));
t.ok(!q.some((x) => x.kind === "overlap" || x.kind === "duplicate_conflict"), "1: no overlap or duplicate question between buildings apart");
console.log(`INFO run ${run.status}; questions ${q.length} (${[...new Set(q.map((x) => x.kind))].join(", ")}); warnings ${JSON.stringify(w.map((x) => x.code))}`);

// Quantities: each model alone (its own project and BoQ) against the federation
const single = {};
for (const [s, name] of [["S03", "S03 scene"], ["S09", "S09 house"]]) {
  const Ps = await fed.fedProject(f, `Fed apart ${s} alone`, [[s, "architecture", name]]);
  const bs = await qa.createBoq(est, Ps.project.id, `${s} alone`);
  const rs = await fed.generate(est, bs.currentRevision.id);
  single[s] = fed.lineMap(await fed.runLines(est, rs.id));
  const base = fed.lineMap(fed.baseline("stack", `${s}-default`, "lines"));
  const db = fed.diffLines(base, single[s]);
  t.ok(db.added.length + db.removed.length + db.changed.length === 0, `${s} alone equals baseline stack/${s}-default`, { added: db.added.slice(0, 3), removed: db.removed.slice(0, 3), changed: db.changed.slice(0, 3) });
}
const sum = {};
for (const m of Object.values(single)) for (const [k, v] of Object.entries(m)) {
  if (!sum[k]) sum[k] = { ...v };
  else sum[k] = { ...sum[k], quantity: sum[k].quantity === null || v.quantity === null ? (sum[k].quantity ?? v.quantity) : sum[k].quantity + v.quantity, elements: (sum[k].elements ?? 0) + (v.elements ?? 0) };
}
const now = fed.lineMap(await fed.runLines(est, run.id));
const d = fed.diffLines(sum, now, 1e-4, 0.006);
for (const c of d.changed) console.log(`INFO   ~ ${c.key}: alone ${c.base.quantity} → federated ${c.now.quantity} (elements ${c.base.elements} → ${c.now.elements})`);
for (const k of d.added) console.log(`INFO   + ${k}: ${now[k].quantity}`);
for (const k of d.removed) console.log(`INFO   - ${k}: ${sum[k].quantity}`);
const qtyChanged = d.changed.filter((c) => c.base.quantity !== null && c.now.quantity !== null && Math.abs(c.base.quantity - c.now.quantity) > 0.006 + 1e-4 * Math.abs(c.base.quantity));
t.ok(d.added.length === 0 && d.removed.length === 0 && qtyChanged.length === 0, "the federated lines are the two models' lines summed per key (nothing between buildings apart changes a quantity)", { added: d.added, removed: d.removed, changed: qtyChanged.map((c) => [c.key, c.base.quantity, c.now.quantity]) });

// ------------------------------------------------------------------- S09 + S12: models that do not meet
const P2 = await fed.fedProject(f, "Fed apart 2", [["S09", "architecture", "S09 house"], ["S12", "architecture", "S12 walls"]]);
const boq2 = await qa.createBoq(est, P2.project.id, "Fed apart S09 S12");
const run2 = await fed.generate(est, boq2.currentRevision.id);
t.ok(["complete", "needs_input"].includes(run2.status), "S09 + S12: the run finishes", run2.status);
const w2 = await fed.warnings(est, run2.id);
const coord = w2.filter((x) => x.code === "federation_coordinates");
t.ok(coord.length === 1 && /do not overlap in space/.test(coord[0].message), "S09 + S12: one federation_coordinates warning (BR-32)", coord.map((x) => x.message));
const q2 = await fed.questions(est, run2.id);
t.ok(!q2.some((x) => x.kind === "alignment"), "S09 + S12: no alignment question (no evidence: grids are not read)", q2.filter((x) => x.kind === "alignment").map((x) => x.id));

// 2. UI (S09 + S12): the warning at the top of the sheet, the viewer
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);
const url = (qs = "") => `${qa.APP}/${f.org.slug}/projects/${P2.project.id}/boqs/${boq2.id}${qs}`;
await page.goto(url("?tab=sheet"), { waitUntil: "domcontentloaded" });
await page.getByTestId("sheet-line").first().waitFor({ timeout: 120_000 });
const bar = page.getByTestId("warnings-bar");
const barShown = await bar.count();
t.ok(barShown === 1, "2: the sheet shows the run's warnings at the top", barShown && (await bar.innerText()));
let warnTexts = [];
if (barShown) {
  await bar.click();
  await page.getByTestId("warnings-list").waitFor();
  warnTexts = await page.getByTestId("warning-message").allInnerTexts();
}
await qa.shot(page, "QA-S-136-sheet-warning");
t.ok(warnTexts.some((x) => /S09-samplehouse-ifc4\.ifc/.test(x) && /S12-ios-478-walls-missing-subtractions\.ifc/.test(x)), "2: the warning names both files", warnTexts);
const box = barShown ? await bar.boundingBox() : null;
const firstLine = await page.getByTestId("sheet-line").first().boundingBox();
t.ok(box && firstLine && box.y < firstLine.y, "2: the warning sits above the sheet's lines", { bar: box?.y, firstLine: firstLine?.y });
// Viewer: both models listed, loaded and shown as modelled (apart)
await page.goto(url("?tab=viewer"), { waitUntil: "domcontentloaded" });
await page.getByTestId("viewer-panel").waitFor({ timeout: 120_000 });
await page.waitForFunction(() => [...document.querySelectorAll("[data-testid=viewer-model]")].length === 2 && [...document.querySelectorAll("[data-testid=viewer-model]")].every((m) => m.getAttribute("data-loaded") === "true"), null, { timeout: 300_000 }).catch(() => null);
const loaded = await page.getByTestId("viewer-model").evaluateAll((ms) => ms.map((m) => [m.textContent?.trim(), m.getAttribute("data-loaded")]));
t.ok(loaded.length === 2 && loaded.every((m) => m[1] === "true"), "2: the viewer loads both models", loaded);
await page.getByTestId("viewer-mode").selectOption("model").catch(() => null);
await page.waitForTimeout(1500);
await page.getByTestId("viewer-fit").click().catch(() => null);
await page.waitForTimeout(1500);
await qa.shot(page, "QA-S-136-viewer-apart");
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, page errors, failed requests or 5xx", problems.slice(0, 5));
await qa.evidence("QA-S-136-apart", { s09s12: { status: run2.status, warnings: w2.map((x) => ({ code: x.code, message: x.message })) }, status: run.status, warnings: w.map((x) => ({ code: x.code, message: x.message })), questions: q.length, vsSingles: { added: d.added, removed: d.removed, changed: d.changed.map((c) => [c.key, c.base.quantity, c.now.quantity, c.base.elements, c.now.elements]) } });
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
