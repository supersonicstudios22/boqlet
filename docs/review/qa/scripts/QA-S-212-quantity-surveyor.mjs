// QA-S-212 · Persona: the quantity surveyor (org library_editor, project estimator, Team plan). Through the UI:
// drops S05 + S06 on a project (federation, S06 parses meanwhile), patches "As modelled" with two tuned answers,
// imports a made-up code list (never licensed content) into a classification and maps items, a company dictionary
// with Dutch and Serbian terms, publishes all three; a federated BoQ with them; answers questions (bulk too),
// promotes a name answer; edits a line and adds a preliminaries line; saves A; uploads S05 again as v2; reads the
// Changes; saves B; traces a line to its GlobalIds (detail, viewer, the workbook's Calculation sheet) and checks them
// against the IFC with IfcOpenShell; switches the classification off and compares quantities (BR-02).
//
// PER_STATE=<file.json> keeps the made org between development runs (skips the done phases); unset = a fresh run.
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import * as qa from "./lib/qa.mjs";
import * as per from "./QA-S-PER-lib.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-212");
const time = per.timer();
const STATE = process.env.PER_STATE;
let st = STATE && existsSync(STATE) ? JSON.parse(await readFile(STATE, "utf8")) : {};
const save = async () => { if (STATE) await writeFile(STATE, JSON.stringify(st, null, 2)); };
const stop = (phase) => { if (process.env.PER_STOP === phase) { console.log(`stopped after ${phase}`); process.exit(0); } };

// ------------------------------------------------------------------ 0. the firm (prerequisites, by the API)
if (!st.org) {
  const owner = await qa.person("per-qs-owner", "Olga Owner");
  const org = await qa.createOrg(owner, `QS Firm ${qa.RUN}`, "qa-per-qs");
  await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  await qa.setPlan(org.id, "team");
  const project = await qa.createProject(owner, org.id, "Duplex federated – QS");
  const qs = await prj.member(owner, org.id, "per-qs", "library_editor", [{ projectId: project.id, role: "estimator" }], "Quinn Surveyor");
  st = { org, project, owner: { email: owner.email, id: owner.id }, qs: { email: qs.email, id: qs.id } };
  await save();
}
const owner = { ...st.owner, ...(await qa.signIn(st.owner.email)) };
const qs = { ...st.qs, ...(await qa.signIn(st.qs.email)) };
const { org, project } = st;
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, qs);
const page = await ctx.newPage();
const P = `${qa.APP}/${org.slug}/projects/${project.id}`;

// ------------------------------------------------------------------ 1. drop S05 and S06 together (a federated set)
if (!st.uploaded) {
  await time.step("choose S05 + S06 on the Models drop zone", async () => {
    await page.goto(`${P}/models`);
    await page.getByTestId("model-drop-zone").waitFor({ timeout: 30_000 });
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("model-drop-choose").click();
    await (await chooser).setFiles([qa.samplePath("S05"), qa.samplePath("S06")]);
    await per.until(async () => (await qa.must(qs, "GET", `/projects/${project.id}/models`)).length === 2, 120_000, 1000, "two models");
    // the browser keeps uploading S06 (17.9 MB): wait until both versions left awaiting_upload
    await per.until(async () => {
      const ms = await qa.must(qs, "GET", `/projects/${project.id}/models`);
      const vs = await Promise.all(ms.map((m) => qa.must(qs, "GET", `/models/${m.id}/versions`)));
      return vs.every((v) => v[0] && v[0].status !== "awaiting_upload");
    }, 300_000, 2000, "both uploads to complete");
  });
  const ms = await qa.must(qs, "GET", `/projects/${project.id}/models`);
  st.models = Object.fromEntries(ms.map((m) => [/mep/i.test(m.name) ? "S06" : "S05", { id: m.id, name: m.name, discipline: m.discipline }]));
  st.uploaded = true;
  await save();
}
stop("upload");

