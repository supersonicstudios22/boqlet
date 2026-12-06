// QA-S-096 · Classification: import a code list, order "As listed", units, item texts (library_editor, UI Playwright).
// Also CLAUDE.md rule 6: the same BoQ generated with two code lists (and with none) has the same quantities line by line.
// Code lists are made-up rows from QA-S-LIB-common.mjs (makeCodeListFiles), never licensed content (rule 8).
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-096");
const { chromium } = lib.pw();
const files = await lib.makeCodeListFiles(path.join(os.tmpdir(), `qa-lib-096-${qa.RUN}`));
const f = await lib.libOrg("lib-096", "QA LIB 096", { people: ["libed"] });
const project = await qa.createProject(f.owner, f.org.id, "P-lib 096");
await lib.addToProject(f.owner, project.id, f.libed, "lead");
const modelP = lib.modelWith(f.owner, project.id, "S05", "Duplex 096");

const { preset: cls } = await lib.createPreset(f.libed, f.org.id, { kind: "classification", name: "QA 096 made-up items", start: { mode: "empty" } });
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.libed);
const page = await ctx.newPage();
await page.goto(`${qa.APP}/${f.org.slug}/library/classification/${cls.id}`);
await page.getByTestId("classification-editor").waitFor({ timeout: 30_000 });
await page.getByTestId("class-tab-codes").click();
// An empty list opens on the import panel; otherwise "Import" opens it.
await page.waitForTimeout(1000);
if (await page.getByTestId("code-import").count()) await page.getByTestId("code-import").click();
await page.getByTestId("code-import-panel").first().waitFor();

// 1. The .xlsm is refused.
await page.getByTestId("code-import-file").setInputFiles(files.xlsm);
const xlsmErr = await page.getByTestId("code-import-error").waitFor({ timeout: 15_000 }).then(() => page.getByTestId("code-import-error").innerText(), () => "");
t.ok(/macro/i.test(xlsmErr), "096: a macro workbook (.xlsm) is refused with a message", xlsmErr);
const xlsmApi = await lib.readCodeListFile(f.libed, files.xlsm);
t.ok(xlsmApi.status === 400 && lib.code(xlsmApi) === "invalid_file", "096: readCodeListFile answers 400 invalid_file for .xlsm", { status: xlsmApi.status, code: lib.code(xlsmApi) });
// The .xlsx: columns guessed, built, applied.
await page.getByTestId("code-import-file").setInputFiles(files.xlsx);
await page.getByTestId("code-import-result").waitFor({ timeout: 30_000 });
const cols = {};
for (const role of ["code", "title", "description", "unit"]) cols[role] = await page.getByTestId(`code-import-col-${role}`).inputValue().catch(() => null);
const result = await page.getByTestId("code-import-result").innerText();
await qa.shot(page, "QA-S-096-import-mapping", { fullPage: true });
t.ok(cols.code !== "" && cols.title !== "" && cols.description !== "" && cols.unit !== "", "096: the columns are guessed (code, title, item text, unit)", cols);
// If the "Item text" column was not guessed, choose it by hand so the rest of the scenario still runs.
if (cols.description === "") { await page.getByTestId("code-import-col-description").selectOption("2"); await page.waitForTimeout(2000); }
t.ok(/skipped/i.test(result), "096: the second row of a two-row description is counted as skipped", result.replace(/\s+/g, " ").slice(0, 300));
await page.getByTestId("code-import-apply").click();
await page.waitForTimeout(3500);
let d = await lib.draftOf(f.libed, cls.id);
const codes = d.doc.codeList.codes;
const order = codes.map((c) => c.code);
t.ok(codes.length === 11, "096: 11 codes read", order);
t.ok(order.indexOf("QA.2.9") < order.indexOf("QA.2.10") && order.indexOf("QA.0") === order.length - 1, "096: codes kept in the file's order (2.9 before 2.10, QA.0 last)", order);
const c3 = codes.find((c) => c.code === "QA.3");
t.ok(c3?.description === "Opening item: first row of the text", "096: a two-row description keeps its first row", c3?.description);
t.ok(codes.find((c) => c.code === "QA.1")?.unit === "m2" && codes.find((c) => c.code === "QA.2.9")?.unit === "m", "096: the unit column is read as registry units", codes.filter((c) => c.unit).map((c) => `${c.code}:${c.unit}`));
// The CSV reads the same.
const csv = await lib.readCodeListFile(f.libed, files.csv);
t.ok(csv.status === 200 && csv.body.sheets[0].rows.length === 13, "096: the CSV reads (13 rows incl. header)", csv.status);

