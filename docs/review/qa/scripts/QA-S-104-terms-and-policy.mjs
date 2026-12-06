// QA-S-104 · Term pickers and the org's preset policy (admin, estimator; UI Playwright + API checks).
// 1. Term search: system and org terms with their hierarchy (GET /orgs/{id}/terms), and the picker of a name question
//    ("concrete › in situ"). 2. The admin lists one rule set in the preset policy (org settings UI); the estimator's new
//    choice of another is refused, the older choice keeps working and is marked "not allowed for new choices".
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-104");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-104", "QA LIB 104", { people: ["admin", "libed", "est"] });
const project = await qa.createProject(f.owner, f.org.id, "P-lib 104");
await lib.addToProject(f.owner, project.id, f.est, "estimator");
const modelP = lib.modelWith(f.owner, project.id, "S01", "Duplex S01 104");

// ------------------------------------------------------------------------------------------------ 1. terms
// An org term under a system term (made-up: "QA 104 rammed earth" below concrete).
const { preset: dict, draft: dd } = await lib.createPreset(f.libed, f.org.id, { kind: "dictionary", name: "QA 104 names", start: { mode: "empty" } });
// `q` is a plain substring of id, label, translations and aliases: "in situ" (a space) finds nothing, "in-situ" does;
// the app's picker searches the full list itself (fuzzy). Both recorded.
const spaced = await qa.must(f.est, "GET", `/orgs/${f.org.id}/terms?q=${encodeURIComponent("in situ")}`);
const sys = await qa.must(f.est, "GET", `/orgs/${f.org.id}/terms?q=${encodeURIComponent("in-situ")}`);
await qa.evidence("QA-S-104-term-search", { "in situ": spaced.map((x) => x.id), "in-situ": sys.map((x) => ({ id: x.id, label: x.label, parent: x.parent, layer: x.layer })) });
const inSitu = sys.find((x) => /in.?situ/i.test(x.id) || /in.situ/i.test(x.label));
t.ok(inSitu && inSitu.parent && /concrete/.test(inSitu.parent) && inSitu.layer === "system", "104: the term search finds \"in situ\" under concrete (system layer)", inSitu);
let r = await lib.saveDraft(f.libed, dict.id, { ...dd.doc, terms: [...(dd.doc.terms ?? []), { id: `${inSitu.parent}.qa_rammed`, label: "QA 104 rammed", category: inSitu.category, broader: inSitu.parent }] }, dd.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "104: an org term below a system term checks clean", r.body?.problems);
await lib.publish(f.libed, dict.id, "QA 104 term");
const org = await qa.must(f.est, "GET", `/orgs/${f.org.id}/terms?q=${encodeURIComponent("QA 104")}`);
const mine = org.find((x) => x.id === `${inSitu.parent}.qa_rammed`);
t.ok(mine && mine.layer === "org" && mine.parent === inSitu.parent, "104: the org's own term is listed with its layer and parent", mine);
const all = await qa.must(f.est, "GET", `/orgs/${f.org.id}/terms`);
t.ok(all.some((x) => x.layer === "system") && all.some((x) => x.layer === "org"), "104: the full list holds system and org terms", { n: all.length });
const nothing = await qa.must(f.est, "GET", `/orgs/${f.org.id}/terms?q=${encodeURIComponent("zzzz-no-such-term")}`);
t.ok(Array.isArray(nothing) && nothing.length === 0, "104: a search that matches nothing answers an empty list", nothing.length);
const outsider = await qa.person("lib-104-outsider", "QA lib-104 outsider");
const foreign = await qa.call(outsider, "GET", `/orgs/${f.org.id}/terms`);
t.ok(foreign.status === 403 || foreign.status === 404, "104: someone outside the org can't list its terms", foreign.status);

// ------------------------------------------------------------------------------------------------ 2. policy
const am = await lib.presetBySlug(f.owner, f.org.id, "as-modelled", "rule_set");
const otherSys = (await qa.must(f.owner, "GET", `/orgs/${f.org.id}/presets?kind=rule_set`)).find((p) => p.layer === "system" && p.slug !== "as-modelled" && p.latestPublishedVersion);
const { preset: ours } = await lib.createPreset(f.libed, f.org.id, { kind: "rule_set", name: "QA 104 allowed rules", start: { mode: "patch", fromVersionId: am.latestPublishedVersion.id } });
const oursV1 = (await lib.publish(f.libed, ours.id, "QA 104 v1")).body;
const { model, version } = await modelP;
// A BoQ made before the policy, on As modelled: generated.
const before = await lib.boqRun(f.est, project, model, version, "QA 104 before the policy", { ruleSetVersionId: am.latestPublishedVersion.id });
t.ok(["needs_input", "complete"].includes(before.run.status), "104: a BoQ on As modelled, made before the policy", before.run.status);

