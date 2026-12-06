// QA-S-094 · Stale draft, draft conflict and rebase (two library editors, UI two contexts + API).
// QA-S-095 · Rebase a "Based on it" clone on its original's latest version (library_editor, UI + API).
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-094/095");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-094", "QA LIB 094", { people: ["libed", "libed2"] });
const A = f.libed, B = f.libed2;
const project = await qa.createProject(f.owner, f.org.id, "P-lib 094");

const entry = (id, raw, term) => ({ id, field: "type_name", match: { exact: raw }, term, source: "user" });
const seed = await lib.presetBySlug(A, f.org.id, "global-seed", "dictionary");
const seedDoc = (await qa.must(A, "GET", `/preset-versions/${seed.latestPublishedVersion.id}`)).doc;
const terms = seedDoc.terms.map((x) => x.id);
const [T1, T2, T3] = [terms.find((x) => /brick/.test(x)) ?? terms[0], terms.find((x) => /concrete/.test(x)) ?? terms[1], terms.find((x) => /timber|wood/.test(x)) ?? terms[2]];

// A published dictionary v1.
const { preset: dict, draft: d0 } = await lib.createPreset(A, f.org.id, { kind: "dictionary", name: "QA 094 names", start: { mode: "empty" } });
let r = await lib.saveDraft(A, dict.id, { ...d0.doc, entries: [entry("e1", "QA Brick 1", T1), entry("e2", "QA Wall 2", T2)] }, d0.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "094: dictionary draft with two entries", r.body?.problems);
r = await lib.publish(A, dict.id, "v1");
t.ok(r.status === 200 && r.body.number === 1, "094: dictionary v1 published", r.status);

// ---------------------------------------------------------------------------- 1. two editors on one draft (UI)
const v1doc = r.body.doc;
r = await qa.call(A, "PUT", `/presets/${dict.id}/draft`, { doc: { ...v1doc, entries: [...v1doc.entries, entry("e3", "QA Timber 3", T3)] } });
t.ok(r.status === 200 && r.body.baseNumber === 1, "094: A's draft starts from v1", { base: r.body?.baseNumber });
const browser = await chromium.launch();
const ctxA = await qa.signedInContext(browser, A);
const ctxB = await qa.signedInContext(browser, B);
const pa = await ctxA.newPage();
const pb = await ctxB.newPage();
async function openJson(page) {
  await page.goto(`${qa.APP}/${f.org.slug}/library/dictionary/${dict.id}`);
  await page.getByTestId("dictionary-editor").waitFor({ timeout: 30_000 });
  await page.getByTestId("dict-tab-advanced").click();
  await page.getByTestId("dict-advanced-json").click();
  await page.getByTestId("json-tab").waitFor();
}
await openJson(pa);
await openJson(pb);
async function editJson(page, fn) {
  const area = page.locator("[data-testid=json-tab] textarea");
  const doc = JSON.parse(await area.inputValue());
  await area.fill(JSON.stringify(fn(doc), null, 2));
  await page.getByTestId("json-apply").click();
}
await editJson(pa, (doc) => ({ ...doc, entries: doc.entries.map((e) => (e.id === "e1" ? { ...e, note: "A was here" } : e)) }));
await pa.waitForTimeout(4000);
await editJson(pb, (doc) => ({ ...doc, entries: doc.entries.map((e) => (e.id === "e2" ? { ...e, note: "B was here" } : e)) }));
const conflictShown = await pb.getByTestId("draft-conflict").waitFor({ timeout: 15_000 }).then(() => true, () => false);
await qa.shot(pb, "QA-S-094-B-draft-conflict");
t.ok(conflictShown, "094: the stale writer (B) gets the draft-conflict dialog (409 draft_conflict)");
let cur = await lib.draftOf(A, dict.id);
t.ok(cur.doc.entries.find((e) => e.id === "e1")?.note === "A was here" && !cur.doc.entries.find((e) => e.id === "e2")?.note, "094: A's save stands; B's did not overwrite it");
if (conflictShown) {
  await pb.getByTestId("conflict-reload").click();
  await pb.waitForTimeout(1500);
  const bDoc = JSON.parse(await pb.locator("[data-testid=json-tab] textarea").inputValue().catch(() => "{}"));
  t.ok(bDoc.entries?.find((e) => e.id === "e1")?.note === "A was here", "094: \"Load theirs\" shows A's draft to B");
}
// The same over the API, both with the draft's current ETag.
cur = await lib.draftOf(A, dict.id);
const [sa, sb] = await Promise.all([lib.saveDraft(A, dict.id, cur.doc, cur.etag), lib.saveDraft(B, dict.id, cur.doc, cur.etag)]);
t.ok([sa.status, sb.status].sort().join(",") === "200,409", "094: two saves with the same ETag at once: one 200, one 409 draft_conflict", [sa.status, lib.code(sa), sb.status, lib.code(sb)]);
const noEtag = await qa.call(B, "PUT", `/presets/${dict.id}/draft`, { doc: cur.doc });
t.ok(noEtag.status === 200 || noEtag.status === 409 || noEtag.status === 428, "094: a save without If-Match is answered (last writer or a conflict), never a 500", noEtag.status);

