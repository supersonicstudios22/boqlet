// QA-S-103 · Project library: project dictionary and patches (estimator edits; approver and viewer read-only; UI + API).
// Name answers go "to the project dictionary"; the estimator edits that dictionary and adds a rule-set patch in
// /{org}/projects/{p}/library; the project's next run uses both. S01 (small) for the run; made-up raw names.
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-103");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-103", "QA LIB 103", { people: ["est", "approver", "viewer"] });
const project = await qa.createProject(f.owner, f.org.id, "P-lib 103");
await lib.addToProject(f.owner, project.id, f.est, "estimator");
await lib.addToProject(f.owner, project.id, f.approver, "approver");
await lib.addToProject(f.owner, project.id, f.viewer, "viewer");
const modelP = lib.modelWith(f.owner, project.id, "S01", "Duplex S01 103");
const seed = await lib.presetBySlug(f.est, f.org.id, "global-seed", "dictionary");
const seedDoc = (await qa.must(f.est, "GET", `/preset-versions/${seed.latestPublishedVersion.id}`)).doc;
const term = (re) => seedDoc.terms.find((x) => re.test(x.id))?.id;
const T = { concrete: term(/^concrete$/) ?? term(/concrete/), brick: term(/brick/) ?? term(/masonry/), gypsum: term(/gypsum|plaster/) ?? term(/timber|wood/) };

// 1. Name answers added to the project dictionary.
const p0 = await qa.must(f.est, "GET", `/projects/${project.id}`);
const dictId = p0.projectDictionaryId;
t.ok(!!dictId, "103: the project has a project dictionary", dictId);
const before = await qa.must(f.est, "GET", `/presets/${dictId}`);
const dec = await qa.call(f.est, "POST", `/projects/${project.id}/decisions`, {
  decisions: [
    { questionId: "name:material:QA 103 Beton", kind: "unknown_name", answer: T.concrete },
    { questionId: "name:type_name:QA 103 Zid", kind: "unknown_name", answer: T.brick },
  ],
  addToProjectDictionary: true,
});
const afterDec = await qa.must(f.est, "GET", `/presets/${dictId}`);
const vDec = await qa.must(f.est, "GET", `/preset-versions/${afterDec.latestPublishedVersion.id}`);
const ids = (vDec.doc.entries ?? []).map((e) => e.id);
t.ok(dec.status === 200 && afterDec.latestPublishedVersion.number === (before.latestPublishedVersion?.number ?? 0) + 1 && ids.includes("answer:material:QA 103 Beton") && ids.includes("answer:type_name:QA 103 Zid"), "103: the answers are published into the project dictionary", { status: dec.status, v: afterDec.latestPublishedVersion.number, ids });
t.ok(afterDec.layer === "project", "103: it is a project-layer preset", afterDec.layer);

// 2. The estimator's project library (UI): the dictionary listed, "New" offered; edit the dictionary in the JSON tab.
const browser = await chromium.launch();
const ctxE = await qa.signedInContext(browser, f.est);
const pe = await ctxE.newPage();
await pe.goto(`${qa.APP}/${f.org.slug}/projects/${project.id}/library`);
await pe.getByTestId("library-list").waitFor({ timeout: 30_000 });
await pe.getByTestId("library-kind-dictionary").click();
await pe.waitForTimeout(1500);
const listE = await pe.getByTestId("library-list").innerText();
await qa.shot(pe, "QA-S-103-project-library-estimator");
t.ok(/P-lib 103/.test(listE), "103: the project library lists the project dictionary", listE.replace(/\s+/g, " ").slice(0, 200));
t.ok(!/As modelled|Global seed/.test(listE), "103: only the project's own presets are listed", listE.replace(/\s+/g, " ").slice(0, 200));
t.ok((await pe.getByTestId("library-new").count()) === 1, "103: the estimator sees \"New\"");
await pe.goto(`${qa.APP}/${f.org.slug}/library/dictionary/${dictId}`);
await pe.getByTestId("dictionary-editor").waitFor({ timeout: 30_000 });
await pe.getByTestId("dict-tab-advanced").click();
await pe.getByTestId("dict-advanced-json").click();
await pe.getByTestId("json-tab").waitFor({ timeout: 15_000 });
const area = pe.getByTestId("json-area");
const doc = JSON.parse(await area.inputValue());
doc.entries = [...(doc.entries ?? []), { id: "qa-103-gips", field: "material", match: { exact: "QA 103 Gips" }, term: T.gypsum, source: "user" }];
await area.fill(JSON.stringify(doc, null, 2));
await pe.getByTestId("json-apply").click();
await pe.waitForTimeout(3500);
let d = await lib.draftOf(f.est, dictId);
t.ok(d && d.doc.entries.some((e) => e.id === "qa-103-gips") && d.problems.length === 0, "103: the estimator's edit is saved as a draft and checks clean", d?.problems);
await pe.getByTestId("publish-open").click();
await pe.getByTestId("publish-dialog").waitFor();
await pe.getByTestId("publish-note").fill("QA 103: gypsum name");
await pe.getByTestId("publish-confirm").click();
await pe.waitForTimeout(3000);
const dictNow = await qa.must(f.est, "GET", `/presets/${dictId}`);
t.ok(dictNow.latestPublishedVersion.number === afterDec.latestPublishedVersion.number + 1 && !dictNow.draft, "103: the estimator publishes the project dictionary", dictNow.latestPublishedVersion.number);

