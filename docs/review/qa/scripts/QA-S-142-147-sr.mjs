// QA-S-142 (the decimal-comma org: CSV with ';', PDF with Cyrillic text) and QA-S-147 (edits import: Excel out,
// edited with openpyxl as a person would, back in; .xlsm, a CSV renamed .xlsx, another BoQ's workbook, a tampered
// and a corrupted workbook, a non-workbook). Org qa-exp-sr on Team, number format 1.234,56.
// Run: node docs/review/qa/scripts/QA-S-142-147-sr.mjs
import { chromium } from "playwright";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import * as x from "./QA-S-14x-exp-lib.mjs";

const T = { 142: qa.checks("QA-S-142"), 147: qa.checks("QA-S-147") };
const ev = {};
const near = (a, b) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

const f = await x.fixture({ area: "qa-exp-sr", orgName: "QA Exp SR Firm", numberFormat: { decimal: ",", thousands: "." }, cyrillic: true, saveA: true, laterRun: true });
const { lead, org, project, people, boqId } = f;
const { est, viewer } = people;
let boq = await x.boqOf(lead, boqId);
const run = boq.currentRevision.currentRun;
const api = (await x.linesOf(lead, run.id)).items;
const inTotals = api.filter((l) => !l.excluded);
console.log(`fixture: ${api.length} lines`);

// =====================================================================================  QA-S-142 (sr)
{
  const t = T[142];
  const csv = await x.exportTo(est, run.id, { format: "csv" }, "sr.csv");
  const text = readFileSync(csv.file, "utf8").replace(/^﻿/, "");
  const lines = text.split(/\r?\n/).filter(Boolean);
  t.ok(lines[0].split(";").length >= 6 && !lines[0].includes(","), "CSV (decimal comma org): ';' between columns", lines[0]);
  const head = lines[0].split(";");
  const qi = head.indexOf("Quantity"), ki = head.indexOf("Line key");
  const rows = lines.slice(1).map(splitSemicolon);
  const bad = [];
  for (const r of rows) {
    const l = api.find((a) => a.key === r[ki]);
    if (!l) { bad.push({ unknown: r[ki] }); continue; }
    const shown = r[qi];
    const parsed = shown === "" ? null : Number(shown.replaceAll(".", "").replace(",", "."));
    if ((l.quantity ?? null) === null ? parsed !== null : !near(parsed, l.quantity)) bad.push({ key: l.key, csv: shown, api: l.quantity });
    if (shown && /\.\d{1,3}$/.test(shown) && !/,/.test(shown)) bad.push({ key: l.key, csv: shown, what: "decimal point" });
  }
  t.ok(bad.length === 0 && rows.length === inTotals.length, "CSV: decimal comma, every line's quantity equals the API's", { bad: bad.slice(0, 5), rows: rows.length, lines: inTotals.length });
  t.ok(rows.some((r) => r.join(";").includes("Ограда градилишта")), "CSV keeps the Cyrillic line in UTF-8");
  const pdf = await x.exportTo(est, run.id, { format: "pdf", profile: "working" }, "sr.pdf");
  const p = x.readPdf(pdf.file);
  const all = p.pages.map((pg) => pg.text).join("\n");
  t.ok(all.includes("Ограда градилишта") && all.includes("Čačak"), "PDF prints the Cyrillic and Latin-extended text (Noto Sans, E-22)", p.fonts);
  const edited = api.find((l) => l.key === f.editedKey);
  const shown = String(edited.quantity).replace(".", ",");
  t.ok(all.includes(shown), "PDF numbers use the decimal comma", shown);
  t.ok(p.boxes.every((b) => Math.round(b.w) === 842 && Math.round(b.h) === 595) && p.pages.every((pg, i) => pg.text.includes(`${i + 1}`) && /of|od/.test(pg.text)), "PDF landscape A4, page n of m on each page");
  const note = (all.match(/quantity edited[^\n]*/i) ?? [""])[0];
  const calc = (all.match(/Edited quantity:[^\n]*/) ?? [""])[0];
  t.ok(note.includes(String(edited.overridden.engineQuantity).replace(".", ",")) && !/\d\.\d/.test(note + calc), "PDF (working): the edit's note and the calculation's 'Edited quantity' use the org's decimal comma", { note, calc });
  const xw = await x.exportTo(est, run.id, { format: "xlsx", profile: "working" }, "sr.xlsx");
  const w = x.readXlsx(xw.file);
  const cover = Object.fromEntries(w.sheets[0].rows.filter((r) => r[0]).map((r) => [r[0], r[1]]));
  t.ok(/1\.234\.567,89|decimal comma/i.test(String(cover["Number format"] ?? "")), "the workbook's cover states the org's number format", cover["Number format"]);
  ev[142] = { csvHead: lines[0], pdfPages: p.pages.length, fonts: p.fonts };
}