// ------------------------------------------------------------------ 2. the library: a rule-set patch with two tuned answers
async function newPreset(kind, name, mode, sourceLabel) {
  await page.goto(`${qa.APP}/${org.slug}/library/${kind}/new`);
  await page.getByTestId("create-preset").waitFor({ timeout: 30_000 });
  if (await page.getByTestId("licence-ok").count()) await page.getByTestId("licence-ok").click();
  await page.getByTestId("preset-name-input").fill(name);
  if (mode) await page.getByTestId(`start-${mode}`).check();
  if (sourceLabel) {
    const src = page.getByTestId("preset-source");
    await src.waitFor({ timeout: 10_000 });
    const opts = await src.locator("option").allInnerTexts();
    const pick = opts.find((o) => sourceLabel.test(o));
    await src.selectOption({ label: pick });
  }
  await page.getByTestId("create-preset-submit").click();
  await page.waitForURL(new RegExp(`/library/${kind}/[0-9a-f-]{36}`), { timeout: 30_000 });
  await page.getByTestId("preset-page").waitFor({ timeout: 30_000 });
  return page.url().match(/\/([0-9a-f-]{36})/)[1];
}
if (!st.ruleSet) {
  await time.step("rule set: new patch of As modelled", async () => {
    st.ruleSet = { id: await newPreset("rule_set", "QS rules", "patch", /As modelled/) };
    await per.dump(page, "rule set editor");
    await qa.shot(page, "QA-S-212-rule-set-new");
  });
  await save();
}
stop("ruleset-new");
async function publish(note) {
  await page.getByTestId("publish-open").click();
  await page.getByTestId("publish-dialog").waitFor({ timeout: 15_000 });
  await page.getByTestId("publish-note").fill(note);
  await page.getByTestId("publish-confirm").click();
  await page.getByTestId("publish-dialog").waitFor({ state: "hidden", timeout: 30_000 });
}
if (!st.ruleSet.published) {
  await time.step("rule set: tick blinding and hardcore, publish", async () => {
    await page.goto(`${qa.APP}/${org.slug}/library/rule_set/${st.ruleSet.id}?mode=guided`);
    await page.getByTestId("measure-step").waitFor({ timeout: 30_000 });
    for (const label of ["Blinding under footings", "Hardcore under ground slabs"]) {
      const box = page.getByRole("checkbox", { name: new RegExp(label) });
      await box.check();
      await qa.sleep(1500); // the draft saves on each answer
    }
    await page.getByText(/Draft, saved/).waitFor({ timeout: 15_000 }).catch(() => {});
    const draft = await lib.draftOf(qs, st.ruleSet.id);
    const doc = JSON.stringify(draft?.doc ?? draft);
    t.ok(/blinding/i.test(doc) && /hardcore/i.test(doc), "the patch draft stores the two tuned answers", doc.slice(0, 300));
    await qa.shot(page, "QA-S-212-rule-set-tuned");
    await publish("QS: blinding and hardcore measured");
  });
  const p = await qa.must(qs, "GET", `/presets/${st.ruleSet.id}`);
  st.ruleSet.published = p.latestPublishedVersion?.id;
  t.ok(st.ruleSet.published, "the rule set is published (version 1)", p.latestPublishedVersion?.number);
  await save();
}
stop("ruleset");

// ------------------------------------------------------------------ 3. own classification: a made-up code list, items mapped
const codeFiles = await lib.makeCodeListFiles(path.join(qa.SCREENSHOTS, "QA-S-212-codes"));
if (!st.cls) {
  await time.step("classification: new, import the code list file", async () => {
    st.cls = { id: await newPreset("classification", "QS codes", "empty") };
    await page.getByTestId("classification-editor").waitFor({ timeout: 30_000 });
    await page.getByTestId("class-tab-codes").click();
    if (await page.getByTestId("code-import").count()) await page.getByTestId("code-import").click();
    await page.getByTestId("code-import-panel").first().waitFor({ timeout: 15_000 });
    await page.getByTestId("code-import-file").setInputFiles(codeFiles.xlsx);
    await page.getByTestId("code-import-result").waitFor({ timeout: 30_000 });
    const cols = {};
    for (const role of ["code", "title", "description", "unit"]) cols[role] = await page.getByTestId(`code-import-col-${role}`).inputValue().catch(() => null);
    st.cls.cols = cols; // LIB-5: "Item text" isn't recognised as the description column; pick it as a person would
    if (cols.description === "") { await page.getByTestId("code-import-col-description").selectOption("2"); await qa.sleep(1500); }
    await qa.shot(page, "QA-S-212-code-import");
    await page.getByTestId("code-import-apply").click();
    await qa.sleep(2500);
    await per.dump(page, "classification after import");
    await qa.shot(page, "QA-S-212-codes");
  });
  await save();
}
stop("cls-import");
if (!st.cls.published) {
  await time.step("classification: map items (Codes per line: Suggest, accept), publish", async () => {
    await page.goto(`${qa.APP}/${org.slug}/library/classification/${st.cls.id}?mode=guided`);
    await page.getByTestId("classification-editor").waitFor({ timeout: 30_000 });
    await page.getByTestId("class-tab-lines").click();
    await page.getByTestId("class-table").waitFor({ timeout: 15_000 });
    const rsSel = page.getByTestId("class-rule-set");
    const opts = await rsSel.locator("option").allInnerTexts();
    if (opts.some((o) => /QS rules/.test(o))) await rsSel.selectOption({ label: opts.find((o) => /QS rules/.test(o)) });
    await page.getByTestId("class-suggest").click();
    await page.getByTestId("class-accept-all").waitFor({ timeout: 30_000 }).catch(() => {});
    const nSug = await page.getByTestId("class-accept-all").count();
    if (nSug) await page.getByTestId("class-accept-all").click();
    await qa.sleep(2500);
    const coded = (await page.getByTestId("class-table").innerText()).match(/(\d+) of (\d+)/)?.[0];
    st.cls.coded = coded;
    t.ok(nSug > 0, "Suggest codes offers codes from the imported list, accepted all at once", coded);
    await qa.shot(page, "QA-S-212-codes-per-line", { fullPage: true });
    const draft = await lib.draftOf(qs, st.cls.id);
    const doc = JSON.stringify(draft?.doc ?? {});
    t.ok(/QA\.1/.test(doc) && /QA\.2/.test(doc), "the draft maps line kinds to the made-up codes (walls → QA.1, slabs → QA.2…)", doc.slice(0, 200));
    t.ok(!/Uniclass|MasterFormat|OmniClass|DIN 276/i.test(doc), "only made-up codes in the classification (CLAUDE.md rule 8)");
    await publish("QS: own made-up item list");
  });
  st.cls.published = (await qa.must(qs, "GET", `/presets/${st.cls.id}`)).latestPublishedVersion?.id;
  t.ok(st.cls.published, "the classification is published");
  await save();
}
stop("cls");

