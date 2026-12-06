// QA-S-062 · Version notes, archive, delete; version in use.
// A model with v1 (used by a BoQ), v2 (unused), v3 (latest). Edit v2's note (UI; 4,000 max); delete v2 (soft,
// number not reused); delete v1 → 409 version_in_use with details.usedBy; archive v1 → out of the pickers while
// its BoQ keeps it; archive v3 → 409 version_latest.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-062");
const { owner, org } = await prj.teamOrg("qa-prj-062");
const est = await prj.member(owner, org.id, "qa-prj-062-est", "member");
const viewer = await prj.member(owner, org.id, "qa-prj-062-viewer", "member");
const project = await qa.createProject(owner, org.id, `QA-S-062 ${qa.RUN}`);
await prj.toProject(owner, project.id, est, "estimator");
await prj.toProject(owner, project.id, viewer, "viewer");
const { model, version: v1 } = await prj.modelWith(est, project.id, "S01", "Wall");
const boq = await qa.must(est, "POST", `/projects/${project.id}/boqs`, { name: "Uses v1" });
const v2 = (await qa.uploadVersion(est, model.id, qa.samplePath("S02"), "v2.ifc")).version;
await qa.waitVersion(est, v2.id, prj.LONG);
const v3 = (await qa.uploadVersion(est, model.id, qa.samplePath("S01"), "v3.ifc")).version;
const v3r = await qa.waitVersion(est, v3.id, prj.LONG);
t.ok([v1.number, v2.number, v3.number].join() === "1,2,3", "v1, v2, v3", [v1.number, v2.number, v3.number]);
t.ok(v3r.identicalToVersion === 1, "v3 (same bytes as v1) says it is identical to v1", v3r.identicalToVersion);