// ---------------------------------------------------------------------------- 2. a promotion publishes v2
const dec = await qa.call(f.owner, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: "name:type_name:QA Promoted Block", kind: "unknown_name", answer: T2 }], addToProjectDictionary: false });
t.ok(dec.status === 200, "094: a name answer in a project", { status: dec.status, body: JSON.stringify(dec.body).slice(0, 200) });
const decisionId = dec.body?.decisions?.[0]?.id;
const promo = await qa.call(B, "POST", `/decisions/${decisionId}/promote`, { dictionaryPresetId: dict.id });
t.ok(promo.status === 200 && promo.body.number === 2, "094: promoting it publishes v2 of the dictionary", { status: promo.status, n: promo.body?.number, code: lib.code(promo) });
const promoted = (promo.body?.doc?.entries ?? []).find((e) => e.match?.exact === "QA Promoted Block" || JSON.stringify(e.match).includes("QA Promoted Block"));
t.ok(promoted, "094: v2 holds the promoted entry", promoted);
const afterPromo = await lib.draftOf(A, dict.id);
t.ok(afterPromo.baseNumber === 1 || (afterPromo.doc.entries ?? []).some((e) => JSON.stringify(e.match).includes("QA Promoted Block")), "094: the open draft is behind v2 (or took the promoted entry into it)", { base: afterPromo.baseNumber });

// ---------------------------------------------------------------------------- 3. A publishes
// A's draft changed e1 and e3; v2 only added an entry: a dictionary merges (no conflict) and lists what it took.
const pubA = await lib.publish(A, dict.id, "A's changes after the promotion");
const v3 = pubA.body;
t.ok(pubA.status === 200 && (v3.doc.entries ?? []).some((e) => JSON.stringify(e.match).includes("QA Promoted Block")), "094: A's publish keeps the promoted entry (never dropped)", { status: pubA.status, code: lib.code(pubA), merged: v3?.merged, n: v3?.number });
// A promotion of a name the open draft changed: the promotion writes its entry into the draft too (A-43).
const promotedId = promoted?.id;
let latestDoc = v3.doc;
let dA = await qa.call(A, "PUT", `/presets/${dict.id}/draft`, { doc: { ...latestDoc, entries: latestDoc.entries.map((e) => (e.id === promotedId ? { ...e, term: T1, note: "A's own choice" } : e)) } });
const dec2 = await qa.call(f.owner, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: "name:type_name:QA Promoted Block", kind: "unknown_name", answer: T3 }], addToProjectDictionary: false });
const promo2 = await qa.call(B, "POST", `/decisions/${dec2.body?.decisions?.[0]?.id}/promote`, { dictionaryPresetId: dict.id });
t.ok(promo2.status === 200, "094: promoting a changed answer for the same name publishes the next version", { status: promo2.status, n: promo2.body?.number, code: lib.code(promo2) });
const afterPromo2 = await lib.draftOf(A, dict.id);
const draftEntry = afterPromo2.doc.entries.find((e) => e.id === promotedId);
await qa.evidence("QA-S-094-promotion-into-draft", { aDraftBefore: { term: T1, note: "A's own choice" }, promotedTerm: T3, draftAfter: draftEntry, draftEtagMoved: afterPromo2.etag !== dA.body?.etag });
t.ok(afterPromo2.etag !== dA.body?.etag, "094: the promotion moves the open draft's ETag, so A's editor gets draft_conflict on its next save", { before: dA.body?.etag, after: afterPromo2.etag });
// Entry by entry rebase (E-36): a draft opened before a version that changed the same entry. One draft per preset and
// promotions writing into it make this rare; simulate "A's tab opened at vX" by moving the draft's stored base back.
const vx = await (async () => { await qa.call(A, "DELETE", `/presets/${dict.id}/draft`); const lt = (await qa.must(A, "GET", `/presets/${dict.id}`)).latestPublishedVersion; const doc = (await qa.must(A, "GET", `/preset-versions/${lt.id}`)).doc;
  await qa.call(A, "PUT", `/presets/${dict.id}/draft`, { doc: { ...doc, entries: doc.entries.map((e) => (e.id === "e2" ? { ...e, term: T1 } : e)) } }); return (await lib.publish(A, dict.id, "vX: e2 to T1")).body; })();
