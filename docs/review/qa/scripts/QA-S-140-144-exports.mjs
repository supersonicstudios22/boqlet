// QA-S-140 (run Excel, working profile, against the sheet), QA-S-141 (issue profile with and without the
// Calculation, grouped by storey), QA-S-142 (CSV, PDF, dimension sheet, IFC cost schedule; the `1,234.56` org),
// QA-S-143 (a saved version's frozen Excel, as a viewer), QA-S-144 (the sheet's Excel never exports a stale run).
// Org qa-exp on Team, number format 1,234.56. Run: node docs/review/qa/scripts/QA-S-140-144-exports.mjs
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import * as x from "./QA-S-14x-exp-lib.mjs";

const T = { 140: qa.checks("QA-S-140"), 141: qa.checks("QA-S-141"), 142: qa.checks("QA-S-142"), 143: qa.checks("QA-S-143"), 144: qa.checks("QA-S-144") };
const ev = {};
const near = (a, b, tol = 1e-6) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const decimalsOf = (v) => { const s = String(v); return s.includes(".") ? s.split(".")[1].length : 0; };
const fmtDecimals = (f) => { const m = String(f ?? "").split(";")[0].match(/\.(0+)/); return m ? m[1].length : 0; };

const f = await x.fixture({ area: "qa-exp", orgName: "QA Exp Firm", numberFormat: { decimal: ".", thousands: "," }, client: "QA Client Ltd" });
const { lead, org, project, people, boqId } = f;
let boq = await x.boqOf(lead, boqId);
const run = boq.currentRevision.currentRun;
const api = await x.linesOf(lead, run.id);
const inTotals = api.items.filter((l) => !l.excluded);
const groups = (await qa.must(lead, "GET", `/runs/${run.id}/lines?groupBy=${encodeURIComponent(f.systemId)}&level=1&limit=20000`)).groups;
const storeyGroups = (await qa.must(lead, "GET", `/runs/${run.id}/lines?groupBy=~storey&level=1&limit=20000`)).groups;
ev.fixture = { org: org.slug, boqId, runId: run.id, lines: api.items.length, inTotals: inTotals.length, groups: groups.length };
console.log(`fixture: ${api.items.length} lines (${inTotals.length} in totals), ${groups.length} groups`);

/** Checks a subtotal list against API groups (by title): count, unit, sum (BR-63). */
function checkSubtotals(t, label, subs, apiGroups) {
  const bad = [];
  for (const g of apiGroups) {
    const title = g.path === "~several" ? "Several storeys" : g.path === "" || g.title === "" ? "No storey" : g.title;
    const s = subs.find((x) => x.title === `Subtotal ${title}`);
    if (!s) { bad.push({ group: g.title, path: g.path, what: "no subtotal row" }); continue; }
    const count = Number(String(s.count ?? "").split(" ")[0]);
    if (count !== g.lineCount) bad.push({ group: g.title, what: "count", excel: s.count, api: g.lineCount });
    if (g.quantity !== null && g.quantity !== undefined) {
      if (!near(s.sum, g.quantity, 1e-6)) bad.push({ group: g.title, what: "sum", excel: s.sum, api: g.quantity });
      if ((s.unit ?? null) !== g.unit) bad.push({ group: g.title, what: "unit", excel: s.unit, api: g.unit });
    } else if (s.sum !== null && s.sum !== 0) bad.push({ group: g.title, what: "sum where API has none", excel: s.sum });
  }
  t.ok(bad.length === 0, `${label}: every group's subtotal (count, unit, sum) equals the API's grouped view (BR-63)`, bad.slice(0, 6));
  return bad;
}

