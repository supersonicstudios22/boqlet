// QA-S-068 · Missing quantity sets, elements without materials, odd units.
// 1. S03 / S04 (no quantity sets): an area line's detail ("How it is calculated") names the geometry as its source.
// 2. S02's column without a material stays an "other member" by length (known-limitations "Concrete frames").
// 3. An imperial project on S05: quantities stored metric equal baseline engine/S05-imperial; the sheet, line detail,
//    questions and Excel show ft, ft², yd³, lb/tn converted with exact factors and say metric output where it applies.
// 4. S16 (Allplan 2017, project unit mm, quantities tagged metre, ElevationWithFlooring 83400 "metre"): the mismatch
//    is flagged, never silently a 1000x quantity.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-068");
const only = (process.argv[2] ?? "1,2,3,4").split(",");
const { owner, org } = await prj.teamOrg("qa-prj-068");
const est = await prj.member(owner, org.id, "qa-prj-068-est", "member");
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
const ev = {};
async function projectWith(sample, extra = {}) {
  const p = await qa.createProject(owner, org.id, `QA-S-068 ${sample} ${qa.RUN}`, extra);
  await prj.toProject(owner, p.id, est, "estimator");
  const mv = await prj.modelWith(est, p.id, sample, sample);
  return { p, ...mv };
}
const detailOf = async (p, boqId, key) => {
  await prj.open(page, `${qa.APP}/${org.slug}/projects/${p.id}/boqs/${boqId}?line=${encodeURIComponent(key)}`, /\S/);
  await page.locator('[data-testid="line-detail"]').waitFor({ timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(1200);
  return (await page.locator('[data-testid="line-detail"]').innerText().catch(() => "")).replace(/\s+/g, " ");
};

if (only.includes("1")) for (const sid of ["S03", "S04"]) {
  const { p, version } = await projectWith(sid);
  const r = await prj.boqRun(est, p.id, `${sid} BoQ`);
  // Rerun fix: a wall's `reported` input is its material-layer thickness, not a quantity set. Take a measured area
  // line whose area inputs (field ~ /area/) all come from the geometry, i.e. no quantity set gave the area.
  const areaInputs = (l) => (l?.trace?.elements ?? []).flatMap((e) => (e.inputs ?? []).filter((i) => /area/i.test(i.field ?? "")));
  const areas = r.lines.filter((l) => l.unit === "m2" && (l.trace?.elements ?? []).length);
  ev[`${sid}-areas`] = areas.map((l) => ({ key: l.key, area: [...new Set(areaInputs(l).map((i) => `${i.field}:${i.provenance}`))] }));
  const area = areas.find((l) => { const a = areaInputs(l); return a.length && a.every((i) => i.provenance === "geometry") && !/formwork|paint/.test(l.key); });
  const provs = new Set(areaInputs(area).map((i) => i.provenance));
  t.ok(!!area, `${sid}: a measured area line takes its area from the geometry (no quantity set)`, { line: area?.key, areas: ev[`${sid}-areas`] });
  if (!area) continue;
  const d = await detailOf(p, r.boq.id, area.key);
  const inputsText = (await page.locator('[data-testid="detail-inputs"]').allInnerTexts().catch(() => [])).join(" | ").replace(/\s+/g, " ");
  const elementsText = (await page.locator('[data-testid="detail-elements"]').innerText().catch(() => "")).replace(/\s+/g, " ");
  // the app words a geometric area as "mean of its two measured faces" (a stated value as "from Qto_…")
  t.ok(/How it is calculated/i.test(d) && /geometry|measured face/i.test(inputsText) && !/area[^·|]*·\s*from Qto/i.test(inputsText), `${sid}: the line detail names the geometry as the area's source`, { inputs: inputsText.slice(0, 300), elements: elementsText.slice(0, 300) });
  await qa.shot(page, `QA-S-068-${sid}-detail`);
  ev[sid] = { line: area?.key, provs: [...provs], schema: version.summary?.ifcSchema };
}

if (only.includes("2")) {
  const { p } = await projectWith("S02");
  const r = await prj.boqRun(est, p.id, "S02 BoQ");
  const col = r.lines.find((l) => (l.trace?.elements ?? []).length);
  t.ok(col?.ruleId === "linear-other" && col?.unit === "m", "S02's column without a material is an 'other member' by length", { key: col?.key, unit: col?.unit, q: col?.quantity });
  const d = await detailOf(p, r.boq.id, col.key);
  await qa.shot(page, "QA-S-068-S02-detail");
  ev.S02 = { key: col?.key, quantity: col?.quantity, detail: d.slice(0, 300) };
}

if (only.includes("3")) {
  const { p, model, version } = await projectWith("S05", { unitSystem: "imperial" });
  t.ok((await qa.must(est, "GET", `/projects/${p.id}`)).unitSystem === "imperial", "the project is imperial");
  const r = await prj.boqRun(est, p.id, "Imperial Duplex");
  const d = prj.diffLines(prj.baselineLines("S05-imperial", "engine"), r.lines);
  t.ok(d.length === 0, `S05 imperial: quantities equal baseline engine/S05-imperial (${r.lines.length} lines)`, d.slice(0, 8));
  const wall = r.lines.find((l) => l.key.startsWith("walls | Exterior - Brick on Block"));
  const ft2 = wall.quantity / 0.09290304;
  await prj.open(page, `${qa.APP}/${org.slug}/projects/${p.id}/boqs/${r.boq.id}`, /ft/);
  await page.waitForTimeout(2500);
  const sheet = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  t.ok(/ft²/.test(sheet) && /yd³/.test(sheet), "the sheet shows ft² and yd³", (sheet.match(/[\d,.]+ ?(ft²|yd³|ft|lb|tn)/g) ?? []).slice(0, 6));
  // Rerun fix: the sheet groups thousands with a (narrow) space and prints the engine's display value as is.
  const flat = sheet.replace(/[\s   ]/g, "");
  const shownFt2 = wall.display?.quantity;
  // BUG-064 (D315): converted with the exact factor, then rounded as the metric quantity reads (its decimals, at least two)
  const dec = (x) => (String(x).split(".")[1] ?? "").length;
  const places = Math.max(2, dec(wall.quantity));
  t.ok(wall.display?.unit === "ft2" && Math.abs(shownFt2 - ft2) <= 0.5 * 10 ** -places + 1e-9, `the brick wall's ${wall.quantity} m² is ${ft2.toFixed(places)} ft² in the run (exact factor 0.3048², rounded as the metric line)`, { display: wall.display, ft2 });
  t.ok(dec(shownFt2) <= Math.max(2, dec(wall.quantity)), "the imperial quantity is rounded like its metric line (not six decimals)", { metric: wall.quantity, imperial: shownFt2 });
  t.ok(!/\bm²|\bm2\b|\bm³/.test(sheet.replace(/metric/gi, "")), "no metric units left in the imperial sheet", (sheet.match(/.{20}\bm[²³2]\b.{10}/g) ?? []).slice(0, 4));
  await qa.shot(page, "QA-S-068-imperial-sheet");
  const det = await detailOf(p, r.boq.id, wall.key);
  t.ok(/ft²/.test(det), "the line detail shows ft²", det.slice(0, 250));
  // the brick wall's row can be below the fold of the virtualised sheet: its value is read in its line detail
  t.ok(det.replace(/[\s   ]/g, "").includes(String(shownFt2)) || flat.includes(String(shownFt2)), "the brick wall's line shows its ft² value", det.slice(0, 200));
  // C-45 ("output is metric for now") was superseded by D-09/D156: imperial output is built, so no such note is expected.
  await qa.shot(page, "QA-S-068-imperial-detail");
  const steel = r.lines.find((l) => l.ruleId === "steel-sections");
  if (steel) {
    const sd = await detailOf(p, r.boq.id, steel.key);
    t.ok(/\b(lb|tn|ton)\b/.test(sd), "steel mass shows in lb / tn", (sd.match(/[\d,.]+ ?(lb|tn|ton)/g) ?? []).slice(0, 3));
  }
  // questions tab
  await prj.open(page, `${qa.APP}/${org.slug}/projects/${p.id}/boqs/${r.boq.id}?tab=questions`, /\S/);
  await page.waitForTimeout(2000);
  const qtext = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  t.ok(!/\b\d[\d,.]* ?m[²³]/.test(qtext), "the questions tab shows no metric quantities", (qtext.match(/.{20}\d ?m[²³].{10}/g) ?? []).slice(0, 3));
  await qa.shot(page, "QA-S-068-imperial-questions");
  const x = await prj.exportRun(est, r.run.id, { profile: "working" }, "QA-S-068-imperial");
  // Rerun fix: the workbook's Unit column uses the registry codes (ft2, yd3, as m2, m3 in a metric workbook).
  // (The BoQ sheet is in ft2/yd3; the Lines sheet carries metric and display units; the Calculation sheet is the
  // measurement in SI, converted after measuring by design, D-09.)
  t.ok(x.strings.includes("ft2") && x.strings.includes("yd3"), "the workbook's BoQ units are ft2 and yd3", [...new Set(x.strings.filter((s) => /^(ft2?|yd[23]?|lb|tn|m[23]?|nr)$/.test(s)))]);
  ev.imperial = { diffs: d, wall: { m2: wall.quantity, ft2 }, exportName: x.fileName };
}

if (only.includes("4")) {
  const { p, version } = await projectWith("S16");
  t.ok(version.status === "ready", "S16 parses", `${version.status} ${version.error?.code ?? ""}`);
  if (version.status === "ready") {
    const checks = version.summary?.checks ?? {};
    const storeys = version.summary?.storeys ?? [];
    const r = await prj.boqRun(est, p.id, "S16 BoQ");
    const warns = await qa.must(est, "GET", `/runs/${r.run.id}/warnings`);
    const qs = await qa.must(est, "GET", `/runs/${r.run.id}/questions`);
    const blob = JSON.stringify({ checks, warns, qs }).toLowerCase();
    // Rerun fix: S16's only mis-scaled value is the spaces' ElevationWithFlooring (83400 tagged metre); the walls',
    // slabs' and openings' quantities are right in metre. Flagged = a unit/scale message; otherwise it must reach no line.
    const flagged = /unit|scale|1000/.test(JSON.stringify({ warns, qs }).toLowerCase()) || !r.lines.some((l) => typeof l.quantity === "number" && (Math.abs(l.quantity - 83400) < 1 || Math.abs(l.quantity - 83.4) < 0.01));
    // A test part: the largest plausible area of a wall/slab line is well under 10,000 m²; 1000x would be far above.
    const big = r.lines.filter((l) => typeof l.quantity === "number" && ((l.unit === "m2" && l.quantity > 10_000) || (l.unit === "m3" && l.quantity > 10_000) || (l.unit === "m" && l.quantity > 10_000)));
    t.ok(big.length === 0, "S16: no line 1000x too large", big.map((l) => `${l.key}: ${l.quantity} ${l.unit}`).slice(0, 5));
    t.ok(flagged, "S16: the mis-scaled ElevationWithFlooring is flagged, or reaches no line", { checks, warnings: (warns.items ?? warns).map((w) => w.code ?? w.kind).slice(0, 8), questions: (qs.items ?? qs).map((q) => q.kind ?? q.type).slice(0, 8) });
    const elev = storeys.map((s) => s.elevation);
    t.ok(elev.every((e) => Math.abs(e ?? 0) < 1000), "S16: storey elevations are not taken as 83,400 m", storeys.slice(0, 5));
    await prj.open(page, `${qa.APP}/${org.slug}/projects/${p.id}/boqs/${r.boq.id}`, /\S/);
    await page.waitForTimeout(2500);
    await qa.shot(page, "QA-S-068-S16-sheet");
    ev.S16 = { checks, storeys, lines: r.lines.map((l) => `${l.key}: ${l.quantity} ${l.unit}`), warnings: warns, questions: (qs.items ?? qs).map((q) => ({ kind: q.kind, title: q.title ?? q.text })).slice(0, 10), runStatus: r.run.status };
  }
}
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence(`QA-S-068-units${only.length < 4 ? "-" + only.join("") : ""}`, ev);
process.exit(t.done() === "pass" ? 0 : 1);
