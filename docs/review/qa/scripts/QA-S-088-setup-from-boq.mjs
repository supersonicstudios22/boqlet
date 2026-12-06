// QA-S-088 · Setup wizard: start from your last BoQ (Team org); "Start separately" on Free (owner + admin, UI + API).
// Part A: a fresh org (setup not finished) with a BoQ that uses a non-default rule set, an example classification and
// two name answers of its project; the wizard's "start from a BoQ" makes the drafts from them (review D-39).
// Part B: a Free org; the owner starts the setup, a second admin chooses "Start separately": refused with the limit
// dialog (one company preset per kind on Free, known-limitations "Setup wizard").
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-088");
const { chromium } = lib.pw();
const browser = await chromium.launch();

// ------------------------------------------------------------------------------------------------ Part A
const a = await lib.libOrg("lib-088a", "QA LIB 088 A", { people: ["est"], finish: false });
const setup0 = await qa.call(a.owner, "GET", `/orgs/${a.org.id}/setup`);
t.ok(setup0.status === 204, "088: the new org's setup is not started", setup0.status);
const project = await qa.createProject(a.owner, a.org.id, "P-lib 088");
const ruleSets = await qa.must(a.owner, "GET", `/orgs/${a.org.id}/presets?kind=rule_set`);
const asModelled = ruleSets.find((p) => p.slug === "as-modelled" && p.layer === "system");
const other = ruleSets.find((p) => p.layer === "system" && p.slug !== "as-modelled" && !p.example && p.latestPublishedVersion) ?? ruleSets.find((p) => p.slug !== "as-modelled" && p.latestPublishedVersion);
const cls = (await qa.must(a.owner, "GET", `/orgs/${a.org.id}/presets?kind=classification`)).find((p) => p.latestPublishedVersion && p.layer === "system");
const seed = await lib.presetBySlug(a.owner, a.org.id, "global-seed", "dictionary");
t.ok(other && cls && seed, "088: a second system rule set, a system classification and the seed dictionary exist", { other: other?.slug, cls: cls?.slug });
const seedDoc = (await qa.must(a.owner, "GET", `/preset-versions/${seed.latestPublishedVersion.id}`)).doc;
const term = (re) => seedDoc.terms.find((x) => re.test(x.id))?.id;
const T = { concrete: term(/^concrete$/) ?? term(/concrete/), brick: term(/brick/) ?? term(/masonry/) };
// The BoQ (no model needed for what the setup reads: its inputs and its project's answers).
let boqRes = await qa.call(a.owner, "POST", `/projects/${project.id}/boqs`, { name: "QA 088 last BoQ", inputs: { ruleSetVersionId: other.latestPublishedVersion.id, classificationVersionIds: [cls.latestPublishedVersion.id] } });
t.ok(boqRes.status === 201, "088: a BoQ with a non-default rule set and a classification", { status: boqRes.status, code: lib.code(boqRes), msg: boqRes.body?.message });
const boq = boqRes.body;
const answers = [
  { questionId: "name:material:QA 088 Beton", kind: "unknown_name", answer: T.concrete },
  { questionId: "name:type_name:QA 088 Zid opeka", kind: "unknown_name", answer: T.brick },
];
const dec = await qa.call(a.owner, "POST", `/projects/${project.id}/decisions`, { decisions: answers, addToProjectDictionary: false });
t.ok(dec.status === 200 || dec.status === 201, "088: two name answers in the BoQ's project", { status: dec.status, code: lib.code(dec) });

// The other choices: a member can't, and another org's BoQ is 404.
const est = await qa.call(a.est, "POST", `/orgs/${a.org.id}/setup/from-boq`, { boqId: boq.id });
t.ok(est.status === 403, "088: a member can't start the setup from a BoQ", est.status);
const otherOrg = await lib.libOrg("lib-088x", "QA LIB 088 X", { people: [], finish: false });
const foreign = await qa.call(otherOrg.owner, "POST", `/orgs/${otherOrg.org.id}/setup/from-boq`, { boqId: boq.id });
t.ok(foreign.status === 404, "088: another org's BoQ is 404", { status: foreign.status, code: lib.code(foreign) });