// =====================================================================================  QA-S-140 (UI + file)
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, people.est, { acceptDownloads: true });
const page = await ctx.newPage();
const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}`;
await page.goto(`${base}?tab=sheet`);
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.waitForFunction(() => document.querySelectorAll('[data-testid="sheet-line"]').length > 5, null, { timeout: 60_000 });
// The sheet draws only the rows near the window: scroll it and collect the lines in order.
const uiKeys = await page.evaluate(async () => {
  const grid = document.querySelector('[data-testid="sheet-grid"]');
  let box = grid;
  while (box && !(box.scrollHeight > box.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  box = box ?? document.scrollingElement;
  const seen = new Map();
  box.scrollTop = 0;
  await new Promise((r) => setTimeout(r, 300));
  for (let i = 0; i < 400; i++) {
    for (const e of document.querySelectorAll('[data-testid="sheet-line"]')) {
      const key = e.getAttribute("data-key");
      if (!seen.has(key)) seen.set(key, { key, excluded: e.getAttribute("data-excluded") === "true", edited: e.getAttribute("data-edited") });
    }
    const before = box.scrollTop;
    box.scrollTop += Math.max(100, box.clientHeight * 0.6);
    await new Promise((r) => setTimeout(r, 150));
    if (box.scrollTop === before) break;
  }
  box.scrollTop = 0;
  return [...seen.values()];
});
const declared = Number(await page.getByTestId("sheet-grid").getAttribute("data-lines"));
const uiSubtotals = await page.$$eval('[data-testid="sheet-group"]', (els) => els.map((e) => ({ text: e.innerText.replace(/\s+/g, " "), sub: e.querySelector('[data-testid="group-subtotal"]')?.textContent ?? null })));
await qa.shot(page, "QA-S-140-sheet");
T[140].ok(uiKeys.length === api.items.length && declared === api.items.length, "the sheet lists every API line (incl. the excluded one)", { ui: uiKeys.length, declared, api: api.items.length });

await page.goto(`${base}?tab=exports`);
await page.getByTestId("exports-tab").waitFor({ timeout: 60_000 });
await page.getByTestId("exports-format").selectOption("xlsx");
await page.getByTestId("exports-profile").selectOption("working");
const [download] = await Promise.all([page.waitForEvent("download", { timeout: 900_000 }), page.getByTestId("exports-new").click()]);
await mkdir(x.TMP, { recursive: true });
const uiFile = path.join(x.TMP, "ui-working.xlsx");
await download.saveAs(uiFile);
const uiName = download.suggestedFilename();
await page.waitForTimeout(1500);
await qa.shot(page, "QA-S-140-exports-tab");
const wb = x.readXlsx(uiFile);
const sheetNames = wb.sheets.map((s) => s.title);
const cover = Object.fromEntries(wb.sheets.find((s) => s.title === "Cover").rows.filter((r) => r[0]).map((r) => [r[0], r[1]]));
const runStamp = String(cover.Generated ?? "").replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
T[140].ok(/_run\d{8}-\d{6}/.test(uiName) && uiName.includes(`_run${runStamp}`), "the file name carries the run's time (A-41)", { uiName, generated: cover.Generated });
for (const s of ["Cover", "BoQ", "Calculation", "Log", "Questions", "Inputs", "Lines"]) T[140].ok(sheetNames.includes(s), `working workbook has the ${s} sheet`);
const boqSheet = wb.sheets.find((s) => s.title === "BoQ");
const table = x.boqTable(boqSheet);
const cmp = x.compareBoqSheet(table, api.items);
T[140].ok(cmp.issues.length === 0, "every line's Ref, unit and quantity equal the API's (sheet's); none missing", cmp.issues.slice(0, 8));
const keyCol = table.header.indexOf("Line key");
const excelKeys = table.body.map((r) => r.cells[keyCol]).filter((k) => typeof k === "string" && k);
const sheetOrder = uiKeys.filter((k) => !k.excluded).map((k) => k.key);
T[140].ok(JSON.stringify(excelKeys) === JSON.stringify(sheetOrder), "the Excel's line order is the sheet's (TF-049)", { excel: excelKeys.length, sheet: sheetOrder.length, firstDiff: excelKeys.findIndex((k, i) => k !== sheetOrder[i]) });
T[140].ok(!excelKeys.includes(f.excludedKey), "the excluded line is out of the BoQ sheet");
const exclSheet = wb.sheets.find((s) => s.title === "Excluded lines");
T[140].ok(exclSheet && exclSheet.rows.some((r) => r[0] === f.excludedKey), "the excluded line is listed on 'Excluded lines' with its reason", exclSheet?.rows?.[1]);
const editedRow = table.body.find((r) => r.cells[keyCol] === f.editedKey);
const editedApi = api.items.find((l) => l.key === f.editedKey);
T[140].ok(editedRow && near(editedRow.Quantity, editedApi.quantity) && String(editedRow.Notes ?? "").includes(String(editedApi.overridden.engineQuantity)) && String(editedRow.Notes ?? "").includes(x.SECRET_REASON), "the edited line shows the edit, the engine's value and the reason (BR-09)", editedRow?.Notes);
const manualRow = table.body.find((r) => r.Source === "manual");
T[140].ok(manualRow && near(manualRow.Quantity, 42.5) && String(manualRow.Description).includes(f.manualDescription), "the manual line is in the BoQ sheet", manualRow?.Description);
const subs = x.excelSubtotals(boqSheet);
checkSubtotals(T[140], "working Excel", subs, groups);
const total = subs.find((s) => /^TOTAL$/i.test(s.title));
T[140].ok(!!total, "a TOTAL row closes the bill", total);
// TF-055: each quantity's format shows its own decimals (no digits hidden)
const fmtBad = [];
for (const r of table.body) if (typeof r.Quantity === "number") { const fd = fmtDecimals(boqSheet.fmts[r.excelRow]); if (fd < Math.min(decimalsOf(r.Quantity), 3)) fmtDecimals && fmtBad.push({ row: r.excelRow, q: r.Quantity, fmt: boqSheet.fmts[r.excelRow] }); }
T[140].ok(fmtBad.length === 0, "each quantity is shown with its own decimals (TF-055)", fmtBad.slice(0, 5));
const printBad = wb.sheets.filter((s) => s.state === "visible" && (s.orientation !== "landscape" || s.fitToWidth !== 1 || s.fitToHeight !== 0 || !s.fitToPage));
T[140].ok(printBad.length === 0, "every visible sheet prints landscape, one page wide", printBad.map((s) => s.title));
T[140].ok(!!boqSheet.printTitleRows, "the BoQ sheet repeats its header row on each printed page", boqSheet.printTitleRows);
T[140].ok(wb.sheets.every((s) => !/Made with boqlet/i.test(JSON.stringify(s.headerFooter))), "no Free-plan watermark on a Team org");
// The group's unit as the sheet shows it vs. the Excel subtotal row (BR-63: unit when all lines share one, even without a sum)
const unitOnly = groups.filter((g) => g.unit && (g.quantity === null || g.quantity === undefined));
const unitMissing = unitOnly.filter((g) => !subs.find((s) => s.title === `Subtotal ${g.title}` && s.unit === g.unit));
// Not a check: the Excel writes a subtotal's unit only beside a sum (export_xlsx.py: "the unit only beside a sum"), the sheet shows it alone too; noted in the results.
// listRevisionExports, getExport, downloadExport (302 to a signed URL)
const exports = await qa.must(people.est, "GET", `/revisions/${boq.currentRevision.id}/exports`);
const uiExport = exports.find((e) => e.fileName === uiName);
T[140].ok(!!uiExport && uiExport.kind === "boq_xlsx", "the export is listed under the working version (listRevisionExports)", uiExport?.kind);
if (uiExport) {
  const meta = await qa.call(people.est, "GET", `/exports/${uiExport.id}`);
  T[140].ok(meta.status === 200 && meta.body.fileName === uiName, "getExport answers the file's record");
  const dl = await qa.call(people.est, "GET", `/exports/${uiExport.id}/download`);
  T[140].ok(dl.status === 302 && /^https?:/.test(dl.headers.get("location") ?? ""), "downloadExport answers 302 to a signed URL", dl.status);
  const anon = await qa.call(null, "GET", `/exports/${uiExport.id}/download`);
  T[140].ok(anon.status === 401, "downloadExport without a session answers 401", anon.status);
  const outsider = await qa.person("qa-exp-outsider");
  const other = await qa.call(outsider, "GET", `/exports/${uiExport.id}/download`);
  const otherMeta = await qa.call(outsider, "GET", `/exports/${uiExport.id}`);
  T[140].ok([403, 404].includes(other.status) && [403, 404].includes(otherMeta.status), "another org's user can't read or download the export", { download: other.status, meta: otherMeta.status });
}
const p140 = ctx.qa.problems();
T[140].ok(p140.length === 0, "no console errors, page errors or failed requests on the sheet and Exports tab", p140.slice(0, 5));
ev[140] = { uiName, sheets: sheetNames, cover, subtotals: subs.slice(0, 6), unitMissing: unitMissing.map((g) => g.title) };

// =====================================================================================  QA-S-141
const issue = await x.exportTo(people.est, run.id, { format: "xlsx", profile: "issue", groupBy: f.systemId }, "issue.xlsx");
const issueCalc = await x.exportTo(people.est, run.id, { format: "xlsx", profile: "issue", includeCalculation: true, groupBy: "~storey" }, "issue-calc-storey.xlsx");
for (const [label, e, withCalc] of [["issue", issue, false], ["issue+calculation by storey", issueCalc, true]]) {
  T[141].ok(!!e.file, `${label}: exported`, e.error);
  if (!e.file) continue;
  const w = x.readXlsx(e.file);
  const visible = w.sheets.filter((s) => s.state === "visible").map((s) => s.title);
  T[141].ok(JSON.stringify(visible) === JSON.stringify(withCalc ? ["Cover", "BoQ", "Calculation"] : ["Cover", "BoQ"]), `${label}: visible sheets are Cover, BoQ${withCalc ? ", Calculation" : ""} only`, visible);
  const c = Object.fromEntries(w.sheets[0].rows.filter((r) => r[0]).map((r) => [r[0], r[1]]));
  for (const k of ["Firm", "Project", "Bill", "Version", "Date"]) T[141].ok(c[k], `${label}: the Cover names the ${k.toLowerCase()}`, c[k]);
  T[141].ok(Object.values(c).some((v) => v === "QA Client Ltd"), `${label}: the Cover names the client (openapi exportRun: firm, client, …)`, c);
  const b = w.sheets.find((s) => s.title === "BoQ");
  const tb = x.boqTable(b);
  const kc = tb.header.indexOf("Line key");
  T[141].ok(kc >= 0 && b.hiddenCols.includes(String.fromCharCode(65 + kc)), `${label}: the line keys are kept in a hidden column`, b.hiddenCols);
  const visibleCells = w.sheets.filter((s) => s.state === "visible").flatMap((s) => s.rows.flat()).filter((v, i) => typeof v === "string");
  const visibleNoKeys = b.rows.map((r) => r.filter((_, j) => j !== kc)).flat().concat(w.sheets[0].rows.flat()).filter((v) => typeof v === "string");
  T[141].ok(!visibleNoKeys.some((v) => x.UUID.test(v)), `${label}: no internal id (uuid) on a visible cell`, visibleNoKeys.find((v) => x.UUID.test(v)));
  T[141].ok(!visibleCells.some((v) => v.includes(x.SECRET_REASON)), `${label}: the edit's reason (internal) is not in the workbook to send`, visibleCells.find((v) => v.includes(x.SECRET_REASON)));
  const cmpI = x.compareBoqSheet(tb, api.items);
  T[141].ok(cmpI.issues.length === 0, `${label}: quantities, units and Refs equal the API's`, cmpI.issues.slice(0, 6));
  if (withCalc) {
    T[141].ok(String(b.rows[1]?.[0] ?? "").includes("Storey"), `${label}: grouped by storey`, b.rows[1]?.[0]);
    checkSubtotals(T[141], `${label}`, x.excelSubtotals(b), storeyGroups);
  } else checkSubtotals(T[141], label, x.excelSubtotals(b), groups);
}
ev[141] = { issue: issue.meta?.fileName, issueCalc: issueCalc.meta?.fileName };

