// QA-S-098 · Federation and resolution presets (library_editor, UI Playwright + API checks).
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-098");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-098", "QA LIB 098", { people: ["libed"] });
const project = await qa.createProject(f.owner, f.org.id, "P-lib 098");
await lib.addToProject(f.owner, project.id, f.libed, "lead");
const modelP = lib.modelWith(f.owner, project.id, "S05", "Duplex 098");
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.libed);
const page = await ctx.newPage();

async function jsonEdit(presetId, kind, fn, { advanced = false } = {}) {
  await page.goto(`${qa.APP}/${f.org.slug}/library/${kind}/${presetId}`);
  await page.getByTestId("preset-edit").waitFor({ timeout: 30_000 });
  if (advanced) {
    const tab = page.getByText(/^JSON$/).first();
    if (await tab.count()) await tab.click();
  }
  await page.getByTestId("json-tab").waitFor({ timeout: 15_000 });
  const area = page.locator("[data-testid=json-tab] textarea");
  const doc = JSON.parse(await area.inputValue());
  await area.fill(typeof fn === "function" ? JSON.stringify(fn(doc), null, 2) : fn);
  await page.getByTestId("json-apply").click();
  await page.waitForTimeout(3500);
}
async function publishUi(note) {
  await page.getByTestId("publish-open").click();
  await page.getByTestId("publish-dialog").waitFor();
  const blocked = await page.getByTestId("publish-blocked").count();
  if (blocked) { const msg = await page.getByTestId("publish-blocked").innerText(); await page.keyboard.press("Escape"); return { blocked: msg }; }
  await page.getByTestId("publish-note").fill(note);
  await page.getByTestId("publish-confirm").click();
  await page.waitForTimeout(2500);
  return { blocked: null };
}

// ------------------------------------------------------------------------------------------------ federation
const fedSys = await lib.presetBySlug(f.libed, f.org.id, "federation-default", "federation");
const { preset: fed } = await lib.createPreset(f.libed, f.org.id, { kind: "federation", name: "QA 098 federation", start: { mode: "copy", fromVersionId: fedSys.latestPublishedVersion.id } });
// An invalid draft first: the engine checks federation drafts (E-19).
await jsonEdit(fed.id, "federation", (doc) => ({ ...doc, duplicateOverlap: 2, storeyTolerance: -1 }));
let d = await lib.draftOf(f.libed, fed.id);
t.ok(d.problems.length >= 2, "098: an invalid federation draft (overlap 2, tolerance -1) is checked: problems listed", d.problems);
const text = await page.getByTestId("preset-page").innerText();
t.ok(/duplicateOverlap|storeyTolerance/i.test(text), "098: the problems are shown on the page");
let pub = await publishUi("invalid");
t.ok(pub.blocked, "098: publishing the invalid federation draft is blocked", pub.blocked);
const apiPub = await lib.publish(f.libed, fed.id, "invalid");
t.ok(apiPub.status === 409 && lib.code(apiPub) === "draft_has_problems", "098: API publish answers 409 draft_has_problems", { status: apiPub.status, code: lib.code(apiPub) });
// Fix: discipline keys added, overlapBlocking off.
await jsonEdit(fed.id, "federation", (doc) => ({ ...doc, duplicateOverlap: 0.5, storeyTolerance: 0.5, overlapBlocking: false, disciplines: { ...doc.disciplines, landscape: { label: "Landscape", owns: [] }, "fire-safety": { label: "Fire safety", owns: [] } } }));
d = await lib.draftOf(f.libed, fed.id);
t.ok(d.problems.length === 0 && d.doc.overlapBlocking === false && d.doc.disciplines.landscape, "098: the fixed draft (two new discipline keys, overlapBlocking off) checks clean", d.problems);
await qa.shot(page, "QA-S-098-federation-json");
pub = await publishUi("QA disciplines: landscape and fire safety");
const fp = await qa.must(f.libed, "GET", `/presets/${fed.id}`);
t.ok(!pub.blocked && fp.latestPublishedVersion?.number === 1, "098: federation v1 published from the dialog", { blocked: pub.blocked, v: fp.latestPublishedVersion?.number });
// The new keys in the model forms (TF-128).
const ok = await qa.call(f.owner, "POST", `/projects/${project.id}/models`, { name: "Landscape model", discipline: "landscape" });
t.ok(ok.status === 201, "098: a model with the new discipline key is accepted", { status: ok.status, code: lib.code(ok) });
const bad = await qa.call(f.owner, "POST", `/projects/${project.id}/models`, { name: "Bad model", discipline: "astrology" });
t.ok(bad.status === 400 && lib.code(bad) === "invalid_discipline" && (bad.body?.details?.allowed ?? []).includes("landscape"), "098: an unknown discipline is refused 400 invalid_discipline with the allowed keys", { status: bad.status, allowed: bad.body?.details?.allowed });
await page.goto(`${qa.APP}/${f.org.slug}/projects/${project.id}/models`);
await page.waitForLoadState("networkidle").catch(() => {});
if (await page.getByTestId("add-empty-model").count()) await page.getByTestId("add-empty-model").click();
const sel = page.locator("#model-discipline");
// The options come from the org's federation presets once they load (useFederationDisciplines): wait for them.
await page.waitForFunction(() => [...document.querySelectorAll("#model-discipline option")].some((o) => o.value === "landscape"), null, { timeout: 15_000 }).catch(() => {});
const opts = (await sel.count()) ? await sel.locator("option").evaluateAll((os) => os.map((o) => o.value)) : [];
await qa.shot(page, "QA-S-098-model-form");
t.ok(opts.includes("landscape") && opts.includes("fire-safety"), "098: the model form offers the new discipline keys", opts);