// The wizard (UI): Make it ours → the BoQ → Start.
const ctx = await qa.signedInContext(browser, a.owner);
const page = await ctx.newPage();
await page.goto(`${qa.APP}/${a.org.slug}/setup`);
await page.getByTestId("setup-make-ours").click({ timeout: 30_000 });
await page.getByTestId("setup-from-boqs").waitFor({ timeout: 30_000 });
const boqOptions = await page.getByTestId("setup-from-boqs").innerText();
t.ok(/QA 088 last BoQ/.test(boqOptions) && /P-lib 088/.test(boqOptions), "088: the wizard offers the org's BoQ (with its project)", boqOptions.replace(/\s+/g, " ").slice(0, 200));
await page.getByTestId("setup-from-boq").first().check();
await page.getByTestId("setup-name-rules").fill("QA 088 our rules");
await qa.shot(page, "QA-S-088-from-boq");
await page.getByTestId("setup-start-go").click();
await page.getByTestId("setup-wizard").waitFor({ timeout: 30_000 });
const setup = await qa.must(a.owner, "GET", `/orgs/${a.org.id}/setup`);
t.ok(setup.status === "in_progress" && setup.ruleSetPresetId && setup.classificationPresetId && setup.dictionaryPresetId, "088: the setup is started on three drafts", setup);
const rules = await qa.must(a.owner, "GET", `/presets/${setup.ruleSetPresetId}`);
const rulesDraft = await lib.draftOf(a.owner, setup.ruleSetPresetId);
t.ok(rules.name === "QA 088 our rules" && rulesDraft?.extendsVersionId === other.latestPublishedVersion.id && !rules.latestPublishedVersion, "088: the rule set is an unpublished patch of the BoQ's rule set version", { name: rules.name, extendsVersionId: rulesDraft?.extendsVersionId, expected: other.latestPublishedVersion.id });
const items = await lib.draftOf(a.owner, setup.classificationPresetId);
const clsDoc = (await qa.must(a.owner, "GET", `/preset-versions/${cls.latestPublishedVersion.id}`)).doc;
t.ok(items && JSON.stringify(items.doc.codeList?.codes ?? []) === JSON.stringify(clsDoc.codeList?.codes ?? []) && (clsDoc.codeList?.codes ?? []).length > 0, "088: the classification draft is a copy of the BoQ's classification", { draft: items?.doc.codeList?.codes?.length, source: clsDoc.codeList?.codes?.length });
const dict = await lib.draftOf(a.owner, setup.dictionaryPresetId);
const entries = dict?.doc.entries ?? [];
const hasAnswer = (raw, term) => entries.some((e) => JSON.stringify(e.match).includes(raw) && e.term === term);
t.ok(hasAnswer("QA 088 Beton", T.concrete) && hasAnswer("QA 088 Zid opeka", T.brick), "088: the dictionary draft holds the project's name answers as entries", entries);
const published = qa.rows(`SELECT count(*) FROM preset_versions v JOIN presets p ON p.id = v.preset_id WHERE p.org_id = ${qa.quote(a.org.id)} AND p.layer = 'org' AND v.status = 'published'`)[0][0];
t.ok(published === "0", "088: no company preset is published", published);
// Again through the API: the three kinds now exist and are continued, not duplicated.
const again = await qa.call(a.owner, "POST", `/orgs/${a.org.id}/setup/from-boq`, { boqId: boq.id });
t.ok(again.status === 200 && again.body.created.length === 0 && again.body.ruleSetPresetId === setup.ruleSetPresetId && again.body.answers === 2, "088: a second start continues the org's drafts (created: none)", again.body);
const orgPresets = (await qa.must(a.owner, "GET", `/orgs/${a.org.id}/presets?layer=org`)).length;
t.ok(orgPresets === 3, "088: still three company presets", orgPresets);
t.ok(ctx.qa.problems().length === 0, "088: wizard screens without console errors or 5xx", ctx.qa.problems().slice(0, 5));
await ctx.close();