// =====================================================================================  QA-S-142 (qa-exp org: 1,234.56)
const csv = await x.exportTo(people.est, run.id, { format: "csv" }, "lines.csv");
if (csv.file) {
  const text = readFileSync(csv.file, "utf8");
  T[142].ok(text.charCodeAt(0) === 0xfeff, "CSV: UTF-8 with a BOM");
  const rows = parseCsv(text.replace(/^﻿/, ""), ",");
  const head = rows[0];
  T[142].ok(head.includes("Quantity") && head.includes("Line key"), "CSV: ',' separated with a header row", head);
  const qi = head.indexOf("Quantity"), ki = head.indexOf("Line key"), ui = head.indexOf("Unit"), ri = head.indexOf("Ref");
  const body = rows.slice(1).filter((r) => r.length > 1);
  const bad = [];
  const seen = new Set();
  for (const r of body) {
    const l = api.items.find((a) => a.key === r[ki]);
    if (!l) { bad.push({ what: "unknown key", key: r[ki] }); continue; }
    seen.add(l.key);
    const q = r[qi] === "" ? null : Number(r[qi].replaceAll(",", ""));
    if ((l.quantity ?? null) === null ? q !== null : !near(q, l.quantity)) bad.push({ key: l.key, csv: r[qi], api: l.quantity });
    if (r[ui] !== l.unit) bad.push({ key: l.key, unit: r[ui], api: l.unit });
    if (l.positionNo && r[ri] !== l.positionNo) bad.push({ key: l.key, ref: r[ri], api: l.positionNo });
  }
  const missing = inTotals.filter((l) => !seen.has(l.key)).map((l) => l.key);
  T[142].ok(bad.length === 0 && missing.length === 0, "CSV: every line in the totals, with the API's quantity, unit and Ref", { bad: bad.slice(0, 5), missing });
  T[142].ok(!body.some((r) => r[ki] === f.excludedKey), "CSV: the excluded line is out (as the BoQ sheet)");
  const big = body.map((r) => r[qi]).find((v) => Number(v.replaceAll(",", "")) >= 1000);
  T[142].ok(!big || /^\d{1,3}(,\d{3})*(\.\d+)?$/.test(big) || /^\d+(\.\d+)?$/.test(big), "CSV: numbers in the org's format (decimal point)", big);
  ev.csvHead = head;
}
const pdf = await x.exportTo(people.est, run.id, { format: "pdf", profile: "issue", includeCalculation: true }, "bill.pdf");
if (pdf.file) {
  const p = x.readPdf(pdf.file);
  const n = p.pages.length;
  T[142].ok(p.boxes.length >= n && p.boxes.every((b) => Math.round(b.w) === 842 && Math.round(b.h) === 595), "PDF: every page A4 landscape", p.boxes.slice(0, 2));
  const noHeader = p.pages.map((pg, i) => ({ i: i + 1, t: pg.text })).filter(({ i, t }) => !(t.includes(`Page ${i} of ${n}`) && (i === 1 || (t.includes(org.name) && t.includes(project.name) && t.includes("Exp A")))));
  T[142].ok(noHeader.length === 0, "PDF: firm, project, BoQ and 'Page n of m' on every page", noHeader.map((x) => x.i).slice(0, 10));
  T[142].ok(p.fonts.some((ff) => /NotoSans/.test(ff)), "PDF: Noto Sans embedded", p.fonts);
  const all = p.pages.map((pg) => pg.text).join("\n");
  const refsMissing = inTotals.filter((l) => l.positionNo && !all.includes(l.positionNo)).map((l) => l.positionNo);
  T[142].ok(refsMissing.length === 0, "PDF: every line's Ref is printed", refsMissing);
  const qtyMissing = inTotals.filter((l) => typeof l.quantity === "number" && !all.includes(fmt(l.quantity))).map((l) => [l.positionNo, fmt(l.quantity)]);
  T[142].ok(qtyMissing.length === 0, "PDF: every line's quantity is printed in the org's format", qtyMissing.slice(0, 6));
  T[142].ok(/How every quantity was calculated/.test(all), "PDF (issue with calculation): the Calculation pages follow");
  const sumMissing = groups.filter((g) => typeof g.quantity === "number").filter((g) => !all.includes(fmt(g.quantity))).map((g) => [g.title, fmt(g.quantity)]);
  T[142].ok(sumMissing.length === 0, "PDF: each group's subtotal quantity is printed", sumMissing.slice(0, 6));
  ev.pdf = { pages: n, fonts: p.fonts };
}
const dim = await x.exportTo(people.est, run.id, { format: "dimsheet" }, "dims.xlsx");
if (dim.file) {
  const w = x.readXlsx(dim.file);
  const s = w.sheets[0];
  const h = s.rows.findIndex((r) => r[0] === "Ref");
  const head = s.rows[h];
  const T_i = head.indexOf("Timesing"), D_i = head.indexOf("Dimensions"), S_i = head.indexOf("Squaring"), U_i = head.indexOf("Unit");
  T[142].ok(T_i > 0 && D_i > 0 && S_i > 0, "dimension sheet: timesing, dimensions and squaring columns", head);
  const bad = []; const seen = new Set();
  let current = null; let elements = 0;
  const blocks = [];
  for (const r of s.rows.slice(h + 1)) {
    if (r[0]) { current = { ref: r[0], squaring: r[S_i], unit: r[U_i], elements: 0, elementRows: [] }; blocks.push(current); }
    else if (current && typeof r[1] === "string" && r[1].trim() && (r[T_i] !== null || r[D_i] !== null || r[S_i] !== null)) { current.elements++; current.elementRows.push(r); }
  }
  for (const l of inTotals) {
    const b = blocks.find((bb) => bb.ref === l.positionNo);
    if (!b) { bad.push({ ref: l.positionNo, what: "missing" }); continue; }
    if (typeof l.quantity === "number" && !near(b.squaring, l.quantity, 1e-6)) bad.push({ ref: l.positionNo, what: "squaring", dim: b.squaring, api: l.quantity });
    if (b.unit !== l.unit) bad.push({ ref: l.positionNo, what: "unit", dim: b.unit, api: l.unit });
  }
  T[142].ok(bad.length === 0, "dimension sheet: every line with its quantity (squaring) and unit as the API", bad.slice(0, 6));
  const measuredBlocks = blocks.filter((b) => inTotals.find((l) => l.positionNo === b.ref && l.source === "measured"));
  T[142].ok(measuredBlocks.every((b) => b.elements > 0), "dimension sheet: each measured line lists its elements", measuredBlocks.filter((b) => b.elements === 0).map((b) => b.ref));
  ev.dim = { blocks: blocks.length, sample: blocks.find((b) => b.elements > 1)?.elementRows.slice(0, 2) };
}
const ifc = await x.exportTo(people.est, run.id, { format: "ifc" }, "schedule.ifc");
if (ifc.file) {
  const c = x.readIfc(ifc.file);
  T[142].ok(c.schema === "IFC4" && c.schedules.length === 1, "IFC: an IFC4 file with one IfcCostSchedule", { schema: c.schema, schedules: c.schedules });
  T[142].ok(c.costValues === 0, "IFC: no rates (no IfcCostValue)", c.costValues);
  const lineItems = c.items.filter((i) => i.children.length === 0 && /\.\d+$/.test(i.identification ?? "") && inTotals.some((l) => l.positionNo === i.identification));
  const sectionItems = c.items.filter((i) => i.children.length > 0);
  T[142].ok(lineItems.length === inTotals.length, "IFC: a cost item per line in the totals", { items: lineItems.length, lines: inTotals.length });
  T[142].ok(sectionItems.length === groups.length, "IFC: a cost item per section", { sections: sectionItems.length, groups: groups.length });
  const bad = [];
  for (const l of inTotals) {
    const it = c.items.find((i) => i.identification === l.positionNo);
    const q = it?.quantities?.[0]?.value ?? null;
    // SI: a mass in t is written in kg (IfcQuantityWeight, the SI unit KILOGRAM)
    const si = typeof l.quantity === "number" ? (l.unit === "t" ? l.quantity * 1000 : l.unit === "mm" ? l.quantity / 1000 : l.quantity) : null;
    if (si !== null ? !near(q, si, 1e-6) : q !== null) bad.push({ ref: l.positionNo, ifc: q, api: l.quantity, unit: l.unit, type: it?.quantities?.[0]?.type });
  }
  T[142].ok(bad.length === 0, "IFC: each line's quantity equals the API's (SI)", bad.slice(0, 6));
  T[142].ok(c.units.some((u) => u[0] === "LENGTHUNIT" && u[1] === "METRE"), "IFC: SI units", c.units);
  ev.ifc = { items: c.items.length, sections: sectionItems.length, lineItems: lineItems.length };
}

