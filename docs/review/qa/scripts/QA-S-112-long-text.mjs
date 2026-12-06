// QA-S-112 · Very long and pasted text in a description cell: 10,001 characters; three tab-separated Excel cells (and
// two rows of them); Serbian Latin + Cyrillic + emoji; HTML-looking text. Read back on the sheet, in the Excel export
// and on the public share page: the limit refused or clamped with a stated rule (no 500), no spill into other lines,
// Unicode kept exactly, HTML shown as text (never rendered), three-line clamp with "Wrap text" (C-06).
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl, regenerate } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-112");
const f = await sheetFixture();
const who = f.est;
const { boq, run } = await newBoq(f, "Long text", who);
const lines = (await qa.allLines(who, run.id)).filter((l) => l.source === "measured");
const [L1, L2, L3, L4] = lines;
const LONG = "QA-long-".repeat(1250) + "X"; // 10,001 characters, no trailing space (an edit is trimmed)
const CELLS = "Cell A\tCell B\tCell C";
const ROWS = "Row1 A\tRow1 B\tRow1 C\r\nRow2 A\tRow2 B\tRow2 C";
const SR = "Zid od opeke Čačak šđžćč ČĆŽŠĐ · Зид од опеке Ђурђевдан љњџ · 🧱🏗️👷‍♀️ — <b>bold</b><img src=x onerror=\"window.__qa_xss=1\"> & &amp; </span>";
const sel = (k) => `[data-testid="sheet-line"][data-key="${k.replaceAll('"', '\\"')}"]`;
const ov = async (k) => (await qa.must(who, "GET", `/boqs/${boq.id}/overrides`)).find((o) => o.lineKey === k);

// API: over the limit is a 400, not a 500
const over = await qa.call(who, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: L4.key, description: "y".repeat(10_001) }] });
t.ok(over.status === 400, "the API refuses a 10,001-character description with 400 (no 500)", { status: over.status, code: over.body?.code });

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: qa.APP });
const page = await ctx.newPage();
await page.goto(sheetUrl(f, boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
await page.locator(sel(L1.key)).waitFor();
const before = Object.fromEntries(await page.locator("[data-testid=sheet-line]").evaluateAll((rs) => rs.map((r) => [r.getAttribute("data-key"), r.querySelector("[data-column=description]")?.textContent ?? ""])));

async function pasteInto(key, text) {
  const row = page.locator(sel(key));
  await row.scrollIntoViewIfNeeded();
  await row.locator('[data-column="description"]').dblclick();
  const ed = page.getByTestId("cell-editor");
  await ed.waitFor();
  await ed.press("Control+a");
  await page.evaluate((s) => navigator.clipboard.writeText(s), text);
  await ed.press("Control+v");
  const typed = await ed.inputValue();
  const note = await page.locator('[data-testid="cell-editor-note"]:visible, [role="alert"]:not(#__next-route-announcer__):visible').allInnerTexts();
  await ed.press("Enter");
  await page.waitForTimeout(1500);
  return { typedLength: typed.length, typed, note };
}

// 1. 10,001 characters
const a = await pasteInto(L1.key, LONG);
const o1 = await ov(L1.key);
t.ok(!!o1 && o1.description.length === 10_000, "a pasted 10,001-character description is clamped to 10,000", { inEditor: a.typedLength, stored: o1?.description?.length });
t.ok(a.note.join(" ").length > 0, "the clamp is stated to the user (the paste lost a character)", { note: a.note, inEditor: a.typedLength });
// 2. three Excel cells; then two rows of them
const b = await pasteInto(L2.key, CELLS);
const o2 = await ov(L2.key);
t.ok(o2?.description === CELLS || o2?.description === CELLS.replaceAll("\t", " "), "three tab-separated cells stay in the one description", JSON.stringify(o2?.description));
const c = await pasteInto(L4.key, ROWS);
const o4 = await ov(L4.key);
const after = Object.fromEntries(await page.locator("[data-testid=sheet-line]").evaluateAll((rs) => rs.map((r) => [r.getAttribute("data-key"), r.querySelector("[data-column=description]")?.textContent ?? ""])));
const others = Object.keys(before).filter((k) => ![L1.key, L2.key, L4.key].includes(k) && after[k] !== undefined && after[k] !== before[k]);
t.ok(others.length === 0, "the multi-cell and multi-row paste doesn't spill into other lines", others.slice(0, 3));
t.ok(!!o4 && !/\n/.test(o4.description), "a two-row paste becomes one line of text in the one cell", JSON.stringify(o4?.description));
// 3. Serbian, Cyrillic, emoji, HTML-looking
const d = await pasteInto(L3.key, SR);
const o3 = await ov(L3.key);
t.ok(o3?.description === SR, "Serbian, Cyrillic, emoji and HTML-looking text are stored exactly", { stored: o3?.description, inEditor: d.typed === SR });
const shown = await page.locator(sel(L3.key)).locator('[data-column="description"]').innerText();
t.ok(shown.includes("<b>bold</b>") && shown.includes("Ђурђевдан") && shown.includes("🧱"), "the sheet shows it as text", shown.slice(0, 160));
const injected = await page.evaluate(() => ({ xss: window.__qa_xss ?? null, img: document.querySelectorAll('[data-testid="sheet-grid"] img[src="x"]').length, b: document.querySelectorAll('[data-testid="sheet-grid"] [data-column=description] b').length }));
t.ok(!injected.xss && injected.img === 0 && injected.b === 0, "the HTML is never rendered on the sheet", injected);
// wrap text: three-line clamp of the long description
await page.getByTestId("columns-menu").click();
await page.getByTestId("wrap-text").click();
await page.keyboard.press("Escape");
await page.locator(sel(L1.key)).scrollIntoViewIfNeeded();
const clamp = await page.locator(sel(L1.key)).locator("[data-column=description] > span").evaluate((s) => ({ cls: s.className, lines: Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)) }));
t.ok(/line-clamp-3/.test(clamp.cls) && clamp.lines <= 3, "with Wrap text the long description clamps at three lines (C-06)", clamp);
await qa.shot(page, "QA-S-112-sheet");
await page.getByTestId("columns-menu").click();
await page.getByTestId("wrap-text").click();
await page.keyboard.press("Escape");