// 3. A patch in the project library (UI create form, project layer), changed and published.
await pe.goto(`${qa.APP}/${f.org.slug}/projects/${project.id}/library`);
await pe.getByTestId("library-list").waitFor({ timeout: 30_000 });
const kindTab = pe.getByTestId("library-kind-rule_set");
if (await kindTab.count()) await kindTab.click();
await pe.getByTestId("library-new").click();
await pe.getByTestId("create-preset").waitFor({ timeout: 30_000 });
if (await pe.getByTestId("licence-ok").count()) await pe.getByTestId("licence-ok").click();
const formKind = pe.url();
await pe.getByTestId("preset-name-input").fill("QA 103 project patch");
let patch = null;
if (await pe.getByTestId("start-patch").count()) {
  await pe.getByTestId("start-patch").check();
  const am = await lib.presetBySlug(f.est, f.org.id, "as-modelled", "rule_set");
  await pe.getByTestId("preset-source").selectOption(am.id).catch(() => {});
  await pe.waitForTimeout(600);
  await pe.getByTestId("create-preset-submit").click();
  await pe.waitForURL(/\/library\/rule_set\/[0-9a-f-]{36}/, { timeout: 30_000 }).catch(() => {});
  const id = pe.url().match(/\/library\/rule_set\/([0-9a-f-]{36})/)?.[1];
  patch = id ? await qa.must(f.est, "GET", `/presets/${id}`) : null;
}
t.ok(patch?.layer === "project" && patch.projectId === project.id, "103: the estimator creates a rule-set patch in the project library (project layer)", { url: formKind, layer: patch?.layer, projectId: patch?.projectId });
let patchV1 = null;
if (patch) {
  d = await lib.draftOf(f.est, patch.id);
  const r = await lib.saveDraft(f.est, patch.id, { ...d.doc, params: { ...(d.doc.params ?? {}), wall_unit: { value: "volume" } } }, d.etag);
  t.ok(r.status === 200 && r.body.problems.length === 0, "103: the patch measures walls by volume (draft saved)", { status: r.status, problems: r.body?.problems });
  const pub = await lib.publish(f.est, patch.id, "QA 103: walls by volume");
  t.ok(pub.status === 200, "103: the estimator publishes the patch", { status: pub.status, code: lib.code(pub) });
  patchV1 = pub.body;
}
t.ok(ctxE.qa.problems().length === 0, "103: estimator screens without console errors or 5xx", ctxE.qa.problems().slice(0, 5));