const vy = await (async () => { await qa.call(A, "PUT", `/presets/${dict.id}/draft`, { doc: { ...vx.doc, entries: vx.doc.entries.map((e) => (e.id === "e2" ? { ...e, term: T2 } : e)) } }); return (await lib.publish(A, dict.id, "vY: e2 back to T2")).body; })();
await qa.call(A, "PUT", `/presets/${dict.id}/draft`, { doc: { ...vy.doc, entries: vy.doc.entries.map((e) => (e.id === "e2" ? { ...e, term: T3 } : e)) } });
qa.sql(`UPDATE preset_versions SET base_version_id = ${qa.quote(vx.id)} WHERE preset_id = ${qa.quote(dict.id)} AND status = 'draft'`);
const rb = await qa.call(A, "GET", `/presets/${dict.id}/draft/rebase`);
await qa.evidence("QA-S-094-draft-rebase", rb.body);
const conflictKeys = (rb.body?.conflicts ?? []).map((c) => c.key ?? c.id);
t.ok(rb.status === 200 && rb.body.behind === true && conflictKeys.includes("entries:e2"), "094: the draft is behind and lists entry e2, changed on both sides", { behind: rb.body?.behind, base: rb.body?.baseNumber, latest: rb.body?.latestNumber, conflicts: conflictKeys });
const pubStale = await lib.publish(A, dict.id, "should be stale");
t.ok(pubStale.status === 409 && lib.code(pubStale) === "draft_stale", "094: publishing it answers 409 draft_stale with the conflicts", { status: pubStale.status, code: lib.code(pubStale), details: pubStale.body?.details });
await pa.goto(`${qa.APP}/${f.org.slug}/library/dictionary/${dict.id}`);
const behindUi = await pa.getByTestId("draft-behind").waitFor({ timeout: 30_000 }).then(() => true, () => false);
t.ok(behindUi, "094: the editor says the draft is behind");
if (behindUi) {
  await qa.shot(pa, "QA-S-094-draft-behind");
  await pa.getByTestId("draft-rebase-open").click();
  await pa.getByTestId("draft-rebase-dialog").waitFor();
  const listed = await pa.getByTestId("draft-rebase-conflicts").innerText().catch(() => "");
  t.ok(/QA Wall 2|e2/.test(listed), "094: the rebase dialog lists the entry both changed, with both sides", listed.slice(0, 200));
  await qa.shot(pa, "QA-S-094-rebase-dialog");
  await pa.getByTestId("draft-rebase-all-mine").click();
  await pa.getByTestId("draft-rebase-confirm").click();
  await pa.waitForTimeout(2500);
  const after = await lib.draftOf(A, dict.id);
  t.ok(after.baseNumber === vy.number && after.doc.entries.find((e) => e.id === "e2")?.term === T3, "094: after the rebase (keep mine) the draft starts from the latest version with A's e2", { base: after.baseNumber, e2: after.doc.entries.find((e) => e.id === "e2")?.term });
  const pub2 = await lib.publish(A, dict.id, "after rebase");
  t.ok(pub2.status === 200, "094: the rebased draft publishes", { status: pub2.status, code: lib.code(pub2) });
}