// 4. Excel export of the regenerated run
const run2 = await regenerate(who, boq.id);
const job = await qa.must(who, "POST", `/runs/${run2.id}/exports`, { format: "xlsx", profile: "working" });
let exportId = null;
for (let i = 0; i < 300 && !exportId; i++) { const j = await qa.must(who, "GET", `/jobs/${job.id}`); if (j.status === "failed") break; exportId = j.output?.exportId ?? null; if (!exportId) await qa.sleep(1000); }
const dl = await qa.call(who, "GET", `/exports/${exportId}/download`);
const file = path.join(os.tmpdir(), `qa-s-112-${qa.RUN}.xlsx`);
const bin = await fetch(dl.headers.get("location"));
await writeFile(file, Buffer.from(await bin.arrayBuffer()));
const py = spawnSync(path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe"), ["-I", "-c", `
import json, sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1], read_only=True)
out = []
for ws in wb.worksheets:
    for row in ws.iter_rows(values_only=True):
        for v in row:
            if isinstance(v, str) and ("QA-long" in v or "Čačak" in v or "Cell A" in v or "Row1 A" in v):
                out.append([ws.title, len(v), v[:400]])
print(json.dumps(out))
`, file], { encoding: "utf8" });
const cells = JSON.parse(py.stdout || "[]");
t.ok(cells.some(([, , v]) => v === SR), "the export keeps the Serbian/Cyrillic/emoji/HTML text exactly", cells.filter(([, , v]) => v.includes("Čačak")).map(([s, n]) => [s, n]));
t.ok(cells.some(([, n, v]) => v.startsWith("QA-long") && n === 10_000), "the export has the 10,000-character description whole", cells.filter(([, , v]) => v.startsWith("QA-long")).map(([s, n]) => [s, n]));
t.ok(cells.some(([, , v]) => v.startsWith("Cell A")), "the export keeps the pasted cells in one description");

// 5. the public share page
const share = await qa.call(who, "POST", `/boqs/${boq.id}/share-links`, { mode: "pinned", revisionId: (await qa.must(who, "GET", `/boqs/${boq.id}`)).currentRevision.id, include: { lineDetail: true, viewer: false } });
t.ok(share.status === 201, "a share link is made", { status: share.status, code: share.body?.code });
if (share.status === 201) {
  const anon = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const sp = await anon.newPage();
  const errs = [];
  sp.on("pageerror", (e) => errs.push(String(e)));
  await sp.goto(share.body.url.replace(/^https?:\/\/[^/]+/, qa.APP));
  await sp.waitForTimeout(4000);
  await sp.getByText("Ђурђевдан", { exact: false }).first().scrollIntoViewIfNeeded().catch(() => {});
  const body = await sp.locator("body").innerText();
  const inj = await sp.evaluate(() => ({ xss: window.__qa_xss ?? null, img: document.querySelectorAll('img[src="x"]').length }));
  t.ok(body.includes(SR.slice(0, 60)) && body.includes("<b>bold</b>"), "the share page shows the text exactly, HTML as text", body.includes("Čačak"));
  t.ok(!inj.xss && inj.img === 0 && errs.length === 0, "the share page renders no HTML from the text", { inj, errs });
  await qa.shot(sp, "QA-S-112-share");
}
await qa.evidence("QA-S-112-text", { apiOver: over.status, stored: { long: o1?.description?.length, cells: o2?.description, rows: o4?.description, sr: o3?.description === SR }, excelCells: cells.map(([s, n, v]) => [s, n, v.slice(0, 60)]) });
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
