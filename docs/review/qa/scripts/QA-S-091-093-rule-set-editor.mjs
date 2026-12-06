// QA-S-091 · Rule set editor: autosave, check, publish with a note, versions (library_editor, UI + API).
// QA-S-092 · Preview a draft on a project model (library_editor; member as viewer of the project).
// QA-S-093 · Slot rename, item texts "Reads as", rename an id everywhere (library_editor, UI + API).
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-091-093");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-091", "QA LIB 091", { people: ["libed", "member"] });
// P-lib with S05 (parse runs in the background while the editor checks run).
const project = await qa.createProject(f.owner, f.org.id, "P-lib 091");
await lib.addToProject(f.owner, project.id, f.libed, "estimator");
await lib.addToProject(f.owner, project.id, f.member, "viewer");
const modelP = lib.modelWith(f.owner, project.id, "S05", "Duplex A");

const am = await lib.presetBySlug(f.libed, f.org.id, "as-modelled", "rule_set");
const { preset: rs } = await lib.createPreset(f.libed, f.org.id, { kind: "rule_set", name: "QA 091 house rules", start: { mode: "patch", fromVersionId: am.latestPublishedVersion.id } });
let d = await lib.draftOf(f.libed, rs.id);

// ------------------------------------------------------------------------------------------------- QA-S-091
// 1. Settings, a company item (derived, readable formula), a by-hand item: saved and checked.
const good = {
  ...d.doc,
  params: { wall_unit: { value: "volume" } },
  derived: [{ id: "qa_wall_paint", label: "QA paint to walls", from: ["walls"], scope: "line", quantity: "src.qty * 2", unit: "m2", description: "QA paint to walls, two faces" }],
  manual: [{ id: "qa_cleaning", kind: "other", description: "QA final cleaning", unit: "item", quantity: 1 }],
};
let r = await lib.saveDraft(f.libed, rs.id, good, d.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "091: a draft with a setting, a derived item and a by-hand item saves and checks clean", { status: r.status, problems: r.body?.problems });
const etag1 = r.body?.etag;
t.ok(etag1 && etag1 !== d.etag, "091: each save moves the draft's ETag", { before: d.etag, after: etag1 });
// Stale ETag: a second writer with the old ETag.
const stale = await lib.saveDraft(f.libed, rs.id, good, d.etag);
t.ok(stale.status === 409 && lib.code(stale) === "draft_conflict", "091: a save with an old ETag answers 409 draft_conflict", { status: stale.status, code: lib.code(stale) });

