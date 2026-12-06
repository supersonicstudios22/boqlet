// QA-S-100 · Archive, restore, default and starred presets (library_editor; admin; UI + API).
// QA-S-101 · Preset usage and moving working BoQs to the latest version (library_editor, lead; UI + API).
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-100/101");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-100", "QA LIB 100", { people: ["admin", "libed", "member", "approver"] });
const browser = await chromium.launch();
const am = await lib.presetBySlug(f.libed, f.org.id, "as-modelled", "rule_set");
const seed = await lib.presetBySlug(f.libed, f.org.id, "global-seed", "dictionary");

// ------------------------------------------------------------------------------------------------- QA-S-100
const mk = async (name) => {
  const { preset, draft } = await lib.createPreset(f.libed, f.org.id, { kind: "rule_set", name, start: { mode: "patch", fromVersionId: am.latestPublishedVersion.id } });
  await lib.saveDraft(f.libed, preset.id, { ...draft.doc, params: { wall_unit: { value: "volume" } } }, draft.etag);
  const v = await lib.publish(f.libed, preset.id, "v1");
  return { preset, v: v.body };
};
const R = await mk("QA 100 rules R");
const S = await mk("QA 100 rules S");
let p = await qa.must(f.libed, "PATCH", `/presets/${R.preset.id}`, { starred: true, defaultForNewProjects: true });
t.ok(p.starred && p.defaultForNewProjects, "100: R is starred and the default for new projects", { starred: p.starred, def: p.defaultForNewProjects });
const memberPatch = await qa.call(f.member, "PATCH", `/presets/${R.preset.id}`, { defaultForNewProjects: false });
t.ok(memberPatch.status === 403, "100: a member can't change the default (O14)", memberPatch.status);
const pBefore = await qa.createProject(f.owner, f.org.id, "Project before archive");
t.ok(pBefore.defaults?.ruleSetVersionId === R.v.id, "100: a new project starts from R", pBefore.defaults?.ruleSetVersionId);
const boq = await qa.createBoq(f.owner, pBefore.id, "Uses R", {});
t.ok(boq.currentRevision.inputs.ruleSetVersionId === R.v.id, "100: a BoQ uses R");
// 1. Archive (UI, as the library editor).
const ctx = await qa.signedInContext(browser, f.libed);
const page = await ctx.newPage();
await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${R.preset.id}`);
await page.getByTestId("preset-archive").click();
await page.getByTestId("preset-archive-confirm").click();
await page.waitForTimeout(2000);
p = await qa.must(f.libed, "GET", `/presets/${R.preset.id}`);
t.ok(p.archived && !p.defaultForNewProjects && !p.starred, "100: archiving clears its default and star", { archived: p.archived, def: p.defaultForNewProjects, starred: p.starred });
await qa.shot(page, "QA-S-100-archived");
const memberArch = await qa.call(f.member, "POST", `/presets/${S.preset.id}/archive`);
t.ok(memberArch.status === 403, "100: a member can't archive", memberArch.status);
// Edits to an archived preset.
const edit = await qa.call(f.libed, "PUT", `/presets/${R.preset.id}/draft`, { doc: R.v.doc });
t.ok(edit.status === 409 && lib.code(edit) === "preset_archived", "100: a draft save on an archived preset answers 409 preset_archived", { status: edit.status, code: lib.code(edit) });
const ren = await qa.call(f.libed, "PATCH", `/presets/${R.preset.id}`, { name: "renamed while archived" });
t.ok(ren.status === 409 || ren.status === 200, "100: renaming an archived preset is answered (409 or allowed)", { status: ren.status, code: lib.code(ren) });
const defArch = await qa.call(f.libed, "PATCH", `/presets/${R.preset.id}`, { defaultForNewProjects: true });
t.ok(defArch.status === 409 || defArch.status === 400, "100: an archived preset can't be made the default", { status: defArch.status, code: lib.code(defArch) });
// Hidden from pickers.
const list = await qa.must(f.libed, "GET", `/orgs/${f.org.id}/presets?kind=rule_set`);
t.ok(!list.some((x) => x.id === R.preset.id), "100: the archived preset is not listed (pickers)");
t.ok((await qa.must(f.libed, "GET", `/orgs/${f.org.id}/presets?kind=rule_set&includeArchived=true`)).some((x) => x.id === R.preset.id), "100: listed with includeArchived");
// 2. A new project after the archive: As modelled (no default).
const pAfter = await qa.createProject(f.owner, f.org.id, "Project after archive");
t.ok(pAfter.defaults?.ruleSetVersionId === am.latestPublishedVersion.id, "100: a project created now starts from As modelled", pAfter.defaults?.ruleSetVersionId);
// The project made before shows the archived default warning (A-44).
const octx = await qa.signedInContext(browser, f.owner);
const op = await octx.newPage();
await op.goto(`${qa.APP}/${f.org.slug}/projects/${pBefore.id}/settings`);
await op.getByTestId("project-defaults").waitFor({ timeout: 30_000 }).catch(() => {});
await op.waitForTimeout(1500);
const settingsText = await op.locator("main").innerText();
t.ok(/QA 100 rules R is archived/i.test(settingsText), "100: project settings warn that its default rule set is archived (A-44)", settingsText.match(/.*archived.*/i)?.[0]);
await qa.shot(op, "QA-S-100-project-archived-default");
// The BoQ that used it keeps it.
const boqAfter = await qa.must(f.owner, "GET", `/boqs/${boq.id}`);
t.ok(boqAfter.currentRevision.inputs.ruleSetVersionId === R.v.id && (boqAfter.currentRevision.presetInputs ?? []).some((x) => x.archived), "100: the BoQ keeps R, marked archived", boqAfter.currentRevision.presetInputs?.map((x) => ({ archived: x.archived, name: x.presetName ?? x.name })));
// Choosing the archived preset for a new BoQ.
const newBoq = await qa.call(f.owner, "POST", `/projects/${pAfter.id}/boqs`, { name: "Picks archived", inputs: { ruleSetVersionId: R.v.id } });
t.ok(newBoq.status === 409 || newBoq.status === 400 || newBoq.status === 201, "100: choosing an archived preset for a new BoQ is answered", { status: newBoq.status, code: lib.code(newBoq) });
// 3. Restore (UI).
await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${R.preset.id}`);
await page.getByTestId("preset-unarchive").click();
await page.waitForTimeout(2000);
p = await qa.must(f.libed, "GET", `/presets/${R.preset.id}`);
t.ok(!p.archived && !p.defaultForNewProjects && !p.starred, "100: restored: listed again, but neither default nor starred (D-35)", { archived: p.archived, def: p.defaultForNewProjects, starred: p.starred });
t.ok((await qa.must(f.libed, "GET", `/orgs/${f.org.id}/presets?kind=rule_set`)).some((x) => x.id === R.preset.id), "100: offered in pickers again");
const again = await qa.call(f.libed, "POST", `/presets/${R.preset.id}/unarchive`);
t.ok(again.status === 200 && !again.body.archived, "100: un-archiving a preset that isn't archived returns it unchanged", again.status);
// 4. One explicit default per kind (rule sets).
await qa.must(f.admin, "PATCH", `/presets/${R.preset.id}`, { defaultForNewProjects: true });
await qa.must(f.admin, "PATCH", `/presets/${S.preset.id}`, { defaultForNewProjects: true });
const rNow = await qa.must(f.admin, "GET", `/presets/${R.preset.id}`), sNow = await qa.must(f.admin, "GET", `/presets/${S.preset.id}`);
t.ok(!rNow.defaultForNewProjects && sNow.defaultForNewProjects, "100: marking S the default clears R (one rule set default per org, A-45)", { R: rNow.defaultForNewProjects, S: sNow.defaultForNewProjects });
const defaults = await qa.must(f.owner, "GET", `/orgs/${f.org.id}/project-defaults`);
t.ok(defaults.ruleSetVersionId === S.v.id, "100: getNewProjectDefaults answers S", defaults.ruleSetVersionId);
const draftOnly = (await lib.createPreset(f.libed, f.org.id, { kind: "rule_set", name: "QA 100 never published", start: { mode: "patch", fromVersionId: am.latestPublishedVersion.id } })).preset;
const defDraft = await qa.call(f.libed, "PATCH", `/presets/${draftOnly.id}`, { defaultForNewProjects: true });
t.ok(defDraft.status === 409 || defDraft.status === 400, "100: an unpublished preset can't be the default", { status: defDraft.status, code: lib.code(defDraft) });
const sysDef = await qa.call(f.admin, "PATCH", `/presets/${am.id}`, { defaultForNewProjects: true });
t.ok(sysDef.status === 403 || sysDef.status === 409 || sysDef.status === 400, "100: a system preset can't be marked by an org", { status: sysDef.status, code: lib.code(sysDef) });

