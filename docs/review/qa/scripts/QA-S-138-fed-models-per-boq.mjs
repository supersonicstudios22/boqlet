// QA-S-138 · Models per BoQ limit (owner acting as the estimator in a Free org; UI Playwright + API).
// A Free org (maxModelsPerBoq 2, 1 seat: the owner is the only person who can work in it) with S05, S06, S07 ready.
// 1. A BoQ with S05 + S06. 2. Add S07: 402 limit_reached {limit: maxModelsPerBoq, current: 3, max: 2} (BR-60), shown in
// the limit dialog. Neighbours: a new BoQ with three models (API and the New BoQ dialog, which ticks every ready model),
// and the Professional (6) and Team (12) boundaries on the same org (S01 copies as the extra models).
import * as fed from "./QA-S-133-139-fed-lib.mjs";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const { qa } = fed;

const t = qa.checks("QA-S-138");
const { chromium } = fed.pw();
const plans = await qa.must(null, "GET", "/plans");
const limitOf = (id) => (plans.items ?? plans).find((p) => p.id === id)?.entitlements?.maxModelsPerBoq;
t.ok(limitOf("free") === 2 && limitOf("professional") === 6 && limitOf("team") === 12, "the live plans: Free 2, Professional 6, Team 12 models per BoQ", [limitOf("free"), limitOf("professional"), limitOf("team")]);