// 2. Errors: an unknown unit "pcs" and an unknown function.
const bad = { ...good, derived: [{ ...good.derived[0], unit: "pcs", quantity: "FOO(src.qty)" }] };
const check = await qa.call(f.libed, "POST", "/presets/check", { kind: "rule_set", doc: bad });
t.ok(check.status === 200 && check.body.ok === false && check.body.problems.some((p) => /pcs/.test(p)) && check.body.problems.some((p) => /FOO/i.test(p)), "091: the engine check names the unknown unit and the unknown function", check.body?.problems);
r = await lib.saveDraft(f.libed, rs.id, bad, etag1);
t.ok(r.status === 200 && r.body.problems.length >= 2, "091: a draft with problems is still saved (autosave) with its problems", r.body?.problems);
let etag = r.body.etag;
// No eval: a Python-looking payload is a problem, not executed.
const evil = await qa.call(f.libed, "POST", "/presets/check", { kind: "rule_set", doc: { ...good, derived: [{ ...good.derived[0], quantity: "__import__('os').system('echo hacked')" }] } });
t.ok(evil.status === 200 && evil.body.ok === false, "091: a Python expression is refused by the safe evaluator, never run (BR-01)", evil.body?.problems);
const div0 = await qa.call(f.libed, "POST", "/presets/check", { kind: "rule_set", doc: { ...good, derived: [{ ...good.derived[0], quantity: "src.qty / 0" }] } });
t.ok(div0.status === 200, "091: a division by zero in a formula is checked without a 500", { status: div0.status, ok: div0.body?.ok, problems: div0.body?.problems });
const pub409 = await lib.publish(f.libed, rs.id, "should not publish");
t.ok(pub409.status === 409 && lib.code(pub409) === "draft_has_problems", "091: publishing a draft with problems answers 409 draft_has_problems", { status: pub409.status, code: lib.code(pub409) });

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.libed);
const page = await ctx.newPage();
await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${rs.id}`);
await page.getByTestId("rule-set-editor").waitFor({ timeout: 30_000 });
await page.waitForTimeout(1500);
const pageText = await page.getByTestId("preset-page").innerText();
t.ok(/pcs/.test(pageText) && /FOO/i.test(pageText), "091: the problems are shown on the page", pageText.match(/.*pcs.*/)?.[0]);
t.ok((await page.getByTestId("patch-note").count()) === 1 && /As modelled/.test(await page.getByTestId("patch-note").innerText()), "091: the patch says what it extends");
await qa.shot(page, "QA-S-091-problems", { fullPage: false });
await page.getByTestId("publish-open").click().catch(() => {});
const blocked = await page.getByTestId("publish-blocked").waitFor({ timeout: 5000 }).then(() => true, () => false);
t.ok(blocked, "091: the publish dialog is blocked while the draft has problems");
await page.keyboard.press("Escape");
// Fix by API, reload, autosave through the UI (leave out an item) and publish with a note in the dialog.
d = await lib.draftOf(f.libed, rs.id);
r = await lib.saveDraft(f.libed, rs.id, good, d.etag);
await page.reload();
await page.getByTestId("rule-set-editor").waitFor({ timeout: 30_000 });
await page.getByTestId("rule-tab-items").click();
await page.waitForTimeout(800);
const puts = [];
page.on("request", (req) => { if (req.method() === "PUT" && req.url().includes(`/presets/${rs.id}/draft`)) puts.push(Date.now()); });
const checks = [];
page.on("request", (req) => { if (req.method() === "POST" && req.url().endsWith("/presets/check")) checks.push(Date.now()); });
// Select another item than walls (the derived item reads walls), then leave it out.
const rowNames = await page.getByTestId("row").allInnerTexts();
const pick = rowNames.findIndex((x, i) => i > 0 && /furniture|railing|curtain/i.test(x));
await page.getByTestId("row").nth(pick > 0 ? pick : 3).click();
await page.waitForTimeout(500);
const leaveOut = page.getByTestId("leave-out").first();
const hasLeaveOut = (await leaveOut.count()) > 0;
if (hasLeaveOut) await leaveOut.click();
await page.waitForTimeout(4000);
t.ok(hasLeaveOut && puts.length >= 1, "091: an edit in the editor autosaves (PUT …/draft)", { puts: puts.length, checks: checks.length });
d = await lib.draftOf(f.libed, rs.id);
t.ok((d.doc.remove ?? []).length === 1 && !d.doc.remove.includes("walls"), "091: the left-out item is saved in the patch's remove list", { remove: d.doc.remove, problems: d.problems });
await page.waitForTimeout(1500);
await page.getByTestId("publish-open").click();
await page.getByTestId("publish-dialog").waitFor();
await page.getByTestId("publish-note").waitFor({ timeout: 10_000 });
t.ok(await page.getByTestId("publish-confirm").isDisabled(), "091: Publish needs a change note");
await page.locator("#publish-note").fill("QA v1: walls by volume, paint, cleaning");
await page.getByTestId("publish-confirm").click();
await page.waitForTimeout(2500);
let p = await qa.must(f.libed, "GET", `/presets/${rs.id}`);
t.ok(p.latestPublishedVersion?.number === 1 && p.latestPublishedVersion.changeNote === "QA v1: walls by volume, paint, cleaning" && !p.draft, "091: v1 published with its note; no draft left", p.latestPublishedVersion);
t.ok(p.latestPublishedVersion?.publishedBy?.id === f.libed.id, "091: v1 keeps who published it", p.latestPublishedVersion?.publishedBy);
// Publishing again with no draft.
const noDraft = await lib.publish(f.libed, rs.id, "again");
t.ok(noDraft.status === 409 || noDraft.status === 404, "091: publishing without a draft is refused", { status: noDraft.status, code: lib.code(noDraft) });
const emptyNote = await (async () => { const dd = await qa.call(f.libed, "PUT", `/presets/${rs.id}/draft`, { doc: { ...good, params: { wall_unit: { value: "area" } } } }); return qa.call(f.libed, "POST", `/presets/${rs.id}/publish`, { changeNote: "" }); })();
t.ok(emptyNote.status === 400, "091: an empty change note is refused (400)", { status: emptyNote.status, code: lib.code(emptyNote) });
// v2 changes a setting and drops the by-hand item.
d = await lib.draftOf(f.libed, rs.id);
r = await lib.saveDraft(f.libed, rs.id, { ...d.doc, params: { wall_unit: { value: "area" }, include_prelims: { value: false } }, manual: [] }, d.etag);
const v2 = await lib.publish(f.libed, rs.id, "QA v2: walls by area, no preliminaries, no cleaning");
t.ok(v2.status === 200 && v2.body.number === 2, "091: v2 published", { status: v2.status, n: v2.body?.number });
// Versions: compare v1 and v2; open v1.
const versions = await qa.must(f.libed, "GET", `/presets/${rs.id}/versions`);
t.ok(versions.filter((v) => v.status === "published").map((v) => v.number).sort().join(",") === "1,2", "091: the versions list v1 and v2", versions.map((v) => `${v.number}:${v.status}`));
await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${rs.id}?tab=versions`);
await page.getByTestId("versions-table").waitFor({ timeout: 30_000 });
const picks = page.getByTestId("version-pick");
await picks.nth(0).check();
await picks.nth(1).check();
await page.getByTestId("compare-versions").click();
await page.getByTestId("version-diff").waitFor({ timeout: 30_000 });
await page.waitForTimeout(1000);
const diffText = await page.getByTestId("version-diff").innerText();
await qa.shot(page, "QA-S-091-compare", { fullPage: true });
t.ok(/qa_cleaning|cleaning/i.test(diffText) && /wall|prelim/i.test(diffText), "091: the comparison lists the rules and settings changed", diffText.slice(0, 300));
const v1 = versions.find((v) => v.number === 1);
await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${rs.id}?tab=versions&version=${v1.id}`);
const viewOk = await page.getByTestId("version-view").waitFor({ timeout: 20_000 }).then(() => true, () => false);
t.ok(viewOk, "091: v1 opens read-only in the Versions tab");
const v1body = await qa.must(f.libed, "GET", `/preset-versions/${v1.id}`);
t.ok(v1body.doc.manual?.[0]?.id === "qa_cleaning" && v1body.doc.params.wall_unit.value === "volume", "091: v1's document is unchanged by v2", v1body.doc.params);
// 5. Discard a later draft.
d = await qa.must(f.libed, "GET", `/preset-versions/${(await qa.must(f.libed, "GET", `/presets/${rs.id}`)).latestPublishedVersion.id}`);
r = await qa.call(f.libed, "PUT", `/presets/${rs.id}/draft`, { doc: { ...d.doc, params: { ...d.doc.params, wall_unit: { value: "volume_from_thickness" } } } });
t.ok(r.status === 200 && r.body.status === "draft", "091: a new draft after v2", { status: r.status, base: r.body?.baseNumber });
const disc = await qa.call(f.libed, "DELETE", `/presets/${rs.id}/draft`);
p = await qa.must(f.libed, "GET", `/presets/${rs.id}`);
t.ok(disc.status === 204 && !p.draft && p.latestPublishedVersion.number === 2, "091: discarding returns to the latest version (v2)", { status: disc.status, draft: !!p.draft });
const disc2 = await qa.call(f.libed, "DELETE", `/presets/${rs.id}/draft`);
t.ok(disc2.status === 204 || disc2.status === 404, "091: discarding again is harmless", disc2.status);
const memberSave = await qa.call(f.member, "PUT", `/presets/${rs.id}/draft`, { doc: d.doc });
t.ok(memberSave.status === 403, "091: a member can't save a draft of a company preset", memberSave.status);

// ------------------------------------------------------------------------------------------------- QA-S-092
const { model, version } = await modelP;
t.ok(version.status === "ready", "092: P-lib's S05 version is ready", version.status);
// A draft that changes the wall rule.
d = await qa.must(f.libed, "GET", `/preset-versions/${p.latestPublishedVersion.id}`);
r = await qa.call(f.libed, "PUT", `/presets/${rs.id}/draft`, { doc: { ...d.doc, params: { ...d.doc.params, wall_unit: { value: "volume" } } } });
await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${rs.id}`);
await page.getByTestId("preview-panel").waitFor({ timeout: 30_000 });
await page.getByTestId("preview-project").selectOption(project.id).catch(() => {});
await page.waitForTimeout(800);
await page.getByTestId("preview-model").selectOption(model.id).catch(() => {});
await page.waitForTimeout(800);
// Project → model → ready version (model-version-picker.tsx); choosing the version starts the preview.
await page.getByTestId("preview-version").locator(`option[value="${version.id}"]`).waitFor({ state: "attached", timeout: 30_000 }).catch(() => {});
await page.getByTestId("preview-version").selectOption(version.id).catch(() => {});
const sse = [];
page.on("request", (req) => { if (/events|stream|sse/i.test(req.url())) sse.push(req.url()); });
let t0 = Date.now();
// Choosing the model starts the preview (the button is disabled while it runs); click only when it is idle.
await page.waitForTimeout(1500);
if (await page.getByTestId("preview-run").isEnabled()) await page.getByTestId("preview-run").click();
const done = await page.locator("[data-testid=preview-panel][data-state=done]").waitFor({ timeout: 3 * 3600_000 }).then(() => true, () => false);
const previewText = done ? await page.getByTestId("preview-panel").innerText() : "";
t.ok(done && /m3/.test(previewText) && /changed/.test(previewText), "092: the preview runs and shows the walls in m3 beside the editor, against the published version", { ms: Date.now() - t0, summary: previewText.match(/\d+ lines.*/)?.[0] });
await qa.shot(page, "QA-S-092-preview", { fullPage: false });
const ev = qa.rows(`SELECT kind, duration_ms FROM usage_events WHERE org_id = ${qa.quote(f.org.id)} AND kind = 'preview'`);
t.ok(ev.length >= 1, "092: the preview wrote a usage event of kind preview", ev);
// The member (viewer on P-lib): draft preview 403, published preview allowed.
const memberDraft = await qa.call(f.member, "POST", `/presets/${rs.id}/preview`, { draft: true, modelVersionIds: [version.id] });
// The plan expects 403 (A-35), but D97 keeps P54 Q43: a saved draft may be previewed by any project role
// (permissions.md "Library: preview a preset … any project role"); only unsaved dictionaries need edit rights.
t.ok(memberDraft.status === 202, "092: a member (viewer of the project) previews the saved draft (P54 Q43, D97; the plan's 403 predates it)", { status: memberDraft.status, code: lib.code(memberDraft) });
const memberPub = await qa.call(f.member, "POST", `/presets/${rs.id}/preview`, { draft: false, presetVersionId: p.latestPublishedVersion.id, modelVersionIds: [version.id] });
t.ok(memberPub.status === 202, "092: a member previews a published version on a project they can see (O16)", { status: memberPub.status, code: lib.code(memberPub) });
if (memberPub.status === 202) {
  const job = await lib.waitJob(f.member, memberPub.body.id);
  t.ok(job.status === "succeeded" || job.status === "done" || job.status === "completed", "092: the member's preview job finishes", job.status);
}
// A model of a project the member can't see.
const other = await qa.createProject(f.owner, f.org.id, "Hidden 092");
const hidden = await qa.call(f.member, "POST", `/presets/${rs.id}/preview`, { draft: false, presetVersionId: p.latestPublishedVersion.id, modelVersionIds: [version.id.replace(/.$/, (c) => (c === "0" ? "1" : "0"))] });
t.ok(hidden.status === 404 || hidden.status === 403, "092: a preview on a model version the member can't see is refused", hidden.status);
const libedPrev = await qa.call(f.libed, "POST", `/presets/${rs.id}/preview`, { draft: true, modelVersionIds: [version.id] });
t.ok(libedPrev.status === 202, "092: the library editor previews the draft by API", libedPrev.status);
if (libedPrev.status === 202) await lib.waitJob(f.libed, libedPrev.body.id);
void other;