// Rule set: keep mine / take theirs (another kind always stale when behind).
const am = await lib.presetBySlug(A, f.org.id, "as-modelled", "rule_set");
const { preset: rs, draft: rd0 } = await lib.createPreset(A, f.org.id, { kind: "rule_set", name: "QA 094 rules", start: { mode: "patch", fromVersionId: am.latestPublishedVersion.id } });
await lib.saveDraft(A, rs.id, { ...rd0.doc, params: { wall_unit: { value: "volume" } } }, rd0.etag);
const rv1 = await lib.publish(A, rs.id, "v1");
await qa.call(A, "PUT", `/presets/${rs.id}/draft`, { doc: { ...rv1.body.doc, params: { wall_unit: { value: "area" } } } });
// Somebody restores v1 as a new draft? One draft per preset: B saves a fresh version by discarding and publishing is not B's; use the owner's direct publish of a sibling draft is impossible. Make v2 by publishing A's draft, then a stale draft from v1 via restore.
const restoreBody = await qa.call(B, "POST", `/presets/${rs.id}/publish`, { changeNote: "B publishes the open draft (v2)" });
t.ok(restoreBody.status === 200 && restoreBody.body.number === 2, "094: B publishes the rule set's open draft as v2", restoreBody.status);
// A draft that started from v1 (a stale tab): saved with v1 as base through the API is not possible, so check the rebase answers for a current draft.
await qa.call(A, "PUT", `/presets/${rs.id}/draft`, { doc: { ...rv1.body.doc, params: { wall_unit: { value: "volume_from_thickness" } } } });
const rsRb = await qa.call(A, "GET", `/presets/${rs.id}/draft/rebase`);
t.ok(rsRb.status === 200 && rsRb.body.behind === false && (rsRb.body.conflicts ?? []).length === 0, "094: a rule-set draft from the latest version is not behind and lists no entry conflicts", rsRb.body);
const keepMine = await qa.call(A, "POST", `/presets/${rs.id}/draft/rebase`, { keep: "mine" });
t.ok(keepMine.status === 200 && keepMine.body.doc.params.wall_unit.value === "volume_from_thickness", "094: rebase of a draft that is not behind returns it unchanged", { status: keepMine.status });
// Make it behind: C publishes nothing… a promotion can't target a rule set, so move the stored base back to v1 (a draft opened before v2).
qa.sql(`UPDATE preset_versions SET base_version_id = ${qa.quote(rv1.body.id)} WHERE preset_id = ${qa.quote(rs.id)} AND status = 'draft'`);
const behind = await qa.call(A, "GET", `/presets/${rs.id}/draft/rebase`);
t.ok(behind.body?.behind === true, "094: a rule-set draft from v1 is behind v2", behind.body);
const stalePub = await lib.publish(A, rs.id, "stale");
t.ok(stalePub.status === 409 && lib.code(stalePub) === "draft_stale", "094: a behind rule-set draft answers 409 draft_stale on publish", { status: stalePub.status, code: lib.code(stalePub), details: stalePub.body?.details });
const theirs = await qa.call(A, "POST", `/presets/${rs.id}/draft/rebase`, { keep: "theirs" });
t.ok(theirs.status === 200 && theirs.body.doc.params.wall_unit.value === "area" && theirs.body.baseNumber === 2, "094: \"take theirs\" replaces the draft with v2's document, based on v2", { value: theirs.body?.doc?.params?.wall_unit?.value, base: theirs.body?.baseNumber });
t.ok(ctxA.qa.problems().filter((p) => !/409/.test(p.text)).length === 0 && ctxB.qa.problems().filter((p) => !/409/.test(p.text)).length === 0, "094: no console errors or 5xx (409s aside)", [...ctxA.qa.problems(), ...ctxB.qa.problems()].filter((p) => !/409/.test(p.text)).map((p) => `${p.kind} ${p.url} ${p.text.slice(0, 160)}`).slice(0, 6));