// 2. Order "As listed" in the editor; 3. a code's unit.
await page.reload();
await page.getByTestId("classification-editor").waitFor({ timeout: 30_000 });
await page.getByTestId("class-tab-codes").click();
await page.getByTestId("about-list").locator("summary").click();
await page.getByTestId("code-list-order").selectOption("list");
const unitInput = page.locator("[data-testid=code-row][data-code='QA.1'] [data-testid=code-unit]");
if (await unitInput.count()) { await unitInput.selectOption("m3"); await unitInput.blur(); }
await page.waitForTimeout(3500);
await qa.shot(page, "QA-S-096-codes-tab", { fullPage: false });
d = await lib.draftOf(f.libed, cls.id);
t.ok(d.doc.codeList.order === "list", "096: order \"As listed\" saved", d.doc.codeList.order);
t.ok(d.doc.codeList.codes.find((c) => c.code === "QA.1")?.unit === "m3", "096: a code's unit edited in the code table (QA.1 m3, walls measured in m2)", d.doc.codeList.codes.find((c) => c.code === "QA.1")?.unit);

// Map rules: which item each line gets (API, as the Lines tab writes them).
const map = (rules) => rules.map(([ruleId, code], i) => ({ id: `r${i}`, match: { ruleId }, code }));
const mapA = map([["walls", "QA.1"], ["slabs", "QA.2.10"], ["slab-concrete", "QA.2.9"], ["windows", "QA.3"], ["doors", "QA.3"], ["roofs", "QA.4"], ["prelims-site-setup", "QA.0"], ["prelims-scaffolding", "QA.0"]]);
let r = await lib.saveDraft(f.libed, cls.id, { ...d.doc, map: { ...d.doc.map, rules: mapA } }, d.etag);
t.ok(r.status === 200, "096: map rules saved", { status: r.status, problems: r.body?.problems });
const pubA = await lib.publish(f.libed, cls.id, "list A, as listed");
t.ok(pubA.status === 200 && pubA.body.problems.length === 0, "096: classification A published", { status: pubA.status, problems: pubA.body?.problems, code: lib.code(pubA) });
// Classification B: same codes, other mapping, code order, other units.
const { preset: clsB, draft: dB } = await lib.createPreset(f.libed, f.org.id, { kind: "classification", name: "QA 096 other items", start: { mode: "copy", fromVersionId: pubA.body.id } });
const docB = { ...dB.doc, codeList: { ...dB.doc.codeList, order: undefined, codes: dB.doc.codeList.codes.map((c) => ({ ...c, unit: c.code === "QA.1" ? "m" : c.unit })) }, map: { ...dB.doc.map, rules: map([["walls", "QA.7"], ["slabs", "QA.7"], ["windows", "QA.5"], ["site-setup", "QA.6"]]) } };
delete docB.codeList.order;
r = await lib.saveDraft(f.libed, clsB.id, docB, dB.etag);
const pubB = await lib.publish(f.libed, clsB.id, "list B");
t.ok(pubB.status === 200, "096: classification B published", { status: pubB.status, code: lib.code(pubB), problems: pubB.body?.problems });