// ------------------------------------------------------------------------------------------------- QA-S-093
// Slot rename through the engine.
const full = (await qa.must(f.libed, "GET", `/preset-versions/${am.latestPublishedVersion.id}`)).doc;
const ren = await qa.call(f.libed, "POST", "/presets/rename-param", { doc: full, from: "wall_unit", to: "qa_wall_unit" });
const renStr = JSON.stringify(ren.body?.doc ?? ren.body);
t.ok(ren.status === 200 && !/"wall_unit"|p\.wall_unit\b|"param":"wall_unit"/.test(renStr) && /qa_wall_unit/.test(renStr), "093: the slot rename rewrites the key, {param} refs and p.<slot> uses", { status: ren.status });
const lit = await qa.call(f.libed, "POST", "/presets/rename-param", { doc: { ...full, items: [{ ...full.items[0], description: 'Text wall_unit and p.wall_unit {IF(p.wall_unit = "wall_unit", "a", "b")}' }, ...full.items.slice(1)] }, from: "wall_unit", to: "qa_wall_unit" });
const litDesc = (lit.body?.doc ?? lit.body)?.items?.[0]?.description;
t.ok(typeof litDesc === "string" && /"wall_unit"/.test(litDesc) && /p\.qa_wall_unit/.test(litDesc), "093: string literals stay; expressions in template blanks are renamed", litDesc);
const badRen = await qa.call(f.libed, "POST", "/presets/rename-param", { doc: full, from: "wall_unit", to: "1bad-name" });
t.ok(badRen.status === 400, "093: an invalid slot name is refused (400)", badRen.status);
const clashRen = await qa.call(f.libed, "POST", "/presets/rename-param", { doc: full, from: "wall_unit", to: "wall_surface" });
t.ok(clashRen.status === 400 || clashRen.status === 409 || (clashRen.status === 200 && (clashRen.body?.problems ?? []).length > 0), "093: renaming a slot onto an existing slot is refused or flagged", { status: clashRen.status, wallUnitLeft: !!(clashRen.body?.doc ?? {}).params?.wall_unit, wallSurface: JSON.stringify((clashRen.body?.doc ?? {}).params?.wall_surface ?? null).slice(0, 120), problems: clashRen.body?.problems });
// Item texts "Reads as" without a preview, and with a line's values.
const sample = await qa.call(f.libed, "POST", "/presets/item-texts/sample", { items: [
  { template: "Wall {type_name}, {thickness*1000} mm" },
  { template: "Wall {type_name}, {thickness*1000} mm", line: { keys: { type_name: "Basic Wall:Brick", thickness: 0.29 }, unit: "m2", quantity: 12.5 } },
  { template: "Bad {unknown_function(1)}" },
] });
const s0 = JSON.stringify(sample.body?.results?.[0]);
const s1 = JSON.stringify(sample.body?.results?.[1]);
await qa.evidence("QA-S-093-item-text-samples", { status: sample.status, results: sample.body?.results });
t.ok(sample.status === 200 && /type_name/.test(s0), "093: \"Reads as\" splits a template into text and blanks without a preview run", s0?.slice(0, 200));
t.ok(/Brick/.test(s1) && /290/.test(s1), "093: the sample fills blanks from a line's values", s1?.slice(0, 200));
// Rename an item id everywhere: a full company rule set and a "Based on it" clone.
const { preset: base } = await lib.createPreset(f.libed, f.org.id, { kind: "rule_set", name: "QA 093 base", start: { mode: "copy", fromVersionId: am.latestPublishedVersion.id } });
let baseV = await lib.publish(f.libed, base.id, "QA 093 base v1");
const { preset: clone } = await lib.createPreset(f.libed, f.org.id, { kind: "rule_set", name: "QA 093 clone", start: { mode: "patch", fromVersionId: baseV.body.id } });
let cd = await lib.draftOf(f.libed, clone.id);
r = await lib.saveDraft(f.libed, clone.id, { ...cd.doc, derived: [{ id: "qa_from_walls", label: "QA from walls", from: ["walls"], scope: "line", quantity: 'src.qty + LINES("walls") * 0', unit: "m2", description: "QA from walls" }] }, cd.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "093: the clone uses the base's item (derived from walls, LINES(\"walls\"))", r.body?.problems);
await lib.publish(f.libed, clone.id, "QA 093 clone v1");
const plan = await qa.call(f.libed, "POST", `/presets/${base.id}/rename-id`, { what: "rule", from: "walls", to: "qa_walls", apply: false });
await qa.evidence("QA-S-093-rename-plan", plan.body);
t.ok(plan.status === 200 && plan.body.applied === false && plan.body.documents.some((x) => x.presetId === clone.id), "093: the rename lists each preset it changes (the base and its clone)", plan.body?.documents?.map((x) => `${x.name}:${x.relation}:${x.status}`));
const applied = await qa.call(f.libed, "POST", `/presets/${base.id}/rename-id`, { what: "rule", from: "walls", to: "qa_walls", apply: true });
t.ok(applied.status === 200 && applied.body.applied === true, "093: rename applied", applied.body?.documents?.map((x) => `${x.name}:${x.status}`));
const baseDraft = await lib.draftOf(f.libed, base.id);
const cloneDraft = await lib.draftOf(f.libed, clone.id);
t.ok(baseDraft?.doc.items.some((i) => i.id === "qa_walls") && !baseDraft.doc.items.some((i) => i.id === "walls"), "093: the base's item is renamed in a draft (not published)");
const cloneStr = JSON.stringify(cloneDraft?.doc ?? {});
t.ok(cloneDraft && /qa_walls/.test(cloneStr) && !/"walls"/.test(cloneStr), "093: the clone's references (from, LINES) are rewritten in its draft", cloneStr.match(/"from":\[[^\]]*\]|LINES\([^)]*\)/g));
t.ok((await qa.must(f.libed, "GET", `/presets/${base.id}`)).latestPublishedVersion.number === 1, "093: nothing is published by a rename");
const taken = await qa.call(f.libed, "POST", `/presets/${base.id}/rename-id`, { what: "rule", from: "qa_walls", to: "slabs", apply: false });
t.ok(taken.status === 409 && lib.code(taken) === "id_taken", "093: renaming to an id in use answers 409 id_taken", { status: taken.status, code: lib.code(taken), message: taken.body?.message });
const inherited = await qa.call(f.libed, "POST", `/presets/${clone.id}/rename-id`, { what: "rule", from: "slabs", to: "qa_slabs", apply: false });
t.ok(inherited.status === 409 && lib.code(inherited) === "id_inherited", "093: renaming an inherited id answers 409 id_inherited", { status: inherited.status, code: lib.code(inherited) });
const missing = await qa.call(f.libed, "POST", `/presets/${base.id}/rename-id`, { what: "rule", from: "no_such_item", to: "x_item", apply: false });
t.ok(missing.status === 400 || missing.status === 404 || missing.status === 409, "093: renaming an id that doesn't exist is refused", { status: missing.status, code: lib.code(missing) });
const memberRen = await qa.call(f.member, "POST", `/presets/${base.id}/rename-id`, { what: "rule", from: "qa_walls", to: "y_walls", apply: true });
t.ok(memberRen.status === 403, "093: a member can't rename", memberRen.status);
// The dialog: rename everywhere in the UI warns that line edits, answers and decisions stop matching.
await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${base.id}`);
await page.getByTestId("rule-set-editor").waitFor({ timeout: 30_000 });
await page.getByTestId("rule-tab-items").click();
await page.waitForTimeout(800);
let dialogOk = false, warning = "";
const renameBtn = page.getByTestId("rename-everywhere").first();
if (await renameBtn.count() === 0) {
  // The button may sit inside an opened item row.
  await page.locator("[data-testid=items-tab] summary, [data-testid=items-tab] button[aria-expanded=false]").first().click().catch(() => {});
  await page.waitForTimeout(500);
}
if (await page.getByTestId("rename-everywhere").count()) {
  await page.getByTestId("rename-everywhere").first().click();
  await page.getByTestId("rename-id-dialog").waitFor({ timeout: 10_000 });
  warning = await page.getByTestId("rename-id-warning").innerText().catch(() => "");
  await page.getByTestId("rename-id-to").fill("qa_renamed_in_ui");
  await page.getByTestId("rename-id-check").click();
  dialogOk = await page.getByTestId("rename-id-plan").waitFor({ timeout: 15_000 }).then(() => true, () => false);
  await qa.shot(page, "QA-S-093-rename-dialog");
}
t.ok(dialogOk && /answer|decision|edit/i.test(warning), "093: the rename dialog lists the plan and warns that edits, answers and decisions keyed by the old id stop matching", warning);
t.ok(ctx.qa.problems().length === 0, "091-093: editor screens without console errors or 5xx", ctx.qa.problems().slice(0, 6));
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