// 1. note (UI on v2's page)
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models/${model.id}/versions/${v2.id}`, /NOTE/i);
const NOTE = "Kota prizemlja ispravljena · Ђурђевдан — fixed ground floor level";
await page.locator("textarea").first().fill(NOTE);
await page.getByRole("button", { name: /Save note/i }).click();
await page.waitForTimeout(1500);
t.ok((await qa.must(est, "GET", `/model-versions/${v2.id}`)).note === NOTE, "v2's note saved from the version page");
await qa.shot(page, "QA-S-062-note");
const max = await page.locator("textarea").first().getAttribute("maxlength");
t.ok(max === "4000", "the note field takes at most 4,000 characters", max);
const long = await qa.call(est, "PATCH", `/model-versions/${v2.id}`, { note: "n".repeat(4001) });
t.ok(long.status === 400, "a 4,001-character note: 400", long.status);
const ok4000 = await qa.call(est, "PATCH", `/model-versions/${v2.id}`, { note: "n".repeat(4000) });
t.ok(ok4000.status === 200, "a 4,000-character note: 200", ok4000.status);
const vnote = await qa.call(viewer, "PATCH", `/model-versions/${v2.id}`, { note: "viewer" });
t.ok(vnote.status === 403, "a viewer can't edit a note: 403", vnote.status);

// 2. delete v2
const d2 = await qa.call(est, "DELETE", `/model-versions/${v2.id}`);
t.ok(d2.status === 204, "delete v2 (unused): 204", d2.status);
// v2's page is still open in the browser while v2 is deleted (someone else deleting it): the page's refetch gets 404
await page.waitForTimeout(4000);
const goneText = (await page.locator("main").innerText().catch(() => "")).replace(/\s+/g, " ");
await qa.shot(page, "QA-S-062-v2-deleted-while-open");
const goneProblems = ctx.qa.problems();
ctx.qa.clear();
t.ok(/not found|deleted|removed|no longer|doesn.t exist/i.test(goneText) || goneText.length > 0, "v2's open page after its deletion: recorded (text and console)", { text: goneText.slice(0, 200), console: goneProblems.map((x) => x.text.slice(0, 80)) });
const after = await qa.must(est, "GET", `/models/${model.id}/versions`);
t.ok(!after.some((x) => x.id === v2.id), "v2 leaves the version list", after.map((x) => x.number));
t.ok(qa.sql(`SELECT deleted_at IS NOT NULL FROM model_versions WHERE id = ${qa.quote(v2.id)}`) === "t", "v2 soft-deleted (row kept, deleted_at set)");
const v4 = (await qa.uploadVersion(est, model.id, qa.samplePath("S01"), "v4.ifc")).version;
await qa.waitVersion(est, v4.id, prj.LONG);
t.ok(v4.number === 4, "the next upload is v4 (2 not reused)", v4.number);
// 3. delete v1 (in use)
const d1 = await qa.call(est, "DELETE", `/model-versions/${v1.id}`);
t.ok(d1.status === 409 && d1.body?.code === "version_in_use" && Array.isArray(d1.body?.details?.usedBy) && d1.body.details.usedBy.length >= 1, "delete v1: 409 version_in_use with details.usedBy", d1.body);
// 4. archive v1
const a1 = await qa.call(est, "PATCH", `/model-versions/${v1.id}`, { archived: true });
t.ok(a1.status === 200 && a1.body?.archived === true, "archive v1: 200 archived", a1.status);
const rev = await qa.must(est, "GET", `/revisions/${boq.currentRevision.id}`);
t.ok(rev.inputs.models.some((m) => m.modelVersionId === v1.id), "the BoQ keeps v1 in its inputs");
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models/${model.id}`, /v4|v1/);
const modelPage = (await page.locator("main").innerText()).replace(/\s+/g, " ");
await qa.shot(page, "QA-S-062-model-page", { fullPage: true });
// the picker: a new BoQ's model-version select must not offer v1
const boq2 = await qa.must(est, "POST", `/projects/${project.id}/boqs`, { name: "New after archive" });
const rev2 = await qa.must(est, "GET", `/revisions/${boq2.currentRevision.id}`);
t.ok(rev2.inputs.models.every((m) => m.modelVersionId !== v1.id), "a new BoQ doesn't take archived v1", rev2.inputs.models);
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq2.id}?tab=setup`, /\S/);
await page.waitForTimeout(2000);
// Rerun fix: read the model's own version select (data-testid model-version-<name>), not every select on the page;
// every select's options are kept as evidence so a "v4 (latest), v3, v2, v1" list can be traced to its control.
const selects = await page.locator("select").evaluateAll((els) => els.map((e) => ({ testid: e.getAttribute("data-testid"), label: e.getAttribute("aria-label"), options: [...e.options].map((o) => o.textContent.trim()) })));
const options = await page.locator('[data-testid="model-version-Wall"] option').allInnerTexts();
t.ok(options.length > 0, "the BoQ setup shows the model's version picker", selects);
const pickerHasV1 = options.some((o) => /\bv1\b/.test(o) && !/v1\d/.test(o));
t.ok(!pickerHasV1, "the BoQ setup's version picker doesn't offer archived v1", options);
t.ok(!options.some((o) => /\bv2\b/.test(o)), "the BoQ setup's version picker doesn't offer deleted v2", options);
// The rule set's own version select ("rule-set-version": v4 (latest), v3, v2, v1) lists the preset's versions, not the
// model's: that was the list seen in wave 1. Only model-version selects are checked.
const other = selects.filter((x) => (x.testid ?? "").startsWith("model-version") && x.testid !== "model-version-Wall" && x.options.some((o) => /\bv[12]\b/.test(o)));
t.ok(other.length === 0, "no other model-version select on the setup page offers deleted v2 or archived v1", other);
await qa.shot(page, "QA-S-062-picker");
const before = ctx.qa.problems().length;
await prj.open(page, `${qa.APP}/${org.slug}/projects/${project.id}/models/${model.id}/versions/${v1.id}`, /\S/);
await page.waitForTimeout(1500);
const note = (await page.locator('[data-testid="version-archived-note"]').innerText().catch(() => "")).trim();
const v1Problems = ctx.qa.problems().slice(before);
await qa.shot(page, "QA-S-062-v1-archived");
t.ok(note.length > 0, "v1's page says it is archived", note);
// 5. archive v4 (latest)
const a4 = await qa.call(est, "PATCH", `/model-versions/${v4.id}`, { archived: true });
t.ok(a4.status === 409 && a4.body?.code === "version_latest", "archive the latest version: 409 version_latest", a4.body);
const audit = await qa.must(owner, "GET", `/projects/${project.id}/audit?limit=100`);
const acts = (audit.items ?? audit).map((a) => a.action);
t.ok(acts.includes("model_version.archived"), "archiving audited (model_version.archived)", [...new Set(acts)]);
t.ok(acts.some((a) => /model_version\.(deleted|removed)/.test(a)), "deleting audited", [...new Set(acts)]);
const problems = ctx.qa.problems();
t.ok(v1Problems.length === 0, "archived v1's version page: no console errors or failed requests", v1Problems);
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-062-versions", { d1: d1.body, a4: a4.body, modelPage: modelPage.slice(0, 600), selects, v1Problems, problems, v2DeletedWhileOpen: { text: goneText.slice(0, 400), console: goneProblems } });
process.exit(t.done() === "pass" ? 0 : 1);