// ------------------------------------------------------------------------------------------------ resolution
const resSys = await lib.presetBySlug(f.libed, f.org.id, "resolution-default", "resolution");
const { preset: res } = await lib.createPreset(f.libed, f.org.id, { kind: "resolution", name: "QA 098 resolution", start: { mode: "copy", fromVersionId: resSys.latestPublishedVersion.id } });
await page.goto(`${qa.APP}/${f.org.slug}/library/resolution/${res.id}`);
await page.getByTestId("resolution-editor").waitFor({ timeout: 30_000 });
await page.getByTestId("contradiction-warn-pct").fill("1");
await page.getByTestId("contradiction-block-pct").fill("99");
await page.getByTestId("contradiction-block-pct").blur();
await page.waitForTimeout(3500);
d = await lib.draftOf(f.libed, res.id);
t.ok(d.doc.contradictionWarnPct === 1 && d.doc.contradictionBlockPct === 99, "098: thresholds edited in the form are saved", { warn: d.doc.contradictionWarnPct, block: d.doc.contradictionBlockPct });
// Invalid values: warn above block, negative.
let r = await lib.saveDraft(f.libed, res.id, { ...d.doc, contradictionWarnPct: 80, contradictionBlockPct: 20 }, d.etag);
t.ok(r.status === 200 && r.body.problems.some((p) => /contradiction/i.test(p)), "098: warn above block is a problem naming the field", r.body?.problems);
r = await lib.saveDraft(f.libed, res.id, { ...d.doc, contradictionWarnPct: -5 }, r.body?.etag);
t.ok(r.status === 200 && r.body.problems.some((p) => /contradictionWarnPct/i.test(p)), "098: a negative threshold is a problem naming the field", r.body?.problems);
r = await lib.saveDraft(f.libed, res.id, { ...d.doc, contradictionPreferences: [{ nonsense: true }] }, r.body?.etag);
t.ok(r.status === 200 && r.body.problems.some((p) => /contradictionPreferences/i.test(p)), "098: an invalid contradictionPreferences entry is a problem naming the field", r.body?.problems);
const resPub409 = await lib.publish(f.libed, res.id, "invalid");
t.ok(resPub409.status === 409 && lib.code(resPub409) === "draft_has_problems", "098: publishing invalid resolution settings answers 409 draft_has_problems", { status: resPub409.status, code: lib.code(resPub409), details: resPub409.body?.details });
// Invalid JSON in the JSON tab is not applied.
await page.goto(`${qa.APP}/${f.org.slug}/library/resolution/${res.id}`);
await page.getByTestId("resolution-editor").waitFor({ timeout: 30_000 });
const jsonTab = page.getByTestId("json-tab");
if (!(await jsonTab.count())) { const b = page.getByText(/JSON/).first(); if (await b.count()) await b.click(); }
if (await page.getByTestId("json-tab").count()) {
  const area = page.locator("[data-testid=json-tab] textarea");
  await area.fill("{ this is not json");
  const etagBefore = (await lib.draftOf(f.libed, res.id)).etag;
  await page.getByTestId("json-apply").click().catch(() => {});
  await page.waitForTimeout(1500);
  const jsonText = await page.getByTestId("json-tab").innerText();
  t.ok((await lib.draftOf(f.libed, res.id)).etag === etagBefore, "098: broken JSON is not saved", jsonText.slice(0, 200));
  await qa.shot(page, "QA-S-098-resolution-bad-json");
}
// A valid set with a contradiction preference, published.
d = await lib.draftOf(f.libed, res.id);
r = await lib.saveDraft(f.libed, res.id, { ...d.doc, contradictionWarnPct: 1, contradictionBlockPct: 99, contradictionPreferences: [] }, d.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "098: valid resolution draft", r.body?.problems);
const resV1 = await lib.publish(f.libed, res.id, "warn at 1 %");
t.ok(resV1.status === 200, "098: resolution v1 published", resV1.status);
const { preset: res2, draft: r2d } = await lib.createPreset(f.libed, f.org.id, { kind: "resolution", name: "QA 098 resolution lax", start: { mode: "copy", fromVersionId: resSys.latestPublishedVersion.id } });
await lib.saveDraft(f.libed, res2.id, { ...r2d.doc, contradictionWarnPct: 95, contradictionBlockPct: 99 }, r2d.etag);
const resV2 = await lib.publish(f.libed, res2.id, "warn at 95 %");
// Thresholds apply in the next run (D73).
const { model, version } = await modelP;
const strict = await lib.boqRun(f.libed, project, model, version, "strict", { resolutionVersionId: resV1.body.id });
const lax = await lib.boqRun(f.libed, project, model, version, "lax", { resolutionVersionId: resV2.body.id });
const qs = async (run) => (await qa.must(f.libed, "GET", `/runs/${run.id}/questions`));
const kinds = (list) => (list.items ?? list).reduce((m, q) => ({ ...m, [q.kind]: (m[q.kind] ?? 0) + 1 }), {});
const ks = kinds(await qs(strict.run)), kl = kinds(await qs(lax.run));
await qa.evidence("QA-S-098-thresholds", { strict: ks, lax: kl });
t.ok((ks.contradiction ?? 0) > (kl.contradiction ?? 0), "098: the stricter threshold asks more contradiction questions in the next run (D73)", { strict: ks.contradiction ?? 0, lax: kl.contradiction ?? 0 });
t.ok(ctx.qa.problems().length === 0, "098: screens without console errors or 5xx", ctx.qa.problems().slice(0, 5));
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
