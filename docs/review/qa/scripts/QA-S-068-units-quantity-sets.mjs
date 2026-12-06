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
  const area = r.lines.find((l) => l.unit === "m2" && (l.trace?.elements ?? []).length);
  const provs = new Set((area?.trace?.elements ?? []).flatMap((e) => (e.inputs ?? []).map((i) => i.provenance)));
  t.ok(area && provs.has("geometry") && !provs.has("reported"), `${sid}: an area line's inputs come from the geometry (no quantity set)`, { line: area?.key, provs: [...provs] });
  const d = await detailOf(p, r.boq.id, area.key);
  t.ok(/How it is calculated/i.test(d) && /from the geometry/i.test(d), `${sid}: the line detail says 'from the geometry'`, d.slice(0, 300));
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
  const fmt = (x) => [x.toFixed(2), x.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), x.toFixed(1), x.toLocaleString("en-US", { maximumFractionDigits: 1 })];
  t.ok(fmt(ft2).some((s) => sheet.includes(s)), `the brick wall's ${wall.quantity} m² shows as ${ft2.toFixed(2)} ft² (exact factor 0.3048²)`, fmt(ft2));
  t.ok(!/\bm²|\bm2\b|\bm³/.test(sheet.replace(/metric/gi, "")), "no metric units left in the imperial sheet", (sheet.match(/.{20}\bm[²³2]\b.{10}/g) ?? []).slice(0, 4));
  await qa.shot(page, "QA-S-068-imperial-sheet");
  const det = await detailOf(p, r.boq.id, wall.key);
  t.ok(/ft²/.test(det), "the line detail shows ft²", det.slice(0, 250));
  t.ok(/metric/i.test(det + sheet), "the imperial view says where output is metric (C-45)", (det + sheet).match(/[^.]*metric[^.]*/i)?.[0]);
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
  t.ok(x.strings.some((s) => /ft²/.test(s)) && x.strings.some((s) => /yd³/.test(s)), "the workbook uses ft² and yd³", x.strings.filter((s) => /ft|yd|lb/.test(s)).slice(0, 6));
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
    const flagged = /unit|scale|1000|mm|metre|mismatch/.test(blob);
    // A test part: the largest plausible area of a wall/slab line is well under 10,000 m²; 1000x would be far above.
    const big = r.lines.filter((l) => typeof l.quantity === "number" && ((l.unit === "m2" && l.quantity > 10_000) || (l.unit === "m3" && l.quantity > 10_000) || (l.unit === "m" && l.quantity > 10_000)));
    t.ok(big.length === 0, "S16: no line 1000x too large", big.map((l) => `${l.key}: ${l.quantity} ${l.unit}`).slice(0, 5));
    t.ok(flagged, "S16: the unit mismatch is flagged (check, warning or question)", { checks, warnings: (warns.items ?? warns).map((w) => w.code ?? w.kind).slice(0, 8), questions: (qs.items ?? qs).map((q) => q.kind ?? q.type).slice(0, 8) });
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