// The term picker of a name question (UI): typing "in situ" offers "concrete › in situ".
const browser = await chromium.launch();
const ctxE = await qa.signedInContext(browser, f.est);
const pe = await ctxE.newPage();
const base = `${qa.APP}/${f.org.slug}/projects/${project.id}/boqs/${before.boq.id}`;
const qs = await qa.must(f.est, "GET", `/runs/${before.run.id}/questions`);
const nameQ = (qs.items ?? qs).find((q) => q.kind === "unknown_name" && (q.answer?.category === "material" || q.answer?.category === inSitu.category));
if (nameQ) {
  await pe.goto(`${base}?tab=questions`);
  await pe.getByTestId("question-row").first().waitFor({ timeout: 30_000 });
  await pe.locator('[data-testid="questions-info"] > summary').click().catch(() => {});
  await pe.locator(`[data-question-id="${nameQ.id}"] [data-testid="question-select"]`).check();
  await pe.getByTestId("bulk-bar").waitFor();
  await pe.getByTestId("bulk-answer").click();
  await pe.keyboard.type("in situ");
  const opt = pe.locator('[data-testid="bulk-answer-list"] [role="option"]');
  await opt.first().waitFor({ timeout: 10_000 }).catch(() => {});
  const texts = (await opt.allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
  await qa.shot(pe, "QA-S-104-term-picker");
  t.ok(texts.some((x) => /concrete/i.test(x) && /in.situ/i.test(x)), "104: the picker offers \"concrete › in situ\" (the term with its parent)", texts.slice(0, 5));
  await pe.keyboard.press("Escape");
  await pe.getByTestId("bulk-answer").fill("").catch(() => {});
  await pe.getByTestId("bulk-answer").click();
  await pe.keyboard.type("QA 104");
  await opt.first().waitFor({ timeout: 10_000 }).catch(() => {});
  const orgTexts = (await opt.allInnerTexts()).map((x) => x.replace(/\s+/g, " "));
  t.ok(orgTexts.some((x) => /QA 104 rammed/.test(x) && /concrete/i.test(x)), "104: the picker offers the org's own term with its parent", orgTexts.slice(0, 5));
  await pe.keyboard.press("Escape");
} else {
  t.ok(false, "104: the S01 run asks a material name question for the picker", (qs.items ?? qs).map((q) => q.kind).slice(0, 10));
}

// The admin sets the policy in the org settings: rule sets "listed", only ours.
const ctxA = await qa.signedInContext(browser, f.admin);
const pa = await ctxA.newPage();
await pa.goto(`${qa.APP}/${f.org.slug}/settings/general`);
await pa.getByTestId("preset-policy").waitFor({ timeout: 30_000 });
await pa.getByTestId("policy-rule_set").selectOption("listed");
const boxes = pa.getByTestId("policy-rule_set-preset");
await boxes.first().waitFor({ timeout: 10_000 });
const labels = await pa.locator("label:has([data-testid=policy-rule_set-preset])").allInnerTexts();
const idx = labels.findIndex((x) => x.includes("QA 104 allowed rules"));
if (idx >= 0) await boxes.nth(idx).check();
await qa.shot(pa, "QA-S-104-policy");
await pa.getByTestId("settings-save").click();
await pa.waitForTimeout(2500);
const orgNow = await qa.must(f.admin, "GET", `/orgs/${f.org.id}`);
const policy = orgNow.settings?.presetPolicy;
t.ok(policy?.ruleSet?.allow === "listed" && policy.ruleSet.presetIds?.length === 1 && policy.ruleSet.presetIds[0] === ours.id, "104: the admin saves the policy: rule sets listed, only ours", policy);
t.ok(ctxA.qa.problems().length === 0, "104: settings screens without console errors or 5xx", ctxA.qa.problems().slice(0, 5));
const estPolicy = await qa.call(f.est, "PATCH", `/orgs/${f.org.id}`, { settings: { ...orgNow.settings, presetPolicy: {} } });
t.ok(estPolicy.status === 403, "104: a member can't change the policy", estPolicy.status);
const badPolicy = await qa.call(f.admin, "PATCH", `/orgs/${f.org.id}`, { settings: { ...orgNow.settings, presetPolicy: { ruleSet: { allow: "listed", presetIds: [] } } } });
t.ok(badPolicy.status === 400, "104: \"listed\" with no preset is refused 400", { status: badPolicy.status, code: lib.code(badPolicy) });

// The library marks what a new choice can't take.
const listed = await qa.must(f.est, "GET", `/orgs/${f.org.id}/presets?kind=rule_set`);
const amNow = listed.find((p) => p.id === am.id), oursNow = listed.find((p) => p.id === ours.id);
t.ok((amNow == null || amNow.allowed === false) && oursNow?.allowed !== false, "104: As modelled is marked not allowed (Preset.allowed false); ours is allowed", { am: amNow?.allowed ?? "left out", ours: oursNow?.allowed });

// The estimator: a new BoQ on As modelled is refused; on ours accepted.
// The project's default (As modelled, chosen before the policy) is not a new choice for a BoQ of that project
// (BoqInputs.validate compares with the project defaults); a rule set that is neither listed nor the default is.
const fromDefault = await qa.call(f.est, "POST", `/projects/${project.id}/boqs`, { name: "QA 104 project default", inputs: { ruleSetVersionId: am.latestPublishedVersion.id, models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] } });
await qa.evidence("QA-S-104-project-default-choice", { status: fromDefault.status, code: lib.code(fromDefault) });
const refused = await qa.call(f.est, "POST", `/projects/${project.id}/boqs`, { name: "QA 104 refused", inputs: { ruleSetVersionId: otherSys.latestPublishedVersion.id, models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] } });
t.ok(refused.status === 409 && lib.code(refused) === "preset_not_allowed" && refused.body?.message?.includes(otherSys.name), "104: a new BoQ on a rule set the policy doesn't list answers 409 preset_not_allowed, naming it", { status: refused.status, code: lib.code(refused), msg: refused.body?.message });
const allowedBoq = await qa.call(f.est, "POST", `/projects/${project.id}/boqs`, { name: "QA 104 allowed", inputs: { ruleSetVersionId: oursV1.id, models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] } });
t.ok(allowedBoq.status === 201, "104: a new BoQ on the listed rule set is accepted", { status: allowedBoq.status, code: lib.code(allowedBoq) });
// A BoQ made without a rule set choice: what does it get (project default As modelled is not allowed)?
const noChoice = await qa.call(f.est, "POST", `/projects/${project.id}/boqs`, { name: "QA 104 no choice", inputs: { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] } });
await qa.evidence("QA-S-104-no-choice", { status: noChoice.status, code: lib.code(noChoice), message: noChoice.body?.message, ruleSet: noChoice.body?.currentRevision?.inputs?.ruleSetVersionId });
t.ok(noChoice.status === 201 || (noChoice.status === 409 && lib.code(noChoice) === "preset_not_allowed"), "104: a BoQ without a choice is answered (created on the defaults, or refused naming the default)", { status: noChoice.status, code: lib.code(noChoice) });