// =====================================================================================  QA-S-147
const EDIT = String.raw`
import json, sys
from openpyxl import load_workbook
path = sys.argv[1]
wb = load_workbook(path)
ws = wb["BoQ"]
hdr = next(r for r in range(1, 12) if ws.cell(r, 1).value == "Ref")
cols = {ws.cell(hdr, c).value: c for c in range(1, ws.max_column + 1)}
K, D, U, Q, R = cols["Line key"], cols["Description"], cols["Unit"], cols["Quantity"], cols["Ref"]
rows = [r for r in range(hdr + 1, ws.max_row + 1) if ws.cell(r, K).value]
section = {}; cur = None; heads = {}
for r in range(hdr + 1, ws.max_row + 1):
    if not ws.cell(r, K).value and ws.cell(r, R).value and ws.cell(r, Q).value in (None, ""):
        cur = ws.cell(r, R).value; heads[cur] = r
    elif ws.cell(r, K).value:
        section[r] = cur
src = {r: ws.cell(r, cols["Source"]).value for r in rows}
num = [r for r in rows if isinstance(ws.cell(r, Q).value, (int, float)) and src[r] == "measured"]
q_row = num[0]
d_row = num[1]
u_row = num[2]
move_row = next(r for r in num[3:] if section[r] != section[q_row])
target = next(s for s in heads if s not in (section[move_row],) and s and s[0] != "A")
x_row = next(r for r in num if r not in (q_row, d_row, u_row, move_row) and section[r] not in (section[q_row],))
done = {
  "quantity": {"key": ws.cell(q_row, K).value, "from": ws.cell(q_row, Q).value, "to": "12,75"},
  "description": {"key": ws.cell(d_row, K).value, "to": "Зид, измењен опис (Excel) Čačak"},
  "unit": {"key": ws.cell(u_row, K).value, "from": ws.cell(u_row, U).value, "to": "m3"},
  "moved": {"key": ws.cell(move_row, K).value, "from": section[move_row], "to": target},
  "excluded": {"key": ws.cell(x_row, K).value},
  "added": {"description": "Нова ставка у групи", "unit": "m", "quantity": "3,5", "section": section[q_row]},
}
ws.cell(q_row, Q).value = "12,75"
ws.cell(d_row, D).value = done["description"]["to"]
ws.cell(u_row, U).value = "m3"
ws.cell(move_row, R).value = target
ws.delete_rows(x_row)
ins = q_row + 1 if x_row > q_row else q_row
ws.insert_rows(ins)
ws.cell(ins, D).value = "Нова ставка у групи"
ws.cell(ins, U).value = "m"
ws.cell(ins, Q).value = "3,5"
wb.save(path)
print(json.dumps(done, ensure_ascii=False))
`;

const XLSM = String.raw`
import sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(src) as zi, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zo:
    for item in zi.infolist():
        data = zi.read(item.filename)
        if item.filename == "[Content_Types].xml":
            data = data.replace(b"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml", b"application/vnd.ms-excel.sheet.macroEnabled.main+xml")
            data = data.replace(b"</Types>", b'<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>')
        if item.filename == "xl/_rels/workbook.xml.rels":
            data = data.replace(b"</Relationships>", b'<Relationship Id="rIdVBA" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>')
        zo.writestr(item, data)
    zo.writestr("xl/vbaProject.bin", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 504)
print("ok")
`;

const TAMPER = String.raw`
import sys
from openpyxl import load_workbook
wb = load_workbook(sys.argv[1])
h = wb["_boqlet"]
h.cell(1, 2).value = sys.argv[2]
wb.save(sys.argv[1])
print("ok")
`;