// The Free org (made once, remembered next to the FED state)
let s = existsSync(fed.STATE) ? JSON.parse(readFileSync(fed.STATE, "utf8")) : {};
let owner, org, project, models;
if (s.free) {
  owner = { ...s.free.owner, ...(await qa.signIn(s.free.owner.email)) };
  const ok = (await qa.call(owner, "GET", `/orgs/${s.free.org.id}`)).status === 200;
  if (ok) ({ org, project, models } = s.free);
}
if (!org) {
  owner = await qa.person("qa-fed-free-owner", "Fed Free Owner");
  org = await qa.createOrg(owner, "QA Fed Free Firm", "qa-fed-free");
  await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  project = await qa.createProject(owner, org.id, "P-fed free");
  models = {};
  for (const [sample, discipline] of [["S05", "architecture"], ["S06", "mep"], ["S07", "architecture"]]) {
    const m = await fed.modelWith(owner, project.id, sample, `${sample} ${discipline}`, discipline);
    models[sample] = { modelId: m.model.id, versionId: m.version.id, discipline, name: `${sample} ${discipline}` };
    console.log(`INFO ${sample} ready after ${m.seconds.toFixed(1)} s`);
  }
  s = existsSync(fed.STATE) ? JSON.parse(readFileSync(fed.STATE, "utf8")) : {};
  writeFileSync(fed.STATE, JSON.stringify({ ...s, free: { owner, org, project, models } }, null, 1));
}
await qa.setPlan(org.id, "free");
const ent = await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`).catch(() => null);
t.ok(!ent || ent.planId === "free" || ent.plan === "free", "the org is on Free", ent?.planId ?? ent?.plan);
const input = (k) => ({ modelId: models[k].modelId, modelVersionId: models[k].versionId, discipline: models[k].discipline });
const code = (r) => r.body?.code;
const limitBody = (r) => ({ status: r.status, code: code(r), limit: r.body?.details?.limit ?? r.body?.limit, current: r.body?.details?.current ?? r.body?.current, max: r.body?.details?.max ?? r.body?.max });
const is402 = (r, current, max) => { const b = limitBody(r); return b.status === 402 && b.code === "limit_reached" && b.limit === "maxModelsPerBoq" && Number(b.current) === current && Number(b.max) === max; };

// 1. A BoQ with S05 + S06
const boq = await qa.must(owner, "POST", `/projects/${project.id}/boqs`, { name: `Free two ${qa.RUN}`, inputs: { models: [input("S05"), input("S06")] } });
t.ok(boq.currentRevision.inputs.models.length === 2, "1: a BoQ with S05 + S06 is made on Free (2 = the limit)");
// 2. Add S07 (API)
const add = await qa.call(owner, "PATCH", `/revisions/${boq.currentRevision.id}`, { inputs: { models: [input("S05"), input("S06"), input("S07")] } });
t.ok(is402(add, 3, 2), "2: adding S07 answers 402 limit_reached {limit: maxModelsPerBoq, current: 3, max: 2} (BR-60)", limitBody(add));
console.log(`INFO 402 body: ${JSON.stringify(add.body)}`);
t.ok((await qa.must(owner, "GET", `/revisions/${boq.currentRevision.id}`)).inputs.models.length === 2, "2: the BoQ keeps its two models");
const create3 = await qa.call(owner, "POST", `/projects/${project.id}/boqs`, { name: "Free three", inputs: { models: [input("S05"), input("S06"), input("S07")] } });
t.ok(is402(create3, 3, 2), "a new BoQ with three models is refused the same way", limitBody(create3));
const createDefault = await qa.call(owner, "POST", `/projects/${project.id}/boqs`, { name: "Free defaults" });
const projectModels = (await qa.must(owner, "GET", `/projects/${project.id}/models`)).length;
console.log(`INFO a new BoQ with no inputs (the defaults take every ready model, ${projectModels}): ${JSON.stringify(limitBody(createDefault))}`);
t.ok(is402(createDefault, projectModels, 2), "a new BoQ on the defaults (every ready model) is refused, not silently cut to two", limitBody(createDefault));
const audit = qa.rows(`SELECT action, data::text FROM audit_events WHERE org_id = ${qa.quote(org.id)} AND action LIKE '%limit%' ORDER BY created_at DESC LIMIT 3`);
console.log(`INFO audit of the refusals: ${JSON.stringify(audit).slice(0, 300)}`);

// UI: the Setup tab and the New BoQ dialog
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);
await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}?tab=setup`, { waitUntil: "domcontentloaded" });
await page.getByTestId("setup-models").waitFor();
const box07 = page.getByTestId(`use-model-${models.S07.name}`);
await box07.waitFor();
await box07.check({ force: true }).catch(() => box07.click());
const dialog = page.getByTestId("limit-dialog");
const shown = await dialog.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
const detail = shown ? (await page.getByTestId("limit-detail").innerText().catch(() => "")) : "";
await qa.shot(page, "QA-S-138-setup-limit-dialog");
t.ok(shown && /2/.test(detail) && /3/.test(detail), "2: the Setup tab shows the limit dialog with the limit, current and maximum", { shown, detail, text: shown ? (await dialog.innerText()).replace(/\s+/g, " ").slice(0, 300) : null });
if (shown) { await page.keyboard.press("Escape"); await dialog.waitFor({ state: "detached" }).catch(() => null); }
await page.waitForTimeout(1500);
const stillTicked = await box07.isChecked();
const inline = await page.getByTestId("setup-tab").locator("[role=alert]").allInnerTexts();
t.ok(!stillTicked, "2: after the refusal the S07 box is not left ticked (the screen matches the saved inputs)", { stillTicked, inline });
await qa.shot(page, "QA-S-138-setup-after");
// New BoQ dialog: every ready model ticked by default
await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs`, { waitUntil: "domcontentloaded" });
const newBtn = page.getByRole("button", { name: /new boq/i }).first();
await newBtn.click();
await page.getByTestId("create-boq-dialog").waitFor();
const readyModels = (await qa.must(owner, "GET", `/projects/${project.id}/models`)).length;
await page.waitForFunction((n) => document.querySelectorAll("[data-testid^=create-model-]").length === n, readyModels, { timeout: 60_000 }).catch(() => null);
const ticked = await page.locator("[data-testid^=create-model-]").evaluateAll((bs) => bs.filter((b) => b.checked).length);
console.log(`INFO the New BoQ dialog ticks ${ticked} models by default on Free (limit 2)`);
await page.getByTestId("boq-name").fill("Free dialog three");
await page.getByTestId("create-boq-submit").click();
const shown2 = await page.getByTestId("limit-dialog").waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
const detail2 = shown2 ? await page.getByTestId("limit-detail").innerText().catch(() => "") : "";
await qa.shot(page, "QA-S-138-new-boq-limit");
t.ok(shown2, "the New BoQ dialog with three models ticked shows the limit dialog", { ticked, detail2 });
if (shown2) await page.keyboard.press("Escape");

// Professional (6) and Team (12): S01 copies as the extra models, in the same project (Free has one active project)
const extra = [];
const P2 = project;
await qa.setPlan(org.id, "team");
if (s.free?.extra?.length === 13) extra.push(...s.free.extra);
else {
  for (let i = 1; i <= 13; i++) {
    const m = await fed.modelWith(owner, P2.id, "S01", `S01 copy ${i}`, "architecture");
    extra.push({ modelId: m.model.id, modelVersionId: m.version.id, discipline: "architecture" });
  }
  const s2 = JSON.parse(readFileSync(fed.STATE, "utf8"));
  writeFileSync(fed.STATE, JSON.stringify({ ...s2, free: { ...s2.free, extra } }, null, 1));
}
for (const [plan, max] of [["professional", 6], ["team", 12]]) {
  await qa.setPlan(org.id, plan);
  const okBoq = await qa.call(owner, "POST", `/projects/${P2.id}/boqs`, { name: `${plan} ${max}`, inputs: { models: extra.slice(0, max) } });
  t.ok(okBoq.status === 201, `${plan}: a BoQ with ${max} models is accepted`, limitBody(okBoq));
  const over = okBoq.status === 201 ? await qa.call(owner, "PATCH", `/revisions/${okBoq.body.currentRevision.id}`, { inputs: { models: extra.slice(0, max + 1) } }) : { status: 0 };
  t.ok(is402(over, max + 1, max), `${plan}: the ${max + 1}th model answers 402 {current: ${max + 1}, max: ${max}}`, limitBody(over));
}
// A downgrade under an existing BoQ: Team BoQ of 12 models, then Free; Generate?
const big = await qa.must(owner, "POST", `/projects/${P2.id}/boqs`, { name: "team 12 then free", inputs: { models: extra.slice(0, 12) } });
await qa.setPlan(org.id, "free");
const gen = await qa.call(owner, "POST", `/revisions/${big.currentRevision.id}/runs`);
console.log(`INFO Generate on a 12-model BoQ after a downgrade to Free: ${gen.status} ${JSON.stringify(gen.body).slice(0, 200)}`);
if (gen.status === 202) await qa.call(owner, "POST", `/runs/${gen.body.run.id}/cancel`).catch(() => null);
const editSmall = await qa.call(owner, "PATCH", `/revisions/${big.currentRevision.id}`, { inputs: { models: extra.slice(0, 11) } });
console.log(`INFO removing one model from it on Free (12 → 11, still over 2): ${JSON.stringify(limitBody(editSmall))}`);
t.ok(editSmall.status === 200, "after a downgrade, a BoQ over the limit can still be reduced (removing a model is not refused)", limitBody(editSmall));
const presetOnly = await qa.call(owner, "PATCH", `/revisions/${big.currentRevision.id}`, { inputs: { federationVersionId: null } });
console.log(`INFO a preset-only change (federation back to the org default) on that BoQ on Free: ${JSON.stringify(limitBody(presetOnly))}`);
t.ok(presetOnly.status === 200, "after a downgrade, a change that adds no model (a preset) is not refused", limitBody(presetOnly));
const toTwo = await qa.call(owner, "PATCH", `/revisions/${big.currentRevision.id}`, { inputs: { models: extra.slice(0, 2) } });
t.ok(toTwo.status === 200, "reducing it to the limit (2) is accepted", limitBody(toTwo));
await qa.setPlan(org.id, "free");
const problems = ctx.qa.problems().filter((p) => !/\b402\b|Payment Required/i.test(p.text));
t.ok(problems.length === 0, "no console errors, page errors, failed requests or 5xx (the expected 402 aside)", problems.slice(0, 5));
await qa.evidence("QA-S-138-limit", { add: add.body, create3: create3.body, createDefault: createDefault.body, dialogDetail: detail, newBoqTicked: ticked, generateAfterDowngrade: { status: gen.status }, reduceAfterDowngrade: limitBody(editSmall) });
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