// ------------------------------------------------------------------------------------------------- QA-S-101
// A dictionary v1 used by three working BoQs (one in review) and a project default; v2 published.
const { preset: D, draft: dd } = await lib.createPreset(f.libed, f.org.id, { kind: "dictionary", name: "QA 101 names", start: { mode: "empty" } });
await lib.saveDraft(f.libed, D.id, { ...dd.doc, entries: [{ id: "e1", field: "type_name", match: { exact: "QA 101 wall" }, term: seedDocTerm() , source: "user" }] }, dd.etag);
function seedDocTerm() { return "concrete"; }
const D1 = (await lib.publish(f.libed, D.id, "v1")).body;
await qa.must(f.owner, "PATCH", `/orgs/${f.org.id}`, { settings: { approvalRequired: true } });
const P1 = await qa.createProject(f.owner, f.org.id, "P101 without the library editor");
const P2 = await qa.createProject(f.owner, f.org.id, "P101 with the library editor");
await lib.addToProject(f.owner, P2.id, f.libed, "estimator");
await lib.addToProject(f.owner, P2.id, f.approver, "approver");
await qa.must(f.owner, "PATCH", `/projects/${P1.id}`, { defaults: { ...P1.defaults, dictionaryVersionIds: [seed.latestPublishedVersion.id, D1.id] } });
const m2 = await lib.modelWith(f.owner, P2.id, "S01", "Wall 101");
const models = [{ modelId: m2.model.id, modelVersionId: m2.version.id, discipline: "architecture" }];
const B1 = await qa.createBoq(f.owner, P1.id, "B1", { dictionaryVersionIds: [seed.latestPublishedVersion.id, D1.id] });
const B2 = await qa.createBoq(f.owner, P2.id, "B2", { models, dictionaryVersionIds: [seed.latestPublishedVersion.id, D1.id] });
const B3 = await qa.createBoq(f.owner, P2.id, "B3", { models, dictionaryVersionIds: [seed.latestPublishedVersion.id, D1.id] });
const run2 = await qa.waitRun(f.owner, (await qa.generateRun(f.owner, B2.currentRevision.id)).run?.id ?? "", 3 * 3600_000).catch((e) => ({ status: String(e) }));
const run3 = await qa.waitRun(f.owner, (await qa.generateRun(f.owner, B3.currentRevision.id)).run?.id ?? "", 3 * 3600_000).catch((e) => ({ status: String(e) }));
t.ok(run2.status && !/failed|Error/.test(run2.status) && run3.status && !/failed|Error/.test(run3.status), "101: B2 and B3 generated", { r2: run2.status, r3: run3.status });
const sub = await qa.call(f.owner, "POST", `/revisions/${B3.currentRevision.id}/submit`, { reviewerIds: [f.approver.id], notModelledConfirmed: true });
t.ok(sub.status === 200 && sub.body.status === "in_review", "101: B3 is in review", { status: sub.status, code: lib.code(sub), rev: sub.body?.status });
const D2doc = { ...D1.doc, entries: [...D1.doc.entries, { id: "e2", field: "type_name", match: { exact: "QA 101 slab" }, term: "concrete", source: "user" }] };
await qa.call(f.libed, "PUT", `/presets/${D.id}/draft`, { doc: D2doc });
const D2 = (await lib.publish(f.libed, D.id, "v2")).body;
t.ok(D2?.number === 2, "101: dictionary v2 published", D2?.number);
// BR-07: publishing alone changed no revision.
for (const b of [B1, B2, B3]) {
  const now = await qa.must(f.owner, "GET", `/boqs/${b.id}`);
  t.ok(now.currentRevision.inputs.dictionaryVersionIds.includes(D1.id) && now.newPresetVersionsAvailable === true, `101: ${b.name} still uses v1 after the publish, marked "newer version" (BR-07)`, { v1: now.currentRevision.inputs.dictionaryVersionIds.includes(D1.id), newer: now.newPresetVersionsAvailable });
}
// 1. Usage (API and UI): every project by name; the library editor opens only the projects they are on.
const usage = await qa.must(f.libed, "GET", `/presets/${D.id}/usage`);
await qa.evidence("QA-S-101-usage", usage);
t.ok(usage.length === 3 && usage.some((u) => u.projectId === P1.id && u.member === false) && usage.filter((u) => u.projectId === P2.id).every((u) => u.member === true), "101: usage lists B1–B3 with project names; P1 not openable by the library editor (D-26)", usage.map((u) => `${u.projectName}/${u.boqName}:${u.revisionStatus}:v${u.presetVersionNumber}:${u.member}`));
const memberUsage = await qa.call(f.member, "GET", `/presets/${D.id}/usage`);
t.ok(memberUsage.status === 200 && memberUsage.body.length === 0 || memberUsage.status === 403, "101: a member not on the projects sees no usage rows", { status: memberUsage.status, n: memberUsage.body?.length });
await page.goto(`${qa.APP}/${f.org.slug}/library/dictionary/${D.id}?tab=usage`);
await page.getByTestId("preset-usage").waitFor({ timeout: 30_000 });
const rowsUi = await page.getByTestId("usage-row").count();
const p1Link = await page.locator(`[data-testid=usage-row][data-boq='${B1.id}'] a`).count();
await qa.shot(page, "QA-S-101-usage");
t.ok(rowsUi === 3 && p1Link === 0, "101: the Usage tab lists 3 BoQs; the one in a project the editor is not on has no link", { rowsUi, p1Link });
// 2. Move working BoQs to v2 with project defaults (UI, library editor).
await page.getByTestId("move-defaults").check();
await page.getByTestId("move-to-latest-run").click();
await page.getByTestId("move-result").waitFor({ timeout: 30_000 });
const moveText = await page.getByTestId("move-result").innerText();
await qa.shot(page, "QA-S-101-move-result");
const b2 = await qa.must(f.owner, "GET", `/boqs/${B2.id}`), b3 = await qa.must(f.owner, "GET", `/boqs/${B3.id}`), b1 = await qa.must(f.owner, "GET", `/boqs/${B1.id}`);
t.ok(b2.currentRevision.inputs.dictionaryVersionIds.includes(D2.id) && !b2.currentRevision.inputs.dictionaryVersionIds.includes(D1.id), "101: B2 (working) moved to v2", b2.currentRevision.inputs.dictionaryVersionIds);
t.ok(b3.currentRevision.inputs.dictionaryVersionIds.includes(D1.id) && b3.currentRevision.status === "in_review", "101: B3 (in review) skipped and still in review", { status: b3.currentRevision.status });
t.ok(/review/i.test(moveText), "101: the result lists the BoQ in review as skipped", moveText.replace(/\s+/g, " ").slice(0, 300));
t.ok(b1.currentRevision.inputs.dictionaryVersionIds.includes(D1.id), "101: B1 in a project the library editor can't see is not moved by them", b1.currentRevision.inputs.dictionaryVersionIds);
// The lead (owner) moves the rest, with project defaults.
const mv = await qa.call(f.owner, "POST", `/presets/${D.id}/move-to-latest`, { projectDefaults: true });
await qa.evidence("QA-S-101-move-owner", mv.body);
const b1b = await qa.must(f.owner, "GET", `/boqs/${B1.id}`);
const p1b = await qa.must(f.owner, "GET", `/projects/${P1.id}`);
t.ok(mv.status === 200 && b1b.currentRevision.inputs.dictionaryVersionIds.includes(D2.id), "101: the owner's move gives B1 v2", { status: mv.status, moved: mv.body?.moved?.length, skipped: mv.body?.skipped });
t.ok(p1b.defaults.dictionaryVersionIds.includes(D2.id) && !p1b.defaults.dictionaryVersionIds.includes(D1.id), "101: P1's default moved to v2 with projectDefaults", p1b.defaults.dictionaryVersionIds);
// 3. Runs before the move keep v1; a new Generate uses v2.
const oldRun = await qa.must(f.owner, "GET", `/runs/${run2.id}`);
t.ok(JSON.stringify(oldRun.snapshotVersions ?? {}).includes(D1.id), "101: B2's run before the move keeps v1 in its snapshot", oldRun.snapshotVersions);
const newRun = await qa.waitRun(f.libed, (await qa.generateRun(f.libed, b2.currentRevision.id)).run.id, 3 * 3600_000);
t.ok(JSON.stringify(newRun.snapshotVersions ?? {}).includes(D2.id), "101: generating B2 now uses v2", newRun.snapshotVersions);
const noPub = (await lib.createPreset(f.libed, f.org.id, { kind: "dictionary", name: "QA 101 unpublished", start: { mode: "empty" } })).preset;
const mvNone = await qa.call(f.libed, "POST", `/presets/${noPub.id}/move-to-latest`, {});
t.ok(mvNone.status === 409 && lib.code(mvNone) === "no_published_version", "101: moving a preset with no version answers 409 no_published_version", { status: mvNone.status, code: lib.code(mvNone) });
const mvMember = await qa.call(f.member, "POST", `/presets/${D.id}/move-to-latest`, {});
t.ok(mvMember.status === 403 || (mvMember.status === 200 && (mvMember.body.moved ?? []).length === 0), "101: a member moves nothing", { status: mvMember.status, moved: mvMember.body?.moved?.length });
t.ok(ctx.qa.problems().length === 0 && octx.qa.problems().length === 0, "100/101: screens without console errors or 5xx", [...ctx.qa.problems(), ...octx.qa.problems()].slice(0, 5));
await browser.close();
const res = t.done();
process.exit(res === "pass" ? 0 : 1);