async function importFile(who, revisionId, file, name = path.basename(file)) {
  const form = new FormData();
  form.append("file", new Blob([readFileSync(file)]), name);
  const r = await fetch(`${qa.API}/revisions/${revisionId}/edits-import`, { method: "POST", headers: { Cookie: who.cookie, Origin: qa.APP }, body: form });
  const text = await r.text(); let body = text; try { body = JSON.parse(text); } catch { /* */ }
  if (r.status !== 202) return { status: r.status, body };
  const job = await x.job(who, body.id);
  const report = await qa.call(who, "GET", `/jobs/${job.id}/edits-import-report`);
  return { status: r.status, job, report: report.body, reportStatus: report.status };
}

{
  const t = T[147];
  const browser = await chromium.launch();
  const ctx = await qa.signedInContext(browser, est, { acceptDownloads: true });
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}`;
  await page.goto(`${base}?tab=exports`);
  await page.getByTestId("exports-tab").waitFor({ timeout: 60_000 });
  await page.getByTestId("exports-format").selectOption("xlsx");
  await page.getByTestId("exports-profile").selectOption("working");
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 900_000 }), page.getByTestId("exports-new").click()]);
  const file = path.join(x.TMP, "edit-me.xlsx");
  await dl.saveAs(file);
  copyFileSync(file, path.join(x.TMP, "pristine.xlsx"));
  const done = x.py(EDIT, file);
  ev.edits = done;
  const overridesBefore = await qa.must(est, "GET", `/boqs/${boqId}/overrides`);
  const manualBefore = await qa.must(est, "GET", `/boqs/${boqId}/manual-items`).catch(() => null);
  // Import through the UI
  await page.getByTestId("edits-import-file").setInputFiles(file);
  const review = page.getByTestId("edits-import-review");
  await review.waitFor({ timeout: 900_000 });
  await qa.shot(page, "QA-S-147-review", { fullPage: true });
  const changes = await page.$$eval('[data-testid="edits-import-edit"]', (els) => els.map((e) => e.getAttribute("data-change")));
  const manualUi = await page.locator('[data-testid="edits-import-manual"]').allInnerTexts();
  const problemsUi = (await page.getByTestId("edits-import-problems").count()) ? await page.getByTestId("edits-import-problems").innerText() : "";
  // The report through the API (the job the UI started)
  const jobs = qa.rows(`SELECT id, type FROM jobs WHERE type = 'import_boq_edits' AND subject_id = ${qa.quote(boq.currentRevision.id)} ORDER BY created_at DESC LIMIT 1`);
  const jobId = jobs[0]?.[0];
  t.ok(jobs[0]?.[1] === "import_boq_edits", "the upload starts an import_boq_edits job", jobs[0]);
  const report = jobId ? (await qa.call(est, "GET", `/jobs/${jobId}/edits-import-report`)).body : null;
  ev.report = report && { overrides: report.overrides.map((o) => ({ change: o.change, edit: o.edit })), manualItems: report.manualItems, problems: report.problems };
  const byKey = (k) => report?.overrides.find((o) => o.edit.lineKey === k);
  const q = byKey(done.quantity.key);
  t.ok(q && q.edit.quantity === 12.75, "'12,75' is read in the org's format as 12.75 (A-30)", q?.edit);
  const d = byKey(done.description.key);
  t.ok(d && d.change === "description" && d.edit.description === done.description.to, "the description change is proposed (Cyrillic kept)", d?.edit);
  const u = byKey(done.unit.key);
  t.ok(u && u.edit.unit === "m3", "the unit change is proposed", u && { change: u.change, edit: u.edit });
  const mv = byKey(done.moved.key);
  t.ok(mv && mv.change === "moved" && Object.values(mv.edit.codes ?? {}).includes(done.moved.to), "the changed Ref is proposed as a move", mv?.edit);
  const ex = byKey(done.excluded.key);
  t.ok(ex && ex.change === "excluded" && ex.edit.excluded === true, "the deleted row is proposed as an exclusion", ex?.edit);
  const added = report?.manualItems?.[0];
  t.ok(report?.manualItems?.length === 1 && added.item.item.description === done.added.description && added.item.item.quantity === 3.5 && added.item.item.unit === "m", "the new row is a manual line with quantity 3.5", added?.item);
  const groupCode = Object.values(added?.item?.codes ?? {})[0];
  t.ok(groupCode && String(done.added.section).startsWith(String(groupCode).split(".").slice(0, 2).join(".")), "the new row stays in its group (TF-051)", { codes: added?.item?.codes, section: done.added.section });
  t.ok((report?.problems ?? []).length === 0, "no problems reported for a clean edit", report?.problems);
  t.ok(report && report.overrides.length === 5, "exactly the five edits made are proposed (nothing else)", report?.overrides.map((o) => o.change));
  const overridesMid = await qa.must(est, "GET", `/boqs/${boqId}/overrides`);
  t.ok(JSON.stringify(overridesMid) === JSON.stringify(overridesBefore), "nothing is applied until applied");
  // Apply some: untick the description change; reasons for quantity and exclusion
  const dRow = page.locator('[data-testid="edits-import-edit"][data-change="description"]');
  if (await dRow.count()) await dRow.locator('input[type="checkbox"]').uncheck();
  const applyBtn = page.getByTestId("edits-import-apply");
  t.ok(await applyBtn.isDisabled(), "apply waits for a reason on each ticked quantity change and deletion");
  const reasons = page.getByTestId("edits-import-reason");
  const n = await reasons.count();
  t.ok(n >= 2, "a reason is asked per quantity and deletion proposal", n);
  for (let i = 0; i < n; i++) await reasons.nth(i).fill(`Excel review ${i + 1}`);
  await applyBtn.click();
  const appliedOk = await page.getByTestId("edits-import-applied").waitFor({ timeout: 30_000 }).then(() => true, () => false);
  const errText = appliedOk ? "" : (await page.locator('[role="alert"], [data-sonner-toast]').allInnerTexts()).join(" | ");
  t.ok(appliedOk, "the ticked edits apply", errText.slice(0, 300));
  await qa.shot(page, "QA-S-147-applied");
  const after = await qa.must(est, "GET", `/boqs/${boqId}/overrides`);
  const got = (k) => after.find((o) => o.lineKey === k);
  t.ok(got(done.quantity.key)?.quantity === 12.75 && got(done.excluded.key)?.excluded === true && got(done.moved.key)?.codes, "quantity, exclusion and move are line edits now", { q: got(done.quantity.key)?.quantity, x: got(done.excluded.key)?.excluded, m: got(done.moved.key)?.codes });
  t.ok(!got(done.description.key)?.description, "the unticked description change is not applied");
  t.ok(got(done.unit.key)?.unit === "m3", "the unit change is applied", got(done.unit.key));
  if (jobId) {
    const audit = await qa.must(lead, "GET", `/projects/${project.id}/audit?action=edits.imported`);
    const items = audit.items ?? audit;
    t.ok(items.some((a) => JSON.stringify(a).includes(jobId)), "audited as edits.imported with the job (review D-25)", items.map((a) => a.action));
  }
  const prob = ctx.qa.problems();
  t.ok(prob.length === 0, "no console or network problems during the import", prob.slice(0, 4));

  // A text edit imported onto a line that already has a quantity edit: applying the proposal as the UI does
  // (`{ ...o.edit }`) must keep the quantity edit (LineOverrideInput: "Omitted fields are not edited").
  {
    const before = (await qa.must(est, "GET", `/boqs/${boqId}/overrides`)).find((o) => o.lineKey === f.editedKey);
    const again = await x.exportTo(est, run.id, { format: "xlsx", profile: "working" }, "again.xlsx");
    x.py(String.raw`