// Rule 6: three runs of the same model and rule set: no classification, A, B.
const { model, version } = await modelP;
const runs = {};
for (const [k, ids] of [["none", []], ["A", [pubA.body.id]], ["B", [pubB.body.id]]]) {
  runs[k] = await lib.boqRun(f.libed, project, model, version, `BoQ ${k}`, { classificationVersionIds: ids });
  t.ok(runs[k].run.status !== "failed" && runs[k].lines.length > 0, `096: run with classification ${k} succeeded`, { status: runs[k].run.status, lines: runs[k].lines.length });
}
const keyOf = (l) => `${l.ruleId ?? l.rule ?? ""}|${l.key ?? l.lineKey ?? ""}`;
const qtyOf = (l) => [l.quantity, l.unit];
const diffs = [];
for (const other of ["A", "B"]) {
  const base = new Map(runs.none.lines.map((l) => [keyOf(l), qtyOf(l)]));
  const cmp = new Map(runs[other].lines.map((l) => [keyOf(l), qtyOf(l)]));
  for (const [k, v] of base) { const w = cmp.get(k); if (!w || w[0] !== v[0] || w[1] !== v[1]) diffs.push({ other, key: k, none: v, with: w ?? null }); }
  for (const k of cmp.keys()) if (!base.has(k)) diffs.push({ other, key: k, none: null, with: cmp.get(k) });
}
const sum = (ls) => ls.reduce((s, l) => s + (typeof l.quantity === "number" ? l.quantity : 0), 0);
await qa.evidence("QA-S-096-rule6", { lines: { none: runs.none.lines.length, A: runs.A.lines.length, B: runs.B.lines.length }, totals: { none: sum(runs.none.lines), A: sum(runs.A.lines), B: sum(runs.B.lines) }, diffs: diffs.slice(0, 50), sampleLine: runs.A.lines.find((l) => (l.ruleId ?? "") === "walls") ?? runs.A.lines[0] });
t.ok(diffs.length === 0 && runs.none.lines.length === runs.A.lines.length && runs.A.lines.length === runs.B.lines.length, "096: classification never changes a number: every line's quantity and unit equal across no list, A and B (rule 6)", { diffs: diffs.length, first: diffs[0] });
// Codes, item texts, unit shown and order.
const wallA = runs.A.lines.find((l) => (l.ruleId ?? "") === "walls");
const wallJson = JSON.stringify(wallA ?? {});
t.ok(/QA\.1/.test(wallJson), "096: wall lines carry code QA.1", wallJson.slice(0, 300));
t.ok(wallA?.unit === "m2", "096: the code's unit (m3) is not used to measure: walls stay m2", wallA?.unit);
t.ok(/Wall .*mm thick/.test(wallJson), "096: the item text is filled from the line (Wall {type_name}, {thickness*1000} mm thick)", (wallJson.match(/Wall [^"]*mm thick/) ?? [])[0]);
// "As listed" (review E-21): each code on a line carries its place in the list (`path[].order`), which the sheet
// groups by; QA.0 is listed last, so it sorts after QA.4 although its code sorts first. B (code order) carries none.
const leafOf = (l) => { const c = Object.values(l.codes ?? {})[0]; return c ? (c.path ?? []).at(-1) : null; };
const orderOf = (ls, code) => ls.map(leafOf).find((p) => p?.code === code)?.order;
const o0 = orderOf(runs.A.lines, "QA.0"), o4 = orderOf(runs.A.lines, "QA.4"), o1 = orderOf(runs.A.lines, "QA.1");
await qa.evidence("QA-S-096-as-listed", { A: runs.A.lines.map((l) => [l.ruleId, leafOf(l)]).filter((x) => x[1]), B: runs.B.lines.map((l) => [l.ruleId, leafOf(l)]).filter((x) => x[1]).slice(0, 5) });
t.ok(typeof o0 === "number" && typeof o4 === "number" && o1 < o4 && o4 < o0, "096: \"As listed\" gives each code its place in the list (QA.1 < QA.4 < QA.0, the file's order)", { QA1: o1, QA4: o4, QA0: o0 });
t.ok(runs.B.lines.map(leafOf).filter(Boolean).every((p) => p.order === undefined), "096: a list in code order carries no list place (codes sort by code)");
const o29 = orderOf(runs.A.lines, "QA.2.9"), o210 = orderOf(runs.A.lines, "QA.2.10");
t.ok(o29 === undefined || o210 === undefined || o29 < o210, "096: 2.9 before 2.10", { o29, o210 });
// The .xlsm upload answers 400 on purpose (its console line is expected): one such line is allowed.
const probs = ctx.qa.problems();
const expected400 = probs.filter((p) => /status of 400/.test(JSON.stringify(p)));
t.ok(probs.length - Math.min(expected400.length, 1) === 0, "096: editor screens without console errors or 5xx (the refused .xlsm's 400 aside)", probs.slice(0, 5));
await browser.close();
const res = t.done();
process.exit(res === "pass" ? 0 : 1);
