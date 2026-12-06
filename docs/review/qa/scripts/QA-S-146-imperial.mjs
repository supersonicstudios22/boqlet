// QA-S-146: an imperial project's exports: Excel, CSV and PDF in ft, ft², yd³, lb (converted after measuring,
// review D-09, G-022); the IFC cost schedule in SI units. Org qa-exp-imp (Team).
// Run: node docs/review/qa/scripts/QA-S-146-imperial.mjs
import { readFileSync } from "node:fs";
import * as qa from "./lib/qa.mjs";
import * as x from "./QA-S-14x-exp-lib.mjs";

const t = qa.checks("QA-S-146");
const ev = {};
const near = (a, b, tol = 1e-6) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
const f = await x.fixture({ area: "qa-exp-imp", orgName: "QA Exp Imperial Firm", people: false, unitSystem: "imperial", saveA: false, numberFormat: { decimal: ".", thousands: "," } });
const { lead, project, boqId } = f;
const proj = await qa.must(lead, "GET", `/projects/${project.id}`);
t.ok(proj.unitSystem === "imperial", "the project is imperial", proj.unitSystem);
const boq = await x.boqOf(lead, boqId);
const run = boq.currentRevision.currentRun;
const lines = (await x.linesOf(lead, run.id)).items;
const inTotals = lines.filter((l) => !l.excluded);
const shown = (l) => ({ q: l.display?.quantity ?? l.quantity, u: l.display?.unit ?? l.unit });
const units = [...new Set(inTotals.map((l) => shown(l).u))];
ev.units = units; ev.sample = inTotals.slice(0, 6).map((l) => ({ unit: l.unit, q: l.quantity, display: l.display }));
t.ok(units.some((u) => /ft2|sf|ft²/.test(u)) && !units.includes("m2") && !units.includes("m3"), "the lines show imperial units (no m2/m3 left)", units);

// Excel
const xl = await x.exportTo(lead, run.id, { format: "xlsx", profile: "working" }, "imp.xlsx");
const w = x.readXlsx(xl.file);
const table = x.boqTable(w.sheets.find((s) => s.title === "BoQ"));
const cmp = x.compareBoqSheet(table, lines);
t.ok(cmp.issues.length === 0, "Excel: every line's quantity and unit as the sheet shows them (imperial)", cmp.issues.slice(0, 6));
const xlUnits = [...new Set(table.body.filter((r) => typeof r.Quantity === "number").map((r) => r.Unit))];
t.ok(!xlUnits.includes("m2") && !xlUnits.includes("m3"), "Excel: no metric area or volume unit", xlUnits);
// group subtotals in shown units
const groups = (await qa.must(lead, "GET", `/runs/${run.id}/lines?groupBy=${encodeURIComponent(f.systemId)}&level=1&limit=20000`)).groups;
const subs = x.excelSubtotals(w.sheets.find((s) => s.title === "BoQ"));
const badSub = groups.filter((g) => (g.displayQuantity ?? g.quantity) != null).filter((g) => { const s = subs.find((y) => y.title === `Subtotal ${g.title}`); return !s || !near(s.sum, g.displayQuantity ?? g.quantity, 1e-4) || (s.unit ?? null) !== (g.displayUnit ?? g.unit); }).map((g) => ({ g: g.title, api: [g.displayQuantity ?? g.quantity, g.displayUnit ?? g.unit], excel: subs.find((y) => y.title === `Subtotal ${g.title}`) && [subs.find((y) => y.title === `Subtotal ${g.title}`).sum, subs.find((y) => y.title === `Subtotal ${g.title}`).unit] }));
t.ok(badSub.length === 0, "Excel: subtotals in the shown units (D-09)", badSub.slice(0, 5));
// CSV
const csv = await x.exportTo(lead, run.id, { format: "csv" }, "imp.csv");
const rows = readFileSync(csv.file, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replaceAll('""', '"')));
const head = rows[0];
const qi = head.indexOf("Quantity"), ui = head.indexOf("Unit"), ki = head.indexOf("Line key");
const csvBad = [];
for (const r of rows.slice(1)) {
  const l = lines.find((a) => a.key === r[ki]); if (!l) continue;
  const s = shown(l);
  const q = r[qi] === "" ? null : Number(r[qi].replaceAll(",", ""));
  // an imperial quantity is shown to 2 decimals (as the Excel's number format and the sheet show it)
  if ((s.q ?? null) === null ? q !== null : Math.abs(q - s.q) > 0.0051) csvBad.push({ key: l.key, csv: r[qi], shown: s.q });
  if (r[ui] !== s.u) csvBad.push({ key: l.key, unit: r[ui], shown: s.u });
}
t.ok(csvBad.length === 0, "CSV: quantities and units as shown (imperial)", csvBad.slice(0, 6));
// PDF
const pdf = await x.exportTo(lead, run.id, { format: "pdf", profile: "issue" }, "imp.pdf");
const p = x.readPdf(pdf.file);
const all = p.pages.map((pg) => pg.text).join("\n");
const fmt = (v) => Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 });
const pdfMiss = inTotals.filter((l) => typeof shown(l).q === "number").filter((l) => !all.includes(fmt(shown(l).q))).map((l) => [l.positionNo, fmt(shown(l).q), shown(l).u]);
t.ok(pdfMiss.length === 0, "PDF: every quantity as shown (imperial)", pdfMiss.slice(0, 6));
t.ok(!/\bm2\b|\bm3\b/.test(all.split("How every quantity")[0]), "PDF bill: no m2/m3 unit");
// IFC
const ifc = await x.exportTo(lead, run.id, { format: "ifc" }, "imp.ifc");
const c = x.readIfc(ifc.file);
const ifcBad = [];
for (const l of inTotals) {
  const it = c.items.find((i) => i.identification === l.positionNo);
  const q = it?.quantities?.[0]?.value ?? null;
  const si = l.unit === "t" ? l.quantity * 1000 : l.quantity; // a mass in kg (SI)
  if (typeof l.quantity === "number" && !near(q, si, 1e-6)) ifcBad.push({ ref: l.positionNo, ifc: q, si: l.quantity, unit: l.unit });
}
t.ok(ifcBad.length === 0 && c.units.some((u) => u[1] === "METRE"), "IFC: quantities in SI units (the measured values)", ifcBad.slice(0, 5));
ev.ifcUnits = c.units;
await qa.evidence("QA-S-146-imperial", ev);
process.exit(t.done() === "fail" ? 1 : 0);