import sys
from openpyxl import load_workbook
wb = load_workbook(sys.argv[1]); ws = wb["BoQ"]
for r in range(1, ws.max_row + 1):
    if ws.cell(r, 9).value == sys.argv[2]:
        ws.cell(r, 2).value = "Temeljni zid, opis iz Excela"
wb.save(sys.argv[1]); print("ok")
`, again.file, f.editedKey);
    const imp = await importFile(est, boq.currentRevision.id, again.file);
    const prop = imp.report?.overrides?.find((o) => o.edit.lineKey === f.editedKey);
    t.ok(prop && prop.change === "description", "a text change on an edited line is proposed as a description change", prop && { change: prop.change, edit: prop.edit });
    if (prop) {
      const ap = await qa.call(est, "POST", `/boqs/${boqId}/overrides/batch`, { overrides: [{ ...prop.edit }], importJobId: imp.job.id });
      const after = (await qa.must(est, "GET", `/boqs/${boqId}/overrides`)).find((o) => o.lineKey === f.editedKey);
      t.ok(ap.status === 200 && after?.description === "Temeljni zid, opis iz Excela" && after?.quantity === before?.quantity && after?.reason === before?.reason, "applying the imported text change keeps the line's quantity edit and its reason", { status: ap.status, before: { q: before?.quantity, reason: before?.reason }, after: { q: after?.quantity, d: after?.description, reason: after?.reason } });
      ev.keepsEdit = { before: before && { quantity: before.quantity, reason: before.reason }, after: after && { quantity: after.quantity, description: after.description, reason: after.reason } };
    }
  }

  // Wrong files
  const rev = boq.currentRevision.id;
  const xlsm = path.join(x.TMP, "macro.xlsm");
  x.py(XLSM, path.join(x.TMP, "pristine.xlsx"), xlsm);
  const rXlsm = await importFile(est, rev, xlsm);
  const xlsmMsg = rXlsm.report?.problems?.[0]?.message ?? rXlsm.body?.message ?? rXlsm.body?.code;
  t.ok((rXlsm.status >= 400 || (rXlsm.report?.overrides?.length === 0 && (rXlsm.report?.problems?.length ?? 0) > 0)) && /macro|xlsm/i.test(String(xlsmMsg)), "a .xlsm (macro workbook) is refused with a reason", { status: rXlsm.status, msg: xlsmMsg });
  const xlsmAsXlsx = await importFile(est, rev, xlsm, "macro-renamed.xlsx");
  const xm2 = xlsmAsXlsx.report?.problems?.[0]?.message ?? xlsmAsXlsx.body?.message;
  t.ok((xlsmAsXlsx.status >= 400 || (xlsmAsXlsx.report?.overrides?.length === 0 && (xlsmAsXlsx.report?.problems?.length ?? 0) > 0)), "a macro workbook renamed .xlsx is refused too", { status: xlsmAsXlsx.status, msg: xm2 });
  const csvAsXlsx = path.join(x.TMP, "lines.xlsx");
  writeFileSync(csvAsXlsx, "Ref;Description;Unit;Quantity\nB.01.1;Wall;m2;12,5\n");
  const rCsv = await importFile(est, rev, csvAsXlsx);
  const csvMsg = rCsv.report?.problems?.[0]?.message ?? rCsv.body?.message;
  t.ok((rCsv.status >= 400 || (rCsv.report?.overrides?.length === 0 && rCsv.report?.problems?.length > 0)) && /not an Excel workbook|workbook/i.test(String(csvMsg)), "a CSV renamed .xlsx is refused with a reason", { status: rCsv.status, msg: csvMsg });
  const empty = path.join(x.TMP, "empty.xlsx");
  writeFileSync(empty, "");
  const rEmpty = await importFile(est, rev, empty);
  t.ok(rEmpty.status >= 400 || (rEmpty.report?.overrides?.length === 0 && rEmpty.report?.problems?.length > 0), "an empty file is refused with a reason", { status: rEmpty.status, msg: rEmpty.report?.problems?.[0]?.message ?? rEmpty.body?.code });
  const corrupt = path.join(x.TMP, "corrupt.xlsx");
  const pristine = readFileSync(path.join(x.TMP, "pristine.xlsx"));
  writeFileSync(corrupt, pristine.subarray(0, Math.floor(pristine.length * 0.6)));
  const rCor = await importFile(est, rev, corrupt);
  t.ok(rCor.status >= 400 || (rCor.report?.overrides?.length === 0 && rCor.report?.problems?.length > 0), "a corrupted (truncated) workbook is refused with a reason", { status: rCor.status, msg: rCor.report?.problems?.[0]?.message ?? rCor.body?.code, job: rCor.job?.status });
  const pdfAs = path.join(x.TMP, "bill.pdf");
  writeFileSync(pdfAs, "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
  const rPdf = await importFile(est, rev, pdfAs);
  t.ok(rPdf.status >= 400 || (rPdf.report?.overrides?.length === 0 && rPdf.report?.problems?.length > 0), "a non-workbook (.pdf) is refused with a reason", { status: rPdf.status, msg: rPdf.report?.problems?.[0]?.message ?? rPdf.body?.code });
  // A workbook of another BoQ (same project, with a run)
  const other = await qa.createBoq(lead, project.id, "Other BoQ");
  const otherRun = await x.generate(lead, other.currentRevision.id);
  const oe = await x.exportTo(lead, otherRun.id, { format: "xlsx", profile: "working" }, "other.xlsx");
  const rOther = await importFile(est, rev, oe.file);
  const otherMsg = rOther.report?.problems?.[0]?.message ?? rOther.body?.message;
  t.ok((rOther.status >= 400 || (rOther.report?.overrides?.length === 0 && rOther.report?.manualItems?.length === 0 && rOther.report?.problems?.length > 0)), "a workbook of another BoQ is refused, nothing proposed", { status: rOther.status, msg: otherMsg, overrides: rOther.report?.overrides?.length });
  // Tampered: the other BoQ's workbook with its hidden BoQ id set to this BoQ's
  const forged = path.join(x.TMP, "forged.xlsx");
  copyFileSync(oe.file, forged);
  x.py(TAMPER, forged, boqId);
  const rForged = await importFile(est, rev, forged);
  const fo = rForged.report;
  t.ok(rForged.status >= 400 || (fo && fo.overrides.filter((o) => o.change !== "excluded").length <= 2 && fo.overrides.length < api.length / 2), "a forged workbook (another BoQ's, hidden id changed) proposes no mass changes", { status: rForged.status, overrides: fo?.overrides?.length, changes: fo?.overrides?.map((o) => o.change).slice(0, 8), problems: fo?.problems?.slice(0, 2) });
  ev.wrongFiles = { xlsm: [rXlsm.status, xlsmMsg], xlsmRenamed: [xlsmAsXlsx.status, xm2], csv: [rCsv.status, csvMsg], empty: [rEmpty.status, rEmpty.report?.problems?.[0]?.message], corrupt: [rCor.status, rCor.report?.problems?.[0]?.message], pdf: [rPdf.status, rPdf.report?.problems?.[0]?.message], other: [rOther.status, otherMsg], forged: [rForged.status, fo?.overrides?.length, fo?.problems?.[0]?.message] };
  // The UI's file picker and a refused file
  const uiAccept = await page.getByTestId("edits-import-file").getAttribute("accept");
  t.ok(uiAccept === ".xlsx", "the picker offers .xlsx only", uiAccept);
  await page.goto(`${base}?tab=exports`);
  await page.getByTestId("edits-import-file").setInputFiles(csvAsXlsx);
  const shownProblem = await page.getByTestId("edits-import-problems").waitFor({ timeout: 900_000 }).then(() => true, () => false);
  const ptext = shownProblem ? await page.getByTestId("edits-import-problems").innerText() : (await page.locator("body").innerText()).slice(0, 300);
  t.ok(shownProblem && /workbook/i.test(ptext), "the UI shows why a wrong file is refused", ptext.slice(0, 160));
  await qa.shot(page, "QA-S-147-wrong-file");
  // Permissions: a viewer can't import (J08)
  const rViewer = await importFile(viewer, rev, path.join(x.TMP, "pristine.xlsx"));
  t.ok(rViewer.status === 403, "a viewer can't import edits (J08)", rViewer.status);
  // A saved version can't take an import
  const rSaved = await importFile(est, f.savedA.id, path.join(x.TMP, "pristine.xlsx"));
  t.ok(rSaved.status === 409 || rSaved.status === 403, "a saved version refuses an import", { status: rSaved.status, code: rSaved.body?.code });
  await browser.close();
}

await qa.evidence("QA-S-142-147-sr", ev);
let failed = false;
for (const id of [142, 147]) if (T[id].done() === "fail") failed = true;
process.exit(failed ? 1 : 0);

function splitSemicolon(line) {
  const out = []; let cell = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ";") { out.push(cell); cell = ""; } else cell += ch;
  }
  out.push(cell);
  return out;
}
