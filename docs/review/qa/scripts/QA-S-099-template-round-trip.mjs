// QA-S-099 · Excel template round trip for a preset (library_editor, API + UI Playwright).
// The classification is the made-up code list of QA-S-LIB-common.mjs (rule 8); the workbook is edited with openpyxl.
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-099");
const { chromium } = lib.pw();
const dir = path.join(os.tmpdir(), `qa-lib-099-${qa.RUN}`);
const files = await lib.makeCodeListFiles(dir);
const py = path.join(qa.ROOT, "engine", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const f = await lib.libOrg("lib-099", "QA LIB 099", { people: ["libed", "member"] });

// A classification with item texts and units (imported over the API).
const { preset: cls, draft: d0 } = await lib.createPreset(f.libed, f.org.id, { kind: "classification", name: "QA 099 items", start: { mode: "empty" } });
const rows = (await lib.readCodeListFile(f.libed, files.xlsx)).body.sheets[0].rows;
const built = await qa.must(f.libed, "POST", "/codelists/build", { rows, headerRow: 0, code: 0, title: 1, description: 2, unit: 3, hierarchy: "separator", separator: "." });
let r = await lib.saveDraft(f.libed, cls.id, { ...d0.doc, codeList: { ...d0.doc.codeList, codes: built.codes }, map: { ...d0.doc.map, rules: [{ id: "r0", match: { ruleId: "slabs" }, code: "QA.2" }] } }, d0.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "099: classification draft with item texts and units", r.body?.problems);
const pubV1 = await lib.publish(f.libed, cls.id, "v1");
await qa.call(f.libed, "PUT", `/presets/${cls.id}/draft`, { doc: pubV1.body.doc });

// 1. Download the template.
const dl = await qa.call(f.libed, "GET", `/presets/${cls.id}/template.xlsx`);
t.ok(dl.status === 302 && dl.headers.get("location"), "099: template.xlsx answers a redirect to a signed URL", dl.status);
const book = path.join(dir, "template.xlsx");
await writeFile(book, new Uint8Array(await (await fetch(dl.headers.get("location"))).arrayBuffer()));
const memberDl = await qa.call(f.member, "GET", `/presets/${cls.id}/template.xlsx`);
t.ok(memberDl.status === 302 || memberDl.status === 403, "099: a member may download (read) or is refused cleanly", memberDl.status);

// 2. Change two rows and add one; map walls.
const edit = (src, dst, mode) => spawnSync(py, ["-I", "-c", String.raw`
import sys, openpyxl
src, dst, mode = sys.argv[1], sys.argv[2], sys.argv[3]
wb = openpyxl.load_workbook(src)
ws = wb["Codes"]
head = [c.value for c in ws[1]]
ci, ti, ii = head.index("Code"), head.index("Short name"), head.index("Item text")
for row in ws.iter_rows(min_row=2):
    if row[ci].value == "QA.1": row[ii].value = "Wall {type_name}: changed by the QA template run"
    if row[ci].value == "QA.4": row[ti].value = "Roofs and canopies"
if mode == "good":
    new = [None] * len(head); new[ci] = "QA.8"; new[ti] = "Landscaping"; new[ii] = "Landscaping item"
    ws.append(new)
else:
    new = [None] * len(head); new[ci] = "QA.8"; new[ti] = None; ws.append(new)
    dup = [None] * len(head); dup[ci] = "QA.1"; dup[ti] = "Duplicate walls"; ws.append(dup)
lines = wb["Codes per line"]
lh = [c.value for c in lines[1]]
for row in lines.iter_rows(min_row=2):
    if row[0].value == "walls": row[lh.index("Code")].value = "QA.1" if mode == "good" else "ZZ.99"
wb.save(dst)
`, src, dst, mode], { encoding: "utf8" });
const good = path.join(dir, "template-good.xlsx"), bad = path.join(dir, "template-bad.xlsx");
let e1 = edit(book, good, "good"), e2 = edit(book, bad, "bad");
t.ok(e1.status === 0 && e2.status === 0, "099: workbooks edited", (e1.stderr || e2.stderr || "").slice(0, 300));
async function importFile(who, file) {
  const form = new FormData();
  form.append("file", new Blob([await readFile(file)]), path.basename(file));
  const res = await fetch(`${qa.API}/presets/${cls.id}/template-import`, { method: "POST", headers: { Origin: qa.APP, Cookie: who.cookie }, body: form });
  const text = await res.text(); let body = text; try { body = JSON.parse(text); } catch { /* */ }
  return { status: res.status, body };
}
const before = await lib.draftOf(f.libed, cls.id);
const imp = await importFile(f.libed, good);
await qa.evidence("QA-S-099-import-good", { status: imp.status, changes: imp.body?.changes, problems: imp.body?.problems });
t.ok(imp.status === 200 && imp.body.problems.length === 0, "099: the import returns a proposed draft without problems", { status: imp.status, problems: imp.body?.problems });
const what = (imp.body?.changes ?? []).map((c) => c.what);
t.ok(what.includes("item_text") && what.includes("code") && what.includes("code_mapping"), "099: the changes list the item text, the codes and the mapping", imp.body?.changes?.map((c) => `${c.what}: ${c.summary}`));
const after = await lib.draftOf(f.libed, cls.id);
t.ok(after.etag === before.etag, "099: the import saves nothing", { before: before.etag, after: after.etag });
const proposed = imp.body?.doc;
const pc = proposed?.codeList?.codes ?? [];
t.ok(pc.find((c) => c.code === "QA.8")?.title === "Landscaping" && /changed by the QA/.test(pc.find((c) => c.code === "QA.1")?.description ?? ""), "099: the proposed draft has the new code and the changed item text");
const lostUnits = built.codes.filter((c) => c.unit && pc.find((p) => p.code === c.code)?.unit !== c.unit).map((c) => c.code);
t.ok(lostUnits.length === 0, "099: the round trip keeps the codes' units (D-38)", { lostUnits });
const lostMap = !(proposed?.map?.rules ?? []).some((m) => JSON.stringify(m.match).includes("slabs") && m.code === "QA.2");
t.ok(!lostMap, "099: the round trip keeps the existing mapping (slabs → QA.2)", proposed?.map?.rules);
// 3. A file with errors.
const impBad = await importFile(f.libed, bad);
await qa.evidence("QA-S-099-import-bad", { status: impBad.status, problems: impBad.body?.problems });
const pm = (impBad.body?.problems ?? []).map((p) => p.message).join(" | ");
t.ok(impBad.status === 200 && /QA\.1/.test(pm) && /ZZ\.99/.test(pm), "099: a duplicate code and an unknown code are listed as problems", { status: impBad.status, problems: pm });
const noTitle = (impBad.body?.doc?.codeList?.codes ?? []).find((c) => c.code === "QA.8");
t.ok(/QA\.8/.test(pm) || !noTitle, "099: a code without a short name is listed as a problem (a code needs a title)", { problems: pm, proposedQA8: noTitle });
const notXlsx = path.join(dir, "not.xlsx");
await writeFile(notXlsx, "this is not a workbook");
const impJunk = await importFile(f.libed, notXlsx);
t.ok(impJunk.status === 400, "099: a file that is not a workbook is refused 400", { status: impJunk.status, code: lib.code(impJunk) });
// A workbook with a VBA project (macros) under an .xlsx name: refused by content (xlsx_guard, "an .xlsm by any name").
const macroBook = path.join(dir, "macro-inside.xlsx");
const zip = spawnSync(py, ["-I", "-c", "import sys, shutil, zipfile; shutil.copy(sys.argv[1], sys.argv[2]); z = zipfile.ZipFile(sys.argv[2], 'a'); z.writestr('xl/vbaProject.bin', b'not really vba'); z.close()", good, macroBook], { encoding: "utf8" });
const impMacro = await importFile(f.libed, macroBook);
t.ok(zip.status === 0 && impMacro.status === 400 && /macro/i.test(JSON.stringify(impMacro.body)), "099: a workbook with a VBA project is refused 400 (by content, whatever its name)", { status: impMacro.status, code: lib.code(impMacro), msg: impMacro.body?.message });
const impXlsm = await importFile(f.libed, files.xlsm);
t.ok(impXlsm.status === 200 || impXlsm.status === 400, "099: an .xlsm name without macros is answered cleanly", { status: impXlsm.status, code: lib.code(impXlsm) });
const impMember = await importFile(f.member, good);
t.ok(impMember.status === 403, "099: a member can't import a template", impMember.status);

// 4. Apply in the UI: the draft is saved.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.libed);
const page = await ctx.newPage();
await page.goto(`${qa.APP}/${f.org.slug}/library/classification/${cls.id}`);
await page.getByTestId("preset-page").waitFor({ timeout: 30_000 });
await page.waitForTimeout(1000);
const upload = page.getByTestId("template-file");
t.ok(await upload.count(), "099: the editor offers the template upload");
await upload.setInputFiles(good);
await page.getByTestId("template-review").waitFor({ timeout: 30_000 });
const changesUi = await page.getByTestId("template-change").count();
await qa.shot(page, "QA-S-099-template-review");
t.ok(changesUi >= 3, "099: the review dialog lists the changes", changesUi);
await page.getByTestId("template-apply").click();
await page.waitForTimeout(3500);
const applied = await lib.draftOf(f.libed, cls.id);
t.ok(applied.etag !== before.etag && applied.doc.codeList.codes.some((c) => c.code === "QA.8"), "099: applying saves the draft", { etag: applied.etag });
t.ok(applied.problems.length === 0, "099: the applied draft checks clean", applied.problems);
t.ok(ctx.qa.problems().length === 0, "099: screens without console errors or 5xx", ctx.qa.problems().slice(0, 5));
await browser.close();
const res = t.done();
process.exit(res === "pass" ? 0 : 1);