// ------------------------------------------------------------------------------------------------- QA-S-095
const { preset: orig } = await lib.createPreset(A, f.org.id, { kind: "rule_set", name: "QA 095 original", start: { mode: "copy", fromVersionId: am.latestPublishedVersion.id } });
const o1 = await lib.publish(A, orig.id, "original v1");
const { preset: clone, draft: c0 } = await lib.createPreset(A, f.org.id, { kind: "rule_set", name: "QA 095 clone", start: { mode: "patch", fromVersionId: o1.body.id } });
const numSlot = Object.entries((await qa.must(A, "GET", `/preset-versions/${o1.body.id}`)).doc.params).find(([, v]) => v.type === "number" && typeof v.value === "number")[0];
r = await lib.saveDraft(A, clone.id, { ...c0.doc, params: { wall_unit: { value: "volume" }, [numSlot]: { value: 1234 } } }, c0.etag);
const c1 = await lib.publish(A, clone.id, "clone v1");
t.ok(c1.status === 200 && c1.body.extendsVersionId === o1.body.id, "095: the clone v1 extends the original's v1", { ext: c1.body?.extendsVersionId });
// The original v2 changes the same two slots.
const o1doc = o1.body.doc;
await qa.call(A, "PUT", `/presets/${orig.id}/draft`, { doc: { ...o1doc, params: { ...o1doc.params, wall_unit: { ...o1doc.params.wall_unit, value: "volume_from_thickness" }, [numSlot]: { ...o1doc.params[numSlot], value: 4321 } } } });
const o2 = await lib.publish(A, orig.id, "original v2");
t.ok(o2.status === 200 && o2.body.number === 2, "095: the original publishes v2", o2.status);
// Q58 (TF-140): publishing the original gives the clone a draft extending v2 at once; discarding it leaves the clone on v1.
const autoDraft = await lib.draftOf(A, clone.id);
t.ok(autoDraft?.extendsVersionId === o2.body.id, "095: publishing the original gives the clone an automatic draft on v2 (Q58)", { ext: autoDraft?.extendsVersionId });
t.ok(autoDraft?.doc.params?.wall_unit?.value === "volume", "095: the automatic draft keeps the clone's change silently (known limitation TF-140: no conflicts listed)", autoDraft?.doc.params);
await qa.call(A, "DELETE", `/presets/${clone.id}/draft`);
const pr = await qa.call(A, "GET", `/presets/${clone.id}/parent-rebase`);
await qa.evidence("QA-S-095-parent-rebase", pr.body);
const keys = (pr.body?.conflicts ?? []).map((c) => c.key);
t.ok(pr.status === 200 && pr.body.behind === true && pr.body.pinnedNumber === 1 && pr.body.latestNumber === 2, "095: the clone is behind: based on v1, v2 is out", { behind: pr.body?.behind, pinned: pr.body?.pinnedNumber, latest: pr.body?.latestNumber });
t.ok(keys.includes("params:wall_unit") && keys.includes(`params:${numSlot}`), "095: the conflicts list both slots changed on both sides", keys);
const pc = await qa.signedInContext(browser, A);
const pg = await pc.newPage();
await pg.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${clone.id}`);
const behindShown = await pg.getByTestId("parent-behind").waitFor({ timeout: 30_000 }).then(() => true, () => false);
const behindText = behindShown ? await pg.getByTestId("parent-behind").innerText() : "";
t.ok(/QA 095 original version 1; version 2 is out/.test(behindText), "095: the clone reads \"Based on {name} version 1; version 2 is out\"", behindText.split("\n")[0]);
if (behindShown) {
  await pg.getByTestId("parent-rebase-open").click();
  await pg.getByTestId("parent-rebase-dialog").waitFor();
  const rows = pg.getByTestId("parent-rebase-conflict");
  t.ok((await rows.count()) === keys.length, "095: the dialog lists each conflict", await rows.count());
  await pg.locator("[data-testid=parent-rebase-conflict][data-key='params:wall_unit'] [data-testid=conflict-mine]").check();
  await pg.locator(`[data-testid=parent-rebase-conflict][data-key='params:${numSlot}'] [data-testid=conflict-theirs]`).check();
  await qa.shot(pg, "QA-S-095-parent-rebase-dialog");
  await pg.getByTestId("parent-rebase-confirm").click();
  await pg.waitForTimeout(3000);
}
const cd = await lib.draftOf(A, clone.id);
t.ok(cd && cd.extendsVersionId === o2.body.id, "095: the clone's draft now extends the original's v2", { ext: cd?.extendsVersionId, o2: o2.body.id });
t.ok(cd?.doc.params?.wall_unit?.value === "volume" && !cd?.doc.params?.[numSlot], `095: one change kept (wall unit), the other taken from the original (${numSlot})`, cd?.doc.params);
t.ok(cd?.problems?.length === 0, "095: the rebased draft is checked clean", cd?.problems);
t.ok((await qa.must(A, "GET", `/presets/${clone.id}`)).latestPublishedVersion.number === 1, "095: nothing published by the rebase");
const again = await qa.call(A, "POST", `/presets/${clone.id}/parent-rebase`, { keep: "mine" });
t.ok(again.status === 409 && lib.code(again) === "not_behind", "095: rebasing a clone that is current answers 409 not_behind", { status: again.status, code: lib.code(again) });
const notClone = await qa.call(A, "GET", `/presets/${orig.id}/parent-rebase`);
t.ok(notClone.status === 200 && notClone.body.behind === false, "095: a preset that is no clone is never behind", notClone.body);
t.ok(pc.qa.problems().length === 0, "095: no console errors or 5xx", pc.qa.problems().slice(0, 5));
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