// ------------------------------------------------------------------------------------------------ Part B (Free)
// Free has one seat: the org gets its admin on Team, then moves to Free (a downgrade keeps the people).
const b = await lib.libOrg("lib-088b", "QA LIB 088 B", { people: ["admin"], plan: "team", finish: false });
await qa.setPlan(b.org.id, "free");
const orgB = await qa.must(b.owner, "GET", `/orgs/${b.org.id}`);
t.ok(/free/i.test(JSON.stringify(orgB.plan ?? orgB.planId ?? orgB)), "088: org B is on Free", orgB.plan ?? orgB.planId);
const mk = async (kind, name, start) => (await qa.must(b.owner, "POST", `/orgs/${b.org.id}/presets`, { kind, name, start })).id;
const asM = (await qa.must(b.owner, "GET", `/orgs/${b.org.id}/presets?kind=rule_set`)).find((p) => p.slug === "as-modelled" && p.layer === "system");
const ids = {
  ruleSetPresetId: await mk("rule_set", "QA 088 B rules", { mode: "patch", fromVersionId: asM.latestPublishedVersion.id }),
  classificationPresetId: await mk("classification", "QA 088 B items", { mode: "empty" }),
  dictionaryPresetId: await mk("dictionary", "QA 088 B names", { mode: "empty" }),
};
const started = await qa.call(b.owner, "PUT", `/orgs/${b.org.id}/setup`, { status: "in_progress", step: "measure", ...ids });
t.ok(started.status === 200 && started.body.startedBy?.id === b.owner.id, "088: the owner's setup is in progress", { status: started.status, by: started.body?.startedBy?.name });
const fourth = await qa.call(b.admin, "POST", `/orgs/${b.org.id}/presets`, { kind: "rule_set", name: "QA 088 B second", start: { mode: "copy", fromVersionId: asM.latestPublishedVersion.id } });
t.ok(fourth.status === 402, "088: Free allows one company preset per kind (a second rule set: 402)", { status: fourth.status, code: lib.code(fourth) });
const ctxB = await qa.signedInContext(browser, b.admin);
const pb = await ctxB.newPage();
await pb.goto(`${qa.APP}/${b.org.slug}/setup`);
await pb.getByTestId("setup-in-progress").waitFor({ timeout: 30_000 });
const inProgress = await pb.getByTestId("setup-in-progress").innerText();
t.ok(/QA lib-088b owner/.test(inProgress), "088: the admin sees who started the setup", inProgress.replace(/\s+/g, " ").slice(0, 200));
await pb.waitForFunction(() => !document.querySelector("[data-testid=setup-in-progress-separate]")?.hasAttribute("disabled"), null, { timeout: 30_000 });
await pb.getByTestId("setup-in-progress-separate").click();
const dialog = await pb.getByTestId("limit-dialog").waitFor({ timeout: 15_000 }).then(() => true, () => false);
const dialogText = dialog ? await pb.getByTestId("limit-dialog").innerText() : await pb.locator("[role=alert]").allInnerTexts().then((x) => x.join(" | "));
await qa.shot(pb, "QA-S-088-start-separately-free");
t.ok(dialog, "088: \"Start separately\" on Free is refused with the limit dialog", dialogText.replace(/\s+/g, " ").slice(0, 300));
const after = (await qa.must(b.owner, "GET", `/orgs/${b.org.id}/presets?layer=org`)).length;
const setupAfter = await qa.must(b.owner, "GET", `/orgs/${b.org.id}/setup`);
t.ok(after === 3 && setupAfter.startedBy?.id === b.owner.id, "088: nothing copied, the owner's setup unchanged", { presets: after, by: setupAfter.startedBy?.name });
t.ok(ctxB.qa.problems().filter((p) => !/402/.test(JSON.stringify(p))).length === 0, "088: screens without console errors or 5xx (the 402 itself aside)", ctxB.qa.problems().slice(0, 5));
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