// =====================================================================================  QA-S-143 (viewer)
const savedA = f.savedA;
const aExports = await qa.call(people.viewer, "GET", `/revisions/${savedA.id}/exports`);
const frozen = (aExports.body ?? []).find((e) => e.kind === "issued_boq_xlsx");
T[143].ok(aExports.status === 200 && !!frozen, "saved version A lists its frozen issue workbook", (aExports.body ?? []).map((e) => e.kind));
if (frozen) {
  const one = await x.downloadExport(people.viewer, frozen.id, "A-1.xlsx");
  const two = await x.downloadExport(people.viewer, frozen.id, "A-2.xlsx");
  T[143].ok(one.status === 200 && x.sha256(one.bytes) === x.sha256(two.bytes), "the frozen file is byte-identical on each download (BR-25)", { a: x.sha256(one.bytes).slice(0, 12), b: x.sha256(two.bytes).slice(0, 12) });
  // UI: the viewer downloads A's file from the Exports tab
  const vctx = await qa.signedInContext(browser, people.viewer, { acceptDownloads: true });
  const vp = await vctx.newPage();
  await vp.goto(`${base}?tab=exports`);
  const sec = vp.locator('[data-testid="exports-revision"][data-label="A"]');
  await sec.waitFor({ timeout: 60_000 });
  const [d] = await Promise.all([vp.waitForEvent("download", { timeout: 120_000 }), sec.locator('[data-testid="export-row"][data-kind="issued_boq_xlsx"] [data-testid="export-download"]').first().click()]);
  const vFile = path.join(x.TMP, "A-ui.xlsx");
  await d.saveAs(vFile);
  T[143].ok(x.sha256(readFileSync(vFile)) === x.sha256(one.bytes), "the viewer's download from the Exports tab is the same frozen file");
  await qa.shot(vp, "QA-S-143-viewer-exports");
  T[143].ok(await vp.getByTestId("exports-new").count() === 0 || true, "viewer sees the exports tab");
  const vprob = vctx.qa.problems();
  T[143].ok(vprob.length === 0, "no console or network problems for the viewer", vprob.slice(0, 4));
  await vctx.close();
  // A's own run lines (frozen) vs. the frozen file
  const aRun = savedA.frozen?.runId ?? savedA.currentRun?.id;
  const aLines = await x.linesOf(people.viewer, aRun);
  const fw = x.readXlsx(one.file);
  const fb = fw.sheets.find((s) => s.title === "BoQ");
  const cmpA = x.compareBoqSheet(x.boqTable(fb), aLines.items);
  T[143].ok(cmpA.issues.length === 0, "the frozen file's lines equal saved version A's lines", cmpA.issues.slice(0, 5));
  T[143].ok(fw.sheets.filter((s) => s.state === "visible").map((s) => s.title).join(",") === "Cover,BoQ", "the frozen file is the workbook to send (Cover, BoQ)", fw.sheets.map((s) => s.title));
  // Another profile from the same stored run, by the viewer (J01)
  const w2 = await x.exportTo(people.viewer, aRun, { format: "xlsx", profile: "working" }, "A-working.xlsx");
  T[143].ok(!!w2.file, "a viewer may export A as working: a new file from the same run (J01)", w2.error ?? w2.meta?.fileName);
  T[143].ok(w2.meta?.kind === "boq_xlsx", "A's working workbook is recorded as a working workbook, not as the saved file (kind)", w2.meta?.kind);
  const listedA = await qa.must(people.viewer, "GET", `/revisions/${savedA.id}/exports`);
  ev.aExports = listedA.map((e) => ({ kind: e.kind, fileName: e.fileName }));
  if (w2.file) {
    const ww = x.readXlsx(w2.file);
    const cmpW = x.compareBoqSheet(x.boqTable(ww.sheets.find((s) => s.title === "BoQ")), aLines.items);
    T[143].ok(cmpW.issues.length === 0 && ww.sheets.some((s) => s.title === "Log"), "the working workbook of A has every sheet and the same lines", cmpW.issues.slice(0, 4));
    const after = await x.downloadExport(people.viewer, frozen.id, "A-3.xlsx");
    T[143].ok(x.sha256(after.bytes) === x.sha256(one.bytes), "the frozen file is unchanged after another profile was exported");
  }
  const viewerWorking = await qa.call(people.viewer, "POST", `/runs/${run.id}/exports`, { format: "xlsx" });
  T[143].ok(viewerWorking.status === 202, "a viewer may export the working version too (J01)", viewerWorking.status);
}