// 4. Approver and viewer: read-only (S16, J09).
for (const who of ["approver", "viewer"]) {
  const ctx = await qa.signedInContext(browser, f[who]);
  const pg = await ctx.newPage();
  await pg.goto(`${qa.APP}/${f.org.slug}/projects/${project.id}/library`);
  await pg.getByTestId("library-list").waitFor({ timeout: 30_000 });
  await pg.getByTestId("library-kind-dictionary").click();
  await pg.waitForTimeout(1500);
  const list = await pg.getByTestId("library-list").innerText();
  const noNew = (await pg.getByTestId("library-new").count()) === 0;
  t.ok(/P-lib 103/.test(list) && noNew, `103: the ${who} sees the project library without "New"`, { noNew, list: list.replace(/\s+/g, " ").slice(0, 300) });
  await pg.goto(`${qa.APP}/${f.org.slug}/library/dictionary/${dictId}`);
  await pg.getByTestId("dictionary-editor").waitFor({ timeout: 30_000 });
  await pg.waitForTimeout(1000);
  const canPublish = await pg.getByTestId("publish-open").count();
  await pg.getByTestId("dict-tab-advanced").click();
  await pg.getByTestId("dict-advanced-json").click();
  const applyEnabled = (await pg.getByTestId("json-apply").count()) ? await pg.getByTestId("json-area").isEditable().catch(() => false) : false;
  await qa.shot(pg, `QA-S-103-dictionary-${who}`);
  t.ok(!canPublish && !applyEnabled, `103: the ${who} can't edit or publish the project dictionary in the UI`, { canPublish, applyEnabled });
  const dd = await qa.call(f[who], "PUT", `/presets/${dictId}/draft`, { doc: vDec.doc });
  const np = await qa.call(f[who], "POST", `/orgs/${f.org.id}/presets`, { kind: "dictionary", name: `QA 103 ${who}`, projectId: project.id, start: { mode: "empty" } });
  t.ok(dd.status === 403 && np.status === 403, `103: the ${who} is refused 403 (save, create) by the API`, { save: dd.status, create: np.status });
  t.ok(ctx.qa.problems().length === 0, `103: ${who} screens without console errors or 5xx`, ctx.qa.problems().slice(0, 5));
  await ctx.close();
}

// 5. The project's next run uses the project dictionary's latest version and the patch.
const { model, version } = await modelP;
const names = await qa.must(f.est, "POST", `/model-versions/${version.id}/names`, { dictionaryVersionIds: [seed.latestPublishedVersion.id] });
const raw = names.names.find((n) => n.field === "type_name" && n.raw) ?? names.names[0];
// Answer one real name of S01 to the project dictionary, then run.
await qa.must(f.est, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: `name:${raw.field}:${raw.raw}`, kind: "unknown_name", answer: T.gypsum }], addToProjectDictionary: true });
const latestDict = (await qa.must(f.est, "GET", `/presets/${dictId}`)).latestPublishedVersion;
const run = await lib.boqRun(f.est, project, model, version, "QA 103 next run", patchV1 ? { ruleSetVersionId: patchV1.id } : {});
const rev = await qa.must(f.est, "GET", `/boqs/${run.boq.id}`);
const inputs = JSON.stringify(rev.currentRevision?.inputs ?? rev);
await qa.evidence("QA-S-103-run-inputs", { inputs: rev.currentRevision?.inputs, latestDict: latestDict.id, patch: patchV1?.id, run: run.run.status });
t.ok(run.run.status === "complete" || run.run.status === "needs_input", "103: the next run finishes", run.run.status);
// The project dictionary is not one of the BoQ's chosen inputs: each run adds its latest version (snapshot).
const runBody = await qa.must(f.est, "GET", `/runs/${run.run.id}`);
const snap = JSON.stringify(runBody.snapshotVersions ?? runBody) + (qa.rows(`SELECT snapshot_versions::text FROM runs WHERE id = ${qa.quote(run.run.id)}`)[0]?.[0] ?? "");
t.ok(snap.includes(latestDict.id), "103: the next run uses the project dictionary's latest version (run snapshot)", { latestDict: latestDict.id, inBoqInputs: inputs.includes(latestDict.id) });
const walls = run.lines.filter((l) => /wall/i.test(l.ruleId ?? l.key ?? "") && !/paint|finish/i.test(l.ruleId ?? ""));
t.ok(walls.length > 0 && walls.every((l) => l.unit === "m3"), "103: the run measures walls by volume (the project patch)", walls.slice(0, 5).map((l) => `${l.ruleId}:${l.unit}`));
const qs = await qa.must(f.est, "GET", `/runs/${run.run.id}/questions`);
const asked = (qs.items ?? qs).some((q) => q.id === `name:${raw.field}:${raw.raw}`);
t.ok(!asked, "103: the answered name is not asked again in the next run", { name: `${raw.field}:${raw.raw}` });
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