// The older BoQ keeps working: same inputs accepted, regenerate allowed; another not-allowed choice refused.
const rev = before.boq.currentRevision.id;
const same = await qa.call(f.est, "PATCH", `/revisions/${rev}`, { inputs: { ruleSetVersionId: am.latestPublishedVersion.id } });
t.ok(same.status === 200, "104: the older BoQ keeps its rule set (same choice accepted)", { status: same.status, code: lib.code(same) });
// The Setup tab of the older BoQ (still on As modelled) marks it "not allowed for new choices".
await pe.goto(`${qa.APP}/${f.org.slug}/projects/${project.id}/boqs/${before.boq.id}?tab=setup`);
await pe.waitForLoadState("networkidle").catch(() => {});
await pe.getByTestId("not-allowed").first().waitFor({ timeout: 30_000 }).catch(() => {});
const marks = await pe.getByTestId("not-allowed").allInnerTexts();
await qa.shot(pe, "QA-S-104-setup-not-allowed", { fullPage: true });
t.ok(marks.some((x) => /not allowed for new choices/i.test(x)), "104: the Setup tab marks the older choice \"not allowed for new choices\"", marks);
const swap = await qa.call(f.est, "PATCH", `/revisions/${rev}`, { inputs: { ruleSetVersionId: otherSys.latestPublishedVersion.id } });
t.ok(swap.status === 409 && lib.code(swap) === "preset_not_allowed", "104: switching the older BoQ to another not-allowed rule set is refused", { status: swap.status, code: lib.code(swap) });
const toOurs = await qa.call(f.est, "PATCH", `/revisions/${rev}`, { inputs: { ruleSetVersionId: oursV1.id } });
const back = await qa.call(f.est, "PATCH", `/revisions/${rev}`, { inputs: { ruleSetVersionId: am.latestPublishedVersion.id } });
await qa.evidence("QA-S-104-switch-back", { toOurs: toOurs.status, back: back.status, code: lib.code(back), message: back.body?.message });
t.ok(toOurs.status === 200, "104: switching the older BoQ to the listed rule set is accepted", toOurs.status);
// Project defaults: a new not-allowed choice refused.
const defs = await qa.call(f.owner, "PATCH", `/projects/${project.id}`, { defaults: { ruleSetVersionId: otherSys.latestPublishedVersion.id } });
t.ok(defs.status === 409 && lib.code(defs) === "preset_not_allowed", "104: project defaults refuse a not-allowed rule set", { status: defs.status, code: lib.code(defs) });

t.ok(ctxE.qa.problems().length === 0, "104: estimator screens without console errors or 5xx", ctxE.qa.problems().slice(0, 5));
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