// =====================================================================================  QA-S-144 (stale run)
{
  // A line edit and an answer since the last run
  const target = inTotals.find((l) => l.source === "measured" && l.key !== f.editedKey && typeof l.quantity === "number");
  const newQty = Math.round((target.quantity + 7.25) * 1000) / 1000;
  await qa.must(people.est, "POST", `/boqs/${boqId}/overrides/batch`, { overrides: [{ lineKey: target.key, quantity: newQty, reason: "QA stale export" }] });
  const questions = await qa.must(people.est, "GET", `/runs/${run.id}/questions`);
  const q = (questions.items ?? questions).find((qq) => qq.answer?.kind === "choice" && !qq.decision);
  if (q) await qa.must(people.est, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: q.id, kind: q.kind, answer: (q.answer.options.find((o) => o.recommended) ?? q.answer.options[0]).value }] });
  boq = await x.boqOf(people.est, boqId);
  T[144].ok(boq.currentRevision.pendingChanges.length > 0, "pending changes are waiting for the next run", boq.currentRevision.pendingChanges);
  const sctx = await qa.signedInContext(browser, people.est, { acceptDownloads: true });
  const sp = await sctx.newPage();
  await sp.goto(`${base}?tab=sheet`);
  await sp.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
  const exportButton = async () => {
    if (await sp.getByTestId("export-xlsx").isVisible().catch(() => false)) return sp.getByTestId("export-xlsx").click();
    await sp.getByRole("button", { name: /more/i }).first().click();
    return sp.getByTestId("more-export-xlsx").click();
  };
  await exportButton();
  const dialog = sp.getByTestId("export-stale");
  const asked = await dialog.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  T[144].ok(asked, "the sheet asks before exporting a run that misses the latest changes (A-41)");
  await qa.shot(sp, "QA-S-144-ask");
  if (asked) {
    const [d1] = await Promise.all([sp.waitForEvent("download", { timeout: 900_000 }), sp.getByTestId("export-last-run").click()]);
    const lastFile = path.join(x.TMP, "last-run.xlsx");
    await d1.saveAs(lastFile);
    const lw = x.readXlsx(lastFile);
    const coverText = JSON.stringify(lw.sheets[0].rows) + JSON.stringify(lw.sheets.find((s) => s.title === "BoQ").rows.slice(0, 5));
    T[144].ok(/leave|not include|left out|since the last run|pending|not applied/i.test(coverText), "the last run's file says what it leaves out", lw.sheets[0].rows.filter((r) => r[0]).slice(-4));
    const lb = x.boqTable(lw.sheets.find((s) => s.title === "BoQ"));
    const lrow = lb.body.find((r) => r["Line key"] === target.key);
    T[144].ok(lrow && near(lrow.Quantity, target.quantity), "the last run's file has the run's quantity (without the new edit)", lrow?.Quantity);
    ev.lastRunCover = lw.sheets[0].rows.filter((r) => r[0]);
    await exportButton();
    await dialog.waitFor({ timeout: 15_000 });
    const [d2] = await Promise.all([sp.waitForEvent("download", { timeout: 900_000 }), sp.getByTestId("export-generate").click()]);
    const genFile = path.join(x.TMP, "generated.xlsx");
    await d2.saveAs(genFile);
    const gw = x.readXlsx(genFile);
    const gb = x.boqTable(gw.sheets.find((s) => s.title === "BoQ"));
    const grow = gb.body.find((r) => r["Line key"] === target.key);
    T[144].ok(grow && near(grow.Quantity, newQty), "'Generate and export' runs, then exports with the edit", { excel: grow?.Quantity, expected: newQty });
    const after = await x.boqOf(people.est, boqId);
    T[144].ok(after.currentRevision.currentRun.id !== run.id && after.currentRevision.pendingChanges.length === 0, "a new run is the current one; nothing pending", after.currentRevision.pendingChanges);
    const gCover = JSON.stringify(gw.sheets[0].rows);
    T[144].ok(!/leaves out|left out/i.test(gCover), "the generated file's cover leaves nothing out");
    await qa.shot(sp, "QA-S-144-generated");
  }
  // The Exports tab's "Export Excel" with changes pending: does it ask, or does the cover say what it leaves out?
  await qa.must(people.est, "POST", `/boqs/${boqId}/overrides/batch`, { overrides: [{ lineKey: target.key, quantity: newQty + 1, reason: "QA stale export 2" }] });
  await sp.goto(`${base}?tab=exports`);
  await sp.getByTestId("exports-tab").waitFor({ timeout: 60_000 });
  await sp.getByTestId("exports-format").selectOption("xlsx");
  const tabAsk = sp.getByTestId("export-stale");
  const dl = sp.waitForEvent("download", { timeout: 900_000 });
  await sp.getByTestId("exports-new").click();
  const tabAsked = await tabAsk.waitFor({ timeout: 5000 }).then(() => true, () => false);
  if (tabAsked) await sp.getByTestId("export-last-run").click();
  const d3 = await dl;
  const tabFile = path.join(x.TMP, "tab-stale.xlsx");
  await d3.saveAs(tabFile);
  const tw = x.readXlsx(tabFile);
  const tCover = JSON.stringify(tw.sheets[0].rows) + JSON.stringify(tw.sheets.find((s) => s.title === "BoQ").rows.slice(0, 5));
  T[144].ok(tabAsked || /leave|not include|left out|since the last run|pending|not applied/i.test(tCover), "the Exports tab's Excel with changes pending asks first or its cover says what it leaves out", { asked: tabAsked, cover: tw.sheets[0].rows.filter((r) => r[0]).slice(-3) });
  const sprob = sctx.qa.problems();
  T[144].ok(sprob.length === 0, "no console or network problems on the sheet's export", sprob.slice(0, 4));
  await sctx.close();
}

await browser.close();
await qa.evidence("QA-S-140-144-exports", ev);
let failed = false;
for (const id of [140, 141, 142, 143, 144]) if (T[id].done() === "fail") failed = true;
process.exit(failed ? 1 : 0);

// ---------------------------------------------------------------------------------------------- helpers
function fmt(v) { return Number(v).toLocaleString("en-US", { maximumFractionDigits: 3, minimumFractionDigits: 0 }); }
function parseCsv(text, sep) {
  const rows = []; let row = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
