// QA-S-037 · Org settings, general section: rename, number and date format (sheet, line detail, share page),
// the workflow switches, audit with before/after, unknown fields (K2), roles (O01).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-037");
const { owner, org: o } = await org.orgOn("qa-org-gen", "team");
const admin = await org.member(owner, o.id, "qa-org-gen-admin", "admin");
const lib = await org.member(owner, o.id, "qa-org-gen-lib", "library_editor");
const project = await qa.createProject(owner, o.id, "P-format");
const { model, version } = await org.modelWith(owner, project.id, "S01");
const boq = await qa.createBoq(owner, project.id, "Format BoQ", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
const runOn = (revisionId) => org.runOn(owner, revisionId);
let run = await runOn(boq.currentRevision.id);
const qs = await qa.must(owner, "GET", `/runs/${run.id}/questions`);
const pick = (q) => { const c = q.answer ?? {}; if (c.kind === "number") return 1; if (c.kind === "choice") return c.options?.[0]?.value; return q.candidates?.[0] ?? "wall"; };
if (qs.length) await qa.must(owner, "POST", `/projects/${project.id}/decisions`, { decisions: qs.map((q) => ({ questionId: q.id, kind: q.kind, answer: pick(q) })) });
// A manual line with 1234.56 m² so the sheet has a number with thousands and decimals (S01's are whole).
const manual = await qa.call(owner, "POST", `/boqs/${boq.id}/manual-items`, { item: { id: `qa-037-${qa.RUN}`, kind: "other", description: "QA format line", unit: "m2", quantity: 1234.56 } });
t.ok(manual.status === 201, "fixture: a manual line of 1234.56 m²", { status: manual.status, body: manual.body?.code });
run = await runOn(boq.currentRevision.id);
const lines = await qa.allLines(owner, run.id);
t.ok(lines.some((l) => Number(l.quantity) === 1234.56), "fixture: the run has the manual line", lines.map((l) => l.quantity).slice(0, 6));
const since = qa.sql("SELECT now()");

// 1. Rename in the UI (owner).
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await org.open(ctx, `/${o.slug}/settings/general`);
const newName = `QA Firma Šabac ${qa.RUN}`;
await page.getByTestId("settings-name").fill(newName);
// 2. Number format 1.234,56 and the date format.
await page.locator("#org-decimal").selectOption(",");
await page.locator("#org-thousands").selectOption(".");
await page.locator("#org-date").fill("dd.MM.yyyy");
await page.getByTestId("settings-save").click();
await page.waitForTimeout(2000);
await qa.shot(page, "QA-S-037-general");
const after = await qa.must(owner, "GET", `/orgs/${o.id}`);
t.ok(after.name === newName, "1. the org is renamed", after.name);
t.ok(after.settings.numberFormat?.decimal === "," && after.settings.numberFormat?.thousands === "." && after.settings.dateFormat === "dd.MM.yyyy", "2. number and date format saved", { nf: after.settings.numberFormat, df: after.settings.dateFormat });
const upd = qa.rows(`SELECT data FROM audit_events WHERE org_id = ${qa.quote(o.id)} AND action = 'org.updated' AND created_at >= ${qa.quote(since)} ORDER BY created_at`).map((r) => r[0]);
t.ok(upd.length >= 1 && upd.some((d) => d.includes(newName) && d.includes(o.name)), "the rename is audited with before and after", upd.map((d) => d.slice(0, 300)));
t.ok(upd.some((d) => d.includes("numberFormat")), "the number format change is audited", upd.map((d) => d.slice(0, 200)));
t.ok(org.problems(ctx).length === 0, "no console errors on settings › general", org.problems(ctx));

// The format on the sheet and in a line's detail.
const fmt = (n) => { const [i, d] = Math.abs(n).toFixed(2).split("."); return `${i.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${d}`; };
const sheet = await org.open(ctx, `/${o.slug}/projects/${project.id}/boqs/${boq.id}`);
await sheet.waitForTimeout(3000);
const sheetText = await sheet.locator("main").innerText();
const decimalsComma = (sheetText.match(/\d,\d{2,3}\b/g) ?? []).length;
const decimalsPoint = (sheetText.match(/\b\d+\.\d{2,3}\b(?![.,\d])/g) ?? []).length;
t.ok(decimalsComma > 0 && decimalsPoint === 0, "the sheet shows quantities with a decimal comma", { decimalsComma, decimalsPoint, sample: (sheetText.match(/\d[\d.]*,\d+/g) ?? []).slice(0, 5) });
await qa.shot(sheet, "QA-S-037-sheet-format");
// The date format: the BoQ header or versions show a dd.MM.yyyy date somewhere on the page.
const today = new Date();
const ddmm = `${String(today.getDate()).padStart(2, "0")}.${String(today.getMonth() + 1).padStart(2, "0")}.${today.getFullYear()}`;
const versionsPage = await org.open(ctx, `/${o.slug}/projects/${project.id}/boqs/${boq.id}?tab=versions`);
await versionsPage.waitForTimeout(2000);
const vText = await versionsPage.locator("main").innerText();
t.ok(vText.includes(ddmm), "a date on the BoQ reads dd.MM.yyyy", { want: ddmm, sample: (vText.match(/\b\w{3} \d{1,2}, \d{4}\b|\d{1,2}[./]\d{1,2}[./]\d{4}/g) ?? []).slice(0, 4) });
await qa.shot(versionsPage, "QA-S-037-date-format");

// The share page.
const share = await qa.call(owner, "POST", `/boqs/${boq.id}/share-links`, { mode: "pinned", revisionId: boq.currentRevision.id });
t.ok(share.status === 201, "fixture: a share link", { status: share.status, code: share.body?.code });
if (share.status === 201) {
  const anon = await qa.signedInContext(browser, null);
  const sp = await anon.newPage();
  await sp.goto(share.body.url.replace(/^https?:\/\/[^/]+/, qa.APP), { waitUntil: "load" });
  await sp.waitForTimeout(4000);
  const sText = await sp.locator("body").innerText();
  const sComma = (sText.match(/\d,\d{2,3}\b/g) ?? []).length;
  const sPoint = (sText.match(/\b\d+\.\d{2,3}\b(?![.,\d])/g) ?? []).length;
  t.ok(sComma > 0 && sPoint === 0, "the share page shows the org's number format", { sComma, sPoint });
  await qa.shot(sp, "QA-S-037-share-format");
  await anon.close();
}

// 3. Each workflow switch: saved and audited with before/after (API, as the admin).
const toggles = ["approvalRequired", "fourEyes", "onlyChosenReviewers", "approverNotSaver", "libraryApproval", "publicLinksAllowed", "shareOnlySavedVersions"];
for (const key of toggles) {
  const was = (await qa.must(admin, "GET", `/orgs/${o.id}`)).settings[key] ?? (key === "publicLinksAllowed");
  const s0 = qa.sql("SELECT now()");
  const r = await qa.call(admin, "PATCH", `/orgs/${o.id}`, { settings: { [key]: !was } });
  const now = (await qa.must(admin, "GET", `/orgs/${o.id}`)).settings[key];
  const ev = qa.rows(`SELECT data FROM audit_events WHERE org_id = ${qa.quote(o.id)} AND action = 'org.updated' AND created_at >= ${qa.quote(s0)}`).map((x) => x[0]);
  t.ok(r.status === 200 && now === !was && ev.some((d) => d.includes(key)), `${key}: ${was} → ${!was} saved and audited`, { status: r.status, code: r.body?.code, ev: ev[0]?.slice(0, 160) });
}
const pc = await qa.call(admin, "PATCH", `/orgs/${o.id}`, { settings: { projectCreation: "leads_and_admins" } });
t.ok(pc.status === 200 && pc.body.settings.projectCreation === "leads_and_admins", "projectCreation saved", pc.status);
const pcBad = await qa.call(admin, "PATCH", `/orgs/${o.id}`, { settings: { projectCreation: "nobody" } });
t.ok(pcBad.status === 400, "an unknown projectCreation value answers 400", pcBad.status);
// A partial settings PATCH keeps the other settings (TF-191).
const kept = (await qa.must(admin, "GET", `/orgs/${o.id}`)).settings;
t.ok(kept.numberFormat?.decimal === "," && kept.dateFormat === "dd.MM.yyyy" && kept.defaultUnitSystem !== undefined, "partial PATCHes keep the number and date format", { nf: kept.numberFormat, df: kept.dateFormat });

// 4. Unknown fields.
const unk = await qa.call(owner, "PATCH", `/orgs/${o.id}`, { colour: "red" });
t.ok(unk.status === 400 && unk.body?.code === "unknown_field", "an unknown top-level field answers 400 unknown_field", { status: unk.status, code: unk.body?.code });
const unk2 = await qa.call(owner, "PATCH", `/orgs/${o.id}`, { settings: { colour: "red" } });
t.ok(unk2.status === 400 && unk2.body?.code === "unknown_field", "an unknown settings field answers 400 unknown_field", { status: unk2.status, code: unk2.body?.code });
const longName = await qa.call(owner, "PATCH", `/orgs/${o.id}`, { name: "x".repeat(201) });
t.ok(longName.status === 400, "a 201-character name answers 400", longName.status);
const blank = await qa.call(owner, "PATCH", `/orgs/${o.id}`, { name: "   " });
t.ok(blank.status === 400, "a blank name answers 400", { status: blank.status, code: blank.body?.code });
const badFmt = await qa.call(owner, "PATCH", `/orgs/${o.id}`, { settings: { numberFormat: { decimal: ",", thousands: "," } } });
t.ok(badFmt.status === 400, "the same decimal and thousands separator (\",\" and \",\") is refused", { status: badFmt.status, code: badFmt.body?.code });

// Roles: the library editor reads the page, may not change it.
const byLib = await qa.call(lib, "PATCH", `/orgs/${o.id}`, { name: "Nope" });
t.ok(byLib.status === 403, "a library editor may not change org settings (403)", byLib.status);
const lctx = await qa.signedInContext(browser, lib);
const lp = await org.open(lctx, `/${o.slug}/settings/general`);
const ro = await lp.getByTestId("read-only-note").count();
t.ok(ro === 1 && await lp.getByTestId("settings-save").count() === 0, "the library editor sees a read-only note and no Save");
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
