// QA-S-110 · Import lines from CSV and Excel (made-up rows: code, description, unit, quantity; one bad unit).
// The rows become manual lines; the bad unit is reported per row; importing again adds the changed rows as new lines
// (not linked to the file, known-limitations "Work not in the models").
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-110");
const f = await sheetFixture();
const who = f.est;
const dir = path.join(os.tmpdir(), `qa-s-110-${qa.RUN}`);
await mkdir(dir, { recursive: true });

// 20 made-up rows + 1 with a unit the registry doesn't know
const CODES = ["A.01", "A.02", "A.03", "B.01", "B.02"];
const UNITS = ["m2", "m", "m3", "nr", "item", "kg", "h"];
const rows = Array.from({ length: 20 }, (_, i) => [CODES[i % CODES.length], `QA imported line ${String(i + 1).padStart(2, "0")} – Čačak šđž`, UNITS[i % UNITS.length], i === 3 ? "1,234.50" : String((i + 1) * 2.5)]);
rows.push(["B.01", "QA imported bad unit row", "furlong", "3"]);
const header = ["Code", "Description", "Unit", "Quantity"];
const csv = [header, ...rows].map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(",")).join("\r\n");
const csvPath = path.join(dir, "qa-lines.csv");
await writeFile(csvPath, csv);
const changed = rows.map((r, i) => (i < 2 ? [r[0], r[1] + " (changed)", r[2], r[3]] : r));
const csv2Path = path.join(dir, "qa-lines-changed.csv");
await writeFile(csv2Path, [header, ...changed].map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c}"` : c)).join(",")).join("\r\n"));
const xlsxPath = path.join(dir, "qa-lines.xlsx");
const py = spawnSync(path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe"), ["-I", "-c", `
import json, sys, openpyxl
rows = json.loads(sys.stdin.buffer.read().decode("utf-8"))
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Lines"
ws.append(["Code", "Description", "Unit", "Quantity"])
for code, desc, unit, q in rows:
    ws.append([code, desc.replace("QA imported", "QA xlsx"), unit, float(q.replace(",", ""))])
wb.save(sys.argv[1])
`, xlsxPath], { input: JSON.stringify(rows), encoding: "utf8" });
t.ok(py.status === 0, "the .xlsx is written (openpyxl)", py.stderr?.slice(0, 200));

const { boq } = await newBoq(f, "Import", who);
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const page = await ctx.newPage();
await page.goto(sheetUrl(f, boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.locator("[data-testid=sheet-line]").first().waitFor();
const manualItems = async () => qa.must(who, "GET", `/boqs/${boq.id}/manual-items`);

async function importFile(file, label) {
  await page.getByTestId("import-lines").click();
  const dlg = page.getByTestId("line-import-dialog");
  await dlg.waitFor();
  await page.getByTestId("line-import-file").setInputFiles(file);
  await page.getByTestId("line-import-result").waitFor({ timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const mapping = {};
  for (const role of ["description", "unit", "quantity", "code"]) mapping[role] = await page.getByTestId(`line-import-col-${role}`).inputValue().catch(() => null);
  const result = (await page.getByTestId("line-import-result").innerText().catch(() => "")).replace(/\s+/g, " ");
  const problems = await page.getByTestId("line-import-problems").innerText().catch(() => "");
  await qa.shot(page, `QA-S-110-${label}`);
  const before = (await manualItems()).length;
  const resp = page.waitForResponse((r) => /\/overrides\/batch$/.test(r.url()), { timeout: 30_000 }).catch(() => null);
  const canApply = await page.getByTestId("line-import-apply").isEnabled();
  if (canApply) await page.getByTestId("line-import-apply").click();
  const r = await resp;
  await page.waitForTimeout(1500);
  const err = await page.getByTestId("line-import-error").innerText().catch(() => "");
  const open = await dlg.isVisible();
  if (open) await page.keyboard.press("Escape");
  const after = (await manualItems()).length;
  return { mapping, result, problems, canApply, status: r?.status(), answer: r ? (await r.text()).slice(0, 300) : null, err, added: after - before };
}

// 1. CSV
const a = await importFile(csvPath, "csv");
t.ok(a.mapping.description && a.mapping.unit && a.mapping.quantity, "the columns are guessed (description, unit, quantity, code)", a.mapping);
t.ok(/furlong|unit/i.test(a.problems) && /21|row/i.test(a.problems), "the bad unit is reported on its row", a.problems.slice(0, 200));
t.ok(a.status === 200 && a.added === 20, "the 20 good rows become manual lines", { status: a.status, added: a.added, err: a.err });
const items = await manualItems();
const r4 = items.find((m) => String(m.item.description).includes("line 04"));
t.ok(r4?.item.quantity === 1234.5, "\"1,234.50\" is read in the org's format as 1234.5 (A-30)", r4?.item.quantity);
t.ok(items.some((m) => String(m.item.description).includes("Čačak šđž")), "Unicode in descriptions kept");
const coded = items.find((m) => String(m.item.description).includes("line 01"));
t.ok(Object.values(coded?.codes ?? coded?.item?.codes ?? {}).includes("A.01"), "the code column codes the line", coded?.codes ?? coded?.item?.codes);
// 2. the same file again
const b = await importFile(csvPath, "csv-again");
t.ok(b.status !== 500 && (b.added === 0 || b.added === 20), "importing the same file again is not a 500", b);
t.ok(b.added === 0 ? /already|exist|same|duplicate/i.test(b.err + b.result) : true, "importing the same file again says the lines are there already (or adds them)", { err: b.err, result: b.result.slice(0, 200), status: b.status, answer: b.answer });
// 3. a changed file: the two changed rows become new lines
const c = await importFile(csv2Path, "csv-changed");
t.ok(c.status === 200 && c.added === 2, "importing a changed file adds the changed rows as new lines", { status: c.status, added: c.added, err: c.err, answer: c.answer });
// 4. the same rows as .xlsx (other descriptions: new lines)
const d = await importFile(xlsxPath, "xlsx");
t.ok(d.status === 200 && d.added === 20, "the .xlsx's 20 good rows become manual lines", { status: d.status, added: d.added, err: d.err, problems: d.problems.slice(0, 120) });
const x4 = (await manualItems()).find((m) => String(m.item.description).includes("QA xlsx line 04"));
t.ok(x4?.item.quantity === 1234.5, "an Excel number cell keeps its value (1234.5)", x4?.item.quantity);
await qa.evidence("QA-S-110-import", { csv: a, again: b, changed: c, xlsx: d });
const problems = ctx.qa.problems().filter((p) => !(p.kind === "console" && /409/.test(p.text)));
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