// ------------------------------------------------------------------ 4. a company dictionary with Dutch and Serbian terms
if (!st.dict) {
  await time.step("dictionary: new", async () => {
    st.dict = { id: await newPreset("dictionary", "QS names (NL, SR)", "empty") };
    await page.getByTestId("dictionary-editor").waitFor({ timeout: 30_000 });
    await per.dump(page, "dictionary");
    await qa.shot(page, "QA-S-212-dictionary-new", { fullPage: true });
  });
  await save();
}
stop("dict-new");
const PY = path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe");
const NAMES = [
  ["Baksteen", "exact", "material", "masonry.brick"],              // nl
  ["Kalkzandsteen", "exact", "material", "masonry.block"],         // nl
  ["Gipsplaat", "contains", "material", "board.plasterboard"],     // nl
  ["Opeka|Цигла", "exact", "material", "masonry.brick"],           // sr, Latin and Cyrillic spellings
  ["Beton|Бетон", "exact", "material", "concrete"],                // sr
  ["Gips-karton ploča|Гипс-картон плоча", "contains", "material", "board.plasterboard"], // sr
];
if (!st.dict.filled) {
  await time.step("dictionary: Download as Excel, add NL and SR names, Upload from Excel", async () => {
    await page.goto(`${qa.APP}/${org.slug}/library/dictionary/${st.dict.id}?mode=guided`);
    await page.getByTestId("template-download").waitFor({ timeout: 30_000 });
    const dl = page.waitForEvent("download");
    await page.getByTestId("template-download").click();
    const file = path.join(qa.SCREENSHOTS, "QA-S-212-names.xlsx");
    await (await dl).saveAs(file);
    const r = spawnSync(PY, ["-I", "-c", `
import openpyxl, sys, json
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb["Names"]
for i, (n, m, f, t) in enumerate(json.loads(sys.argv[2])):
    ws.cell(row=2 + i, column=2, value=n); ws.cell(row=2 + i, column=3, value=m); ws.cell(row=2 + i, column=4, value=f); ws.cell(row=2 + i, column=5, value=t)
wb.save(sys.argv[1])`, file, JSON.stringify(NAMES)], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId("template-upload").click();
    await (await chooser).setFiles(file);
    await page.getByTestId("template-review").waitFor({ timeout: 30_000 });
    const review = (await page.getByTestId("template-review").innerText()).replace(/\s+/g, " ");
    const refused = await page.getByTestId("template-problem").count();
    await qa.shot(page, "QA-S-212-names-upload");
    st.dict.templateReview = review.slice(0, 600);
    t.ok(refused === 0, "new names added in the dictionary's Excel (Entry left empty, as its Read me says) are read (PER-2)", review.slice(0, 260));
    t.ok(/'Opeka' means|'Opeka', 'Цигла'|Opeka.*Цигла.*two spellings/.test(review) || !/'Opeka\|Цигла'/.test(review), "\"Opeka|Цигла\" is read as two spellings, as the Read me says (\"separate them with |\") (PER-3)", review.match(/'Opeka[^']*'/)?.[0]);
    if (refused === 0) {
      await page.getByTestId("template-apply").click();
    } else {
      // a person falls back to the editor: "Names it explains" → "+ New name", one per name
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.getByTestId("dict-tab-entries").click();
      for (const [names, kind, , term] of NAMES) {
        await page.getByRole("button", { name: "+ New name" }).click();
        const values = page.getByTestId("entry-values");
        await values.waitFor({ timeout: 10_000 });
        if (kind !== "exact") await page.locator("select").filter({ has: page.locator('option[value="contains"]') }).first().selectOption(kind);
        for (const n of names.split("|")) { await values.fill(n); await values.press("Enter"); }
        await page.getByTestId("entry-term").fill(term);
        await page.getByTestId("entry-term").press("Tab");
        await qa.sleep(600);
      }
    }
    await qa.sleep(2500);
    const draft = await lib.draftOf(qs, st.dict.id);
    const entries = draft?.doc?.entries ?? [];
    t.ok(entries.length === NAMES.length && entries.every((e) => e.source), "the draft holds the six Dutch and Serbian names", entries.map((e) => `${JSON.stringify(e.match)}→${e.term}`));
    await qa.shot(page, "QA-S-212-names-entries");
    st.dict.filled = entries.length;
  });
  await save();
}
stop("dict-upload");
if (!st.dict.published) {
  await time.step("dictionary: publish", async () => {
    await page.goto(`${qa.APP}/${org.slug}/library/dictionary/${st.dict.id}?mode=guided`);
    await page.getByTestId("publish-open").waitFor({ timeout: 30_000 });
    await publish("QS: Dutch and Serbian names");
  });
  st.dict.published = (await qa.must(qs, "GET", `/presets/${st.dict.id}`)).latestPublishedVersion?.id;
  t.ok(st.dict.published, "the dictionary is published");
  await save();
}
stop("dict");

// ------------------------------------------------------------------ 5. a federated BoQ with the three presets
const B = () => `${P}/boqs/${st.boq.id}`;
async function waitNewRun(old, ms = 1_800_000) {
  await page.waitForFunction((o) => { const e = document.querySelector('[data-testid="current-run"]'); return e && e.getAttribute("data-run") !== o && ["complete", "needs_input", "failed"].includes(e.getAttribute("data-status")); }, old ?? null, { timeout: ms });
  return { id: await page.getByTestId("current-run").getAttribute("data-run"), status: await page.getByTestId("current-run").getAttribute("data-status") };
}
if (!st.boq) {
  await time.step("New BoQ: both models, QS rules, QS codes", async () => {
    await page.goto(`${P}/boqs`);
    await page.getByTestId("new-boq").click();
    const dlg = page.getByTestId("create-boq-dialog");
    await dlg.waitFor({ timeout: 15_000 });
    await page.getByTestId("boq-name").fill("Tender BoQ – federated");
    for (const m of Object.values(st.models)) { const c = page.getByTestId(`create-model-${m.name}`); if (!(await c.isChecked())) await c.check(); }
    const rs = dlg.locator("select").first();
    const opts = await rs.locator("option").allInnerTexts();
    await rs.selectOption({ label: opts.find((o) => /QS rules/.test(o)) });
    await dlg.getByLabel(/QS codes/).check();
    await qa.shot(page, "QA-S-212-new-boq");
    await page.getByTestId("create-boq-submit").click();
    await page.waitForURL(/\/boqs\/[0-9a-f-]{36}/, { timeout: 30_000 });
    st.boq = { id: page.url().match(/boqs\/([0-9a-f-]{36})/)[1] };
    await page.getByTestId("boq-header").waitFor({ timeout: 20_000 });
    await per.dump(page, "boq setup");
    await qa.shot(page, "QA-S-212-boq-setup", { fullPage: true });
  });
  await save();
}
stop("boq-new");
if (!st.run1) {
  await time.step("Setup: add the QS dictionary; Generate", async () => {
    await page.goto(`${B()}?tab=setup`);
    await page.getByTestId("generate").waitFor({ timeout: 30_000 });
    await page.locator('[data-testid="setup-tab"][aria-busy="false"]').waitFor({ timeout: 30_000 });
    await qa.sleep(2000);
    st.dictAdd = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const add = page.locator("select").filter({ has: page.locator("option", { hasText: "QS names (NL, SR)" }) }).first();
      const label = (await add.locator("option").allInnerTexts()).find((o) => /QS names/.test(o));
      await add.selectOption({ label });
      const ok = await per.until(async () => JSON.stringify((await qa.must(qs, "GET", `/boqs/${st.boq.id}`)).currentRevision?.inputs ?? {}).includes(st.dict.published) || null, 20_000, 1000, "the dictionary in the BoQ's inputs").then(() => true, () => false);
      const alert = (await page.getByTestId("setup-tab").locator('[role="alert"]').allInnerTexts().catch(() => [])).join(" | ");
      st.dictAdd.push({ attempt, ok, alert, selected: await add.inputValue().catch(() => null) });
      if (ok) break;
      await qa.shot(page, `QA-S-212-dictionary-add-${attempt}`, { fullPage: true });
      await page.reload();
      await page.locator('[data-testid="setup-tab"][aria-busy="false"]').waitFor({ timeout: 30_000 });
      await qa.sleep(2000);
    }
    console.log("dictionary add:", JSON.stringify(st.dictAdd));
    await qa.sleep(1500);
    const boq = await qa.must(qs, "GET", `/boqs/${st.boq.id}`);
    const inputs = JSON.stringify(boq.currentRevision?.inputs ?? boq);
    t.ok([st.ruleSet.published, st.cls.published, st.dict.published].every((v) => inputs.includes(v)), "the BoQ's inputs hold the three published presets", { rs: inputs.includes(st.ruleSet.published), cls: inputs.includes(st.cls.published), dict: inputs.includes(st.dict.published) });
    await page.getByTestId("generate").click();
    st.run1 = await waitNewRun(null);
    t.ok(st.run1.status !== "failed", "the federated run finishes", st.run1);
    await qa.shot(page, "QA-S-212-run1");
  });
  await save();
}
stop("run1");

// ------------------------------------------------------------------ 6. answers: one by one, in bulk; a decision promoted
if (!st.answered) {
  await time.step("Questions: thickness from geometry, volume as stated, two names in bulk", async () => {
    await page.goto(`${B()}?tab=questions`);
    await page.getByTestId("questions-tab").waitFor({ timeout: 30_000 });
    await qa.sleep(1500);
    const list = page.getByTestId("questions-list");
    const thick = list.getByTestId("question-row").filter({ hasText: /thick/ });
    if (await thick.count()) { await thick.first().getByText("Use the thickness measured from the geometry").click(); await qa.sleep(1500); }
    const vol = list.getByTestId("question-row").filter({ hasText: /volume/ });
    if (await vol.count()) { await vol.first().locator('input[type="radio"]:checked').click(); await qa.sleep(1500); }
    const infoSel = page.getByTestId("questions-info").getByTestId("question-select").first();
    if (!(await infoSel.isVisible().catch(() => false))) await page.locator("summary", { hasText: /For information/ }).first().click();
    const info = page.getByTestId("questions-info");
    const boxes = await info.getByTestId("question-select").all();
    for (const c of boxes) await c.check();
    t.ok(boxes.length === 2, "the two name questions ('Room', 'Roof MEP Space') can be selected together", boxes.length);
    const bulk = page.getByTestId("bulk-answer");
    await bulk.click();
    await bulk.pressSequentially("liv", { delay: 80 });
    const opt = page.locator("[role=listbox] li, [role=listbox] [role=option], [role=listbox] button").first();
    await opt.waitFor({ timeout: 10_000 }).catch(async (e) => { await qa.shot(page, "QA-S-212-bulk-fail"); throw e; });
    st.bulkTerm = (await opt.innerText()).trim();
    await opt.click();
    await page.getByTestId("bulk-apply").click();
    await qa.sleep(2500);
    await qa.shot(page, "QA-S-212-answered");
    const decisions = await qa.must(qs, "GET", `/projects/${project.id}/decisions`);
    const items = decisions.items ?? decisions;
    st.decisions = items.map((d) => ({ id: d.id, kind: d.kind, answer: d.answer, q: d.questionId }));
    t.ok(items.length >= 4, "four answers stored as the project's decisions (2 single, 2 in bulk)", items.map((d) => `${d.kind}:${JSON.stringify(d.answer).slice(0, 40)}`));
    await page.getByTestId("generate").click();
    st.run2 = await waitNewRun(st.run1.id);
    t.ok(st.run2.status === "complete", "Generate again: complete", st.run2);
  });
  st.answered = true;
  await save();
}
stop("answers");
if (!st.promoted) {
  await time.step("Decisions: promote the 'Room' name answer to the company dictionary", async () => {
    await page.goto(`${P}/decisions`);
    await page.getByTestId("decisions-table").waitFor({ timeout: 30_000 });
    const row = page.getByTestId("decision-row").filter({ hasText: /“Room”|'Room'|"Room"/ }).first();
    await row.getByTestId("decision-promote").click();
    await page.getByTestId("promote-dialog").waitFor({ timeout: 10_000 });
    const target = await page.getByTestId("promote-target").locator("option:checked").innerText();
    t.ok(/QS names/.test(target), "Promote offers the BoQ's company dictionary", target);
    await page.getByTestId("promote-confirm").click();
    await page.getByTestId("promote-dialog").waitFor({ state: "hidden", timeout: 30_000 });
    await qa.sleep(1500);
    const p = await qa.must(qs, "GET", `/presets/${st.dict.id}`);
    const v = await qa.must(qs, "GET", `/preset-versions/${p.latestPublishedVersion.id}`);
    const room = (v.doc?.entries ?? []).find((e) => JSON.stringify(e.match).includes("Room"));
    t.ok(p.latestPublishedVersion.number === 2 && room?.term === "space.living", "the dictionary's version 2 holds 'Room' → space.living", { number: p.latestPublishedVersion.number, room });
    st.dict.v2 = p.latestPublishedVersion.id;
    await qa.shot(page, "QA-S-212-promoted");
  });
  st.promoted = true;
  await save();
}
stop("promote");

// ------------------------------------------------------------------ 7. line edits, a preliminaries line, version A
const BRICK = "Exterior - Brick on Block";
if (!st.savedA) {
  if (!st.edited) await time.step("Sheet: edit a quantity (with reason), add a preliminaries line", async () => {
    await page.goto(`${B()}?tab=sheet`);
    await page.getByTestId("sheet-grid").waitFor({ timeout: 30_000 });
    const row = page.getByTestId("sheet-line").filter({ hasText: BRICK }).first();
    await row.scrollIntoViewIfNeeded();
    await row.locator('[data-column="quantity"]').dblclick();
    const ed = page.getByTestId("cell-editor");
    await ed.waitFor({ timeout: 10_000 });
    await ed.fill("270");
    await ed.press("Enter");
    await page.getByTestId("reason-dialog").waitFor({ timeout: 5000 });
    await page.getByTestId("reason-input").fill("Agreed with the architect: return walls added");
    await page.getByTestId("reason-confirm").click();
    await qa.sleep(2000);
    await page.getByTestId("add-line").click();
    const dlg = page.getByTestId("manual-line-dialog");
    await dlg.waitFor({ timeout: 10_000 });
    await page.getByTestId("manual-description").fill("Preliminaries: site office and welfare, 20 weeks");
    const unitOpts = await page.getByTestId("manual-unit").locator("option").allInnerTexts();
    const item = unitOpts.find((o) => /^item$|week/i.test(o.trim())) ?? unitOpts.find((o) => /nr/.test(o));
    await page.getByTestId("manual-unit").selectOption({ label: item });
    await page.getByTestId("manual-quantity").fill("1");
    await page.getByTestId("manual-save").click();
    await dlg.waitFor({ state: "hidden", timeout: 15_000 });
    await qa.sleep(2000);
    await qa.shot(page, "QA-S-212-edited");
    const manual = await qa.must(qs, "GET", `/boqs/${st.boq.id}/manual-items`);
    t.ok((manual.items ?? manual).some((m) => /site office/.test(JSON.stringify(m))), "the preliminaries line is stored as a manual item", (manual.items ?? manual).length);
    st.edited = true;
    await save();
  });
  await time.step("Use the dictionary's version 2, Generate again (edits applied), Save version A", async () => {
    await page.goto(`${B()}?tab=sheet`);
    await page.getByTestId("boq-header").waitFor({ timeout: 30_000 });
    const use = page.getByRole("button", { name: /^Use version 2$/ });
    if (await use.count()) { await use.click(); await qa.sleep(2000); }
    const before = await page.getByTestId("current-run").getAttribute("data-run");
    await page.getByTestId("generate").click();
    st.runA = await waitNewRun(before);
    t.ok(st.runA.status === "complete", "Generate again with the edits and the dictionary's v2", st.runA);
    await page.getByTestId("save-version").click();
    const dialog = page.getByTestId("save-version-dialog");
    await dialog.waitFor({ timeout: 15_000 });
    await dialog.getByTestId("version-note").fill("A – tender issue, QS rules v1");
    if (await dialog.getByTestId("save-not-modelled-tick").count()) await dialog.getByTestId("save-not-modelled-tick").check();
    await dialog.getByTestId("save-version-submit").click();
    await dialog.waitFor({ state: "hidden", timeout: 60_000 });
    await qa.sleep(2000);
    await qa.shot(page, "QA-S-212-saved-A");
  });
  const revs = await qa.must(qs, "GET", `/boqs/${st.boq.id}/revisions`);
  const list = revs.items ?? revs;
  st.revA = list.find((r) => r.label === "A");
  t.ok(st.revA && st.revA.status !== "working", "version A is saved (locked)", list.map((r) => `${r.label}:${r.status}`));
  st.savedA = true;
  await save();
}
stop("A");

// ------------------------------------------------------------------ 8. S05 again as version 2; Changes; version B
if (!st.savedB) {
  if (!st.v2) await time.step("Models: upload S05 again as the model's version 2", async () => {
    await page.goto(`${P}/models`);
    const input = page.getByTestId(`upload-input-${st.models.S05.id}`);
    await input.waitFor({ state: "attached", timeout: 30_000 });
    const chooser = page.waitForEvent("filechooser");
    await page.getByTestId(`upload-${st.models.S05.id}`).click();
    await (await chooser).setFiles(qa.samplePath("S05"));
    const v = await per.until(async () => { const vs = await qa.must(qs, "GET", `/models/${st.models.S05.id}/versions`); return vs.find((x) => x.number === 2 && ["ready", "failed"].includes(x.status)); }, 900_000, 2000, "S05 v2");
    t.ok(v.status === "ready", "S05 v2 is ready (the same file: its parse is reused)", v.status);
    st.v2 = v.id;
    await save();
  });
  await time.step("BoQ B: use the model's version 2, Generate, read the Changes", async () => {
    await page.goto(`${B()}?tab=sheet`);
    await page.getByTestId("boq-header").waitFor({ timeout: 30_000 });
    await per.dump(page, "B header");
    const use = page.locator('[data-testid^="use-newer-version-"]').first();
    if (!st.runB) {
      await use.waitFor({ timeout: 30_000 });
      st.newerText = (await page.getByTestId("new-model-version").innerText()).replace(/\s+/g, " ");
      await use.click();
      await qa.sleep(2000);
      const before = await page.getByTestId("current-run").getAttribute("data-run");
      await page.getByTestId("generate").click();
      st.runB = await waitNewRun(before);
      await save();
    }
    t.ok(st.runB.status === "complete", "B's run finishes on S05 v2 + S06 v1", st.runB);
    await page.getByTestId("tab-changes").click();
    await page.getByTestId("changes-summary").waitFor({ timeout: 900_000 });
    await qa.sleep(1500);
    await per.dump(page, "changes");
    await qa.shot(page, "QA-S-212-changes", { fullPage: true });
    st.changesText = (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 1500);
  });
  const summary = (await page.getByTestId("changes-summary").innerText()).replace(/\s+/g, " ");
  st.changesSummary = summary;
  t.ok(summary.length > 0, "the Changes tab compares B with A (summary shown)", summary.slice(0, 200));
  await time.step("Save version B", async () => {
    await page.getByTestId("save-version").click();
    const dialog = page.getByTestId("save-version-dialog");
    await dialog.waitFor({ timeout: 15_000 });
    await dialog.getByTestId("version-note").fill("B – S05 re-issued as v2");
    if (await dialog.getByTestId("save-not-modelled-tick").count()) await dialog.getByTestId("save-not-modelled-tick").check();
    await dialog.getByTestId("save-version-submit").click();
    await dialog.waitFor({ state: "hidden", timeout: 60_000 });
  });
  const revs = (await qa.must(qs, "GET", `/boqs/${st.boq.id}/revisions`)); const list = revs.items ?? revs;
  st.revB = list.find((r) => r.label === "B");
  t.ok(st.revB && st.revB.status !== "working" && list.find((r) => r.label === "A")?.status !== "working", "A and B are saved (locked); C is the working version", list.map((r) => `${r.label}:${r.status}`));
  st.savedB = true;
  await save();
}
stop("B-changes");

// ------------------------------------------------------------------ 9. trace a line to its GlobalIds: detail, viewer, workbook, IFC
const GUID = /^[0-9A-Za-z_$]{22}$/;
await time.step("Trace: the brick line's elements in the detail and the 3D view", async () => {
  await page.goto(`${B()}?tab=sheet`);
  await page.getByTestId("sheet-grid").waitFor({ timeout: 30_000 });
  await page.getByTestId("sheet-search").fill("Brick on Block");
  await qa.sleep(1500);
  await page.getByTestId("sheet-line").filter({ hasText: BRICK }).first().click();
  await page.getByTestId("line-detail").waitFor({ timeout: 15_000 });
  const qty = (await page.getByTestId("detail-quantity").innerText()).replace(/\s+/g, " ");
  t.ok(/270/.test(qty), "the edited quantity (270) is on the line in the next versions (B, C)", qty);
  st.detailGuids = await page.getByTestId("detail-element").evaluateAll((els) => els.map((e) => e.querySelector("[title]")?.getAttribute("title")));
  const visible = await page.getByTestId("detail-elements").innerText();
  st.guidVisible = st.detailGuids.some((g) => g && visible.includes(g));
  t.ok(st.detailGuids.length > 0 && st.detailGuids.every((g) => GUID.test(g ?? "")), "the line's detail lists its elements with their GlobalIds", { n: st.detailGuids.length, first: st.detailGuids[0], shownAsText: st.guidVisible });
  await qa.shot(page, "QA-S-212-trace-detail");
  await page.getByTestId("show-in-3d").click();
  await page.waitForURL(/tab=viewer/, { timeout: 20_000 }).catch(() => {});
  await page.getByTestId("viewer-canvas").waitFor({ timeout: 60_000 }).catch(() => {});
  await qa.sleep(4000);
  const vtext = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  st.viewerFocus = (await page.getByTestId("viewer-focus-line").innerText().catch(() => "")).replace(/\s+/g, " ");
  t.ok(/Brick on Block/.test(st.viewerFocus || vtext) && new RegExp(`${st.detailGuids.length} element`).test(vtext), "Show in 3D opens the viewer on the line and its elements", st.viewerFocus.slice(0, 160) || vtext.slice(0, 160));
  await qa.shot(page, "QA-S-212-trace-viewer");
});
// the API's trace and the reverse lookup (element → lines) agree with the detail
const linesB = await prj.linesWithTrace(qs, st.runB.id);
const brick = linesB.find((l) => l.key.startsWith(`walls | ${BRICK}`));
const apiGuids = (brick?.trace?.elements ?? []).map((e) => e.guid);
t.ok(apiGuids.length && apiGuids.every((g) => st.detailGuids.includes(g)) && apiGuids.length === st.detailGuids.length, "the detail's GlobalIds are the line's trace", { api: apiGuids.length, detail: st.detailGuids.length });
const back = await qa.call(qs, "GET", `/runs/${st.runB.id}/elements/${encodeURIComponent(apiGuids[0])}`);
t.ok(back.status === 200 && JSON.stringify(back.body).includes(brick.key), "the element's own lines (getElementLines) lead back to the line", { status: back.status });
// the workbook: B's working workbook (Calculation sheet)
const wbB = path.join(qa.SCREENSHOTS, "QA-S-212-B-working.xlsx");
await time.step("Exports: B's working workbook → Calculation sheet", async () => {
  await page.goto(`${B()}?tab=exports`);
  await page.getByTestId("exports-tab").waitFor({ timeout: 30_000 });
  const n0 = await page.getByTestId("export-row").count();
  await page.getByText("Working workbook of this version").first().click(); // the first saved version listed: B
  await per.until(async () => (await page.getByTestId("export-row").count()) > n0, 600_000, 2000, "B's working workbook");
  const row = page.getByTestId("export-row").filter({ hasText: /\(working\)/ }).first();
  st.bWorkingRow = (await row.innerText()).replace(/\s+/g, " ");
  const dl = page.waitForEvent("download", { timeout: 120_000 });
  await row.getByTestId("export-download").click();
  await (await dl).saveAs(wbB);
});
const calc = spawnSync(PY, ["-I", "-c", `
import openpyxl, sys, json
wb = openpyxl.load_workbook(sys.argv[1]); ws = wb["Calculation"]
out, cur = {}, None
for r in ws.iter_rows(min_row=5, values_only=True):
    a, e = r[0], (r[4] if len(r) > 4 else None)
    if isinstance(a, str) and not a.startswith(" ") and r[1] is not None: cur = a; out.setdefault(cur, {"q": r[1], "guids": []}); continue
    if cur and e: out[cur]["guids"].append(e)
print(json.dumps(out))`, wbB], { encoding: "utf8" });
const calcRows = JSON.parse(calc.stdout || "{}");
const bookB = per.readBoqSheet(wbB);
t.ok(/\(B\)/.test(bookB.title ?? "") && /RevB/.test(st.bWorkingRow), "\"Working workbook of this version\" under saved version B writes B's workbook (title and file name say B) (PER-5)", { title: bookB.title, row: st.bWorkingRow });
const calcBrick = Object.entries(calcRows).find(([k]) => k.includes(BRICK))?.[1];
t.ok(calcBrick && apiGuids.every((g) => calcBrick.guids.includes(g)), "the workbook's Calculation sheet lists the same GlobalIds under the line", { workbook: calcBrick?.guids?.length, api: apiGuids.length, err: calc.stderr?.slice(0, 200) });
// IfcOpenShell: the GlobalIds exist in the file and are the brick walls
const ifc = spawnSync(PY, ["-I", "-c", `
import ifcopenshell, sys, json
f = ifcopenshell.open(sys.argv[1]); out = []
for g in json.loads(sys.argv[2]):
    try:
        e = f.by_guid(g)
        out.append({"guid": g, "cls": e.is_a(), "name": e.Name})
    except Exception as x:
        out.append({"guid": g, "missing": str(x)})
print(json.dumps(out))`, qa.samplePath("S05"), JSON.stringify(apiGuids)], { encoding: "utf8" });
const found = JSON.parse(ifc.stdout || "[]");
t.ok(found.length === apiGuids.length && found.every((e) => /IfcWall/.test(e.cls ?? "") && (e.name ?? "").includes(BRICK)), "every GlobalId is an IfcWall named 'Exterior - Brick on Block' in the IFC (IfcOpenShell)", found.slice(0, 3).concat(ifc.stderr ? [ifc.stderr.slice(0, 200)] : []));
await qa.evidence("QA-S-212-trace", { line: brick?.key, quantity: brick?.quantity, guids: apiGuids, ifc: found, detailShowsGuidAsText: st.guidVisible });

// ------------------------------------------------------------------ 10. answers carried; BR-02 (classification never changes a number)
const qB = await qa.must(qs, "GET", `/runs/${st.runB.id}/questions`);
const openB = (qB.items ?? qB).filter((q) => !q.decision && !q.settingsAnswer);
t.ok(openB.length === 0, "the answers were carried to the next version: B asks nothing again (O5)", openB.map((q) => q.code));
const s06 = prj.diffLines(prj.baselineLines("S06-default").filter((l) => ["mep-items", "pipes"].includes(l.ruleId)), linesB.filter((l) => ["mep-items", "pipes"].includes(l.ruleId)));
t.ok(s06.length === 0, "the S06 lines of the federated BoQ equal the baseline stack/S06-default", s06.slice(0, 3));
const mepRaw = linesB.filter((l) => ["mep-items", "pipes"].includes(l.ruleId) && (/^Ifc[A-Z]/.test(l.description ?? "") || /(^|\s)-(,|\s|$)/.test(l.description ?? ""))).map((l) => l.description);
t.ok(mepRaw.length === 0, "the MEP lines read as items a QS recognises (not a raw IFC class with '-' placeholders) (PER-4)", mepRaw.slice(0, 5));
if (!st.runNoCls) {
  await time.step("Setup: remove the QS codes classification, Generate, compare", async () => {
    await page.goto(`${B()}?tab=setup`);
    await page.getByTestId("generate").waitFor({ timeout: 30_000 });
    const clsRow = page.locator("li, div").filter({ hasText: /^\s*1\s*QS codes/ }).getByRole("button", { name: "Remove" }).first();
    await clsRow.click();
    await qa.sleep(2000);
    const before = await page.getByTestId("current-run").getAttribute("data-run");
    await page.getByTestId("generate").click();
    st.runNoCls = await waitNewRun(before);
    await qa.shot(page, "QA-S-212-no-classification");
  });
  await save();
}
const linesNo = await prj.linesWithTrace(qs, st.runNoCls.id);
const qOf = (ls) => new Map(ls.map((l) => [l.key, [l.quantity, l.unit, (l.trace?.elements ?? []).length]]));
const a = qOf(linesB), b = qOf(linesNo);
const differ = [...a].filter(([k, v]) => JSON.stringify(b.get(k)) !== JSON.stringify(v)).map(([k, v]) => ({ k, B: v, without: b.get(k) }));
t.ok(a.size === b.size && differ.length === 0, "without the classification every line has the same quantity, unit and elements (BR-02)", { lines: [a.size, b.size], differ: differ.slice(0, 3) });
t.ok(linesB.some((l) => Object.keys(l.codes ?? {}).length) && linesNo.every((l) => !Object.keys(l.codes ?? {}).length), "only the codes differ (B has QS codes, the run without has none)");

t.ok(per.problems(ctx).length === 0, "no console errors, failed requests or 5xx along the journey", per.problems(ctx).slice(0, 5));
await qa.evidence("QA-S-212-journey", { org: org.slug, steps: time.steps, codeImportColumns: st.cls.cols, dictAdd: st.dictAdd, coded: st.cls.coded, templateReview: st.dict.templateReview, changes: st.changesSummary, newer: st.newerText });
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
