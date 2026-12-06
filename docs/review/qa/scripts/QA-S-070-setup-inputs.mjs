// QA-S-070 · BoQ inputs on the Setup tab (estimator; approver read-only; owner sets the preset policy; UI Playwright + API).
// "Tender A" on S01; the Setup tab adds S07, switches the rule set (version or preset), adds a classification and the
// Dutch seed; the "differs from the project default" marks; pending changes until Generate; the approver's read-only
// view; a preset the org's policy doesn't allow (the policy is put back).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-070");
const { owner, org, project, people } = await run.runOrg("s070", ["est", "appr"]);
const { est, appr } = people;
const wall = await run.modelWith(est, project.id, "S01", "Wall");
const arc = await run.modelWith(est, project.id, "S07", "ARC");
const boq = await qa.createBoq(est, project.id, "Tender A", { models: [{ modelId: wall.model.id, modelVersionId: wall.version.id, discipline: "architecture" }] });
const rev = boq.currentRevision.id;
const first = await run.generateAndWait(est, rev);
const inputsNow = async () => (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision;
const orgNow = await qa.must(owner, "GET", `/orgs/${org.id}`);
const browser = await chromium.launch();
const ev = {};
try {
  t.ok(["complete", "needs_input"].includes(first.status), "Tender A has a finished run", first.status);
  const before = await inputsNow();
  ev.before = before.inputs;
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
  await page.goto(`${base}?tab=setup`);
  await page.getByTestId("setup-tab").waitFor({ timeout: 30_000 });
  const settle = async () => { await qa.sleep(300); await page.locator('[data-testid="setup-tab"][aria-busy="false"]').waitFor({ timeout: 15_000 }); await qa.sleep(500); };

  // 1a. Add S07.
  await page.getByTestId("use-model-ARC").check();
  await settle();
  let r = await inputsNow();
  t.ok(r.inputs.models.length === 2 && r.inputs.models.some((m) => m.modelId === arc.model.id && m.modelVersionId === arc.version.id), "adding S07 saves it on the working version (PATCH /revisions/{r})", r.inputs.models.map((m) => m.modelId === arc.model.id ? "ARC" : "Wall"));
  t.ok(r.id === rev, "the same working revision is changed");

  // 1b. Switch the rule set: another version if the preset has one, else another rule set.
  const rsVersions = await page.getByTestId("rule-set-version").locator("option").evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })));
  const rsPresets = await page.getByTestId("rule-set-select").locator("option").evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent, selected: o.selected })));
  ev.ruleSets = { versions: rsVersions, presets: rsPresets.map((p) => p.text) };
  const otherVersion = rsVersions.find((v) => v.value !== before.inputs.ruleSetVersionId);
  if (otherVersion) await page.getByTestId("rule-set-version").selectOption(otherVersion.value);
  else await page.getByTestId("rule-set-select").selectOption(rsPresets.find((p) => !p.selected && p.value).value);
  await settle();
  r = await inputsNow();
  t.ok(r.inputs.ruleSetVersionId && r.inputs.ruleSetVersionId !== before.inputs.ruleSetVersionId, otherVersion ? "switching the rule set version saves it" : "switching the rule set saves it (its preset has one version)", { from: before.inputs.ruleSetVersionId, to: r.inputs.ruleSetVersionId });

  // 1c. Add a classification.
  const cls = await page.getByTestId("add-classification").locator("option:not([disabled])").evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent })).filter((o) => o.value));
  ev.classificationsOffered = cls.map((c) => c.text);
  const clsBefore = r.inputs.classificationVersionIds.length;
  await page.getByTestId("add-classification").selectOption(cls[0].value);
  await settle();
  r = await inputsNow();
  t.ok(r.inputs.classificationVersionIds.length === clsBefore + 1, "adding a classification saves it", { before: clsBefore, after: r.inputs.classificationVersionIds.length, added: cls[0].text });

  // 1d. Add the Dutch seed (from the dictionary picker or the seed hint).
  const dicts = await page.getByTestId("add-dictionary").locator("option").evaluateAll((os) => os.map((o) => ({ value: o.value, text: o.textContent, disabled: o.disabled })));
  ev.dictionariesOffered = dicts.map((d) => d.text);
  const dutch = dicts.find((d) => /dutch|nederlands/i.test(d.text) && !d.disabled);
  const dictBefore = r.inputs.dictionaryVersionIds.length;
  if (dutch) await page.getByTestId("add-dictionary").selectOption(dutch.value);
  await settle();
  r = await inputsNow();
  t.ok(dutch && r.inputs.dictionaryVersionIds.length === dictBefore + 1, "adding the Dutch seed saves it", { offered: !!dutch, before: dictBefore, after: r.inputs.dictionaryVersionIds.length });
  t.ok(await page.getByTestId("project-dictionary").count() === 1, "the project dictionary stays last, fixed");
  ev.after = r.inputs;

  // 2. Marks: what differs from the project default.
  const project0 = await qa.must(est, "GET", `/projects/${project.id}`);
  ev.projectDefaults = project0.defaults;
  const marks = await page.getByTestId("differs-from-default").count();
  const clsMarks = await page.locator('[data-testid="chosen-classification"] [data-testid="differs-from-default"]').count();
  const dictMarks = await page.locator('[data-testid="chosen-dictionary"] [data-testid="differs-from-default"]').count();
  t.ok(marks >= 2 && clsMarks >= 1 && dictMarks >= 1, "inputs that differ from the project default are marked (review D-29)", { marks, clsMarks, dictMarks });
  await qa.shot(page, "QA-S-070-setup");

  // Pending until Generate (review C-08).
  t.ok(["inputs.models", "inputs.ruleSet", "inputs.classifications", "inputs.dictionaries"].every((k) => r.pendingChanges.includes(k)), "the revision lists the changed inputs as pending", r.pendingChanges);
  await page.goto(base);
  const banner = page.getByTestId("pending-banner");
  await banner.waitFor({ timeout: 15_000 });
  const btext = (await banner.innerText()).replace(/\s+/g, " ");
  t.ok(/not applied yet/.test(btext), "the header shows the pending inputs", btext.slice(0, 200));

  // 3. Approver: read-only.
  const actx = await qa.signedInContext(browser, appr);
  const apage = await actx.newPage();
  await apage.goto(`${base}?tab=setup`);
  await apage.getByTestId("setup-tab").waitFor({ timeout: 30_000 });
  const readOnly = await apage.getByText("These inputs can't be changed", { exact: false }).count();
  const enabled = await apage.locator('[data-testid="setup-tab"] select:not([disabled]), [data-testid="setup-tab"] input[type=checkbox]:not([disabled])').count();
  const adders = await apage.locator('[data-testid^="add-"], [data-testid^="remove-"]').count();
  t.ok(readOnly === 1 && enabled === 0 && adders === 0, "the approver sees the inputs read-only", { readOnly, enabled, adders });
  const apatch = await qa.call(appr, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: [] } });
  t.ok(apatch.status === 403, "the approver's PATCH is refused (403)", `${apatch.status} ${apatch.body?.code ?? ""}`);
  await qa.shot(apage, "QA-S-070-approver");

  // 4. A preset the org's policy doesn't allow: classifications only the firm's own.
  const setPolicy = (presetPolicy) => qa.call(owner, "PATCH", `/orgs/${org.id}`, { settings: { ...orgNow.settings, presetPolicy } });
  try {
    const pol = await setPolicy({ classification: { allow: "firm" } });
    t.ok(pol.status === 200, "the owner sets the policy: classifications from the firm only", `${pol.status} ${pol.body?.code ?? ""}`);
    // The one already chosen keeps working (not retroactive); a new system one is refused.
    const chosen = r.inputs.classificationVersionIds;
    const sys = cls.find((c) => !chosen.some((id) => id === c.value)) ?? null;
    const allCls = await qa.must(est, "GET", `/orgs/${org.id}/presets?kind=classification`);
    const items = allCls.items ?? allCls;
    const notChosen = items.find((p) => p.layer === "system" && p.latestPublishedVersion && !chosen.includes(p.latestPublishedVersion.id));
    ev.policy = { notChosen: notChosen?.name, allowedFlag: notChosen?.allowed, sys: sys?.text };
    t.ok(notChosen && notChosen.allowed === false, "the listing marks a system classification not allowed", ev.policy);
    const refused = await qa.call(est, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: [...chosen, notChosen.latestPublishedVersion.id] } });
    t.ok(refused.status === 409 && refused.body?.code === "preset_not_allowed", "a disallowed preset is refused (409 preset_not_allowed, review D-29)", `${refused.status} ${refused.body?.code} ${JSON.stringify(refused.body?.details ?? {})}`);
    const keep = await qa.call(est, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: chosen } });
    t.ok(keep.status === 200, "what the BoQ already uses keeps working (not retroactive)", keep.status);
    await page.goto(`${base}?tab=setup`);
    await page.getByTestId("setup-tab").waitFor({ timeout: 30_000 });
    await qa.sleep(1500);
    const offered = await page.getByTestId("add-classification").locator("option").evaluateAll((os) => os.map((o) => o.textContent)).catch(() => []);
    const marked = await page.locator('[data-testid="chosen-classification"] [data-testid="not-allowed"]').count();
    t.ok(!offered.some((o) => o === notChosen.name || o.startsWith(notChosen.name)), "the Setup tab doesn't offer the disallowed classification", offered);
    t.ok(marked === 1, "the chosen system classification is marked \"not allowed for new choices\"", marked);
    await qa.shot(page, "QA-S-070-policy");
  } finally {
    const back = await setPolicy({});
    t.ok(back.status === 200, "the policy is removed again", back.status);
  }

  // Generate: the pending changes are applied.
  const g = await run.generateAndWait(est, rev);
  const after = await inputsNow();
  t.ok(["complete", "needs_input"].includes(g.status) && after.pendingChanges.length === 0, "after Generate nothing is pending", { status: g.status, pending: after.pendingChanges });
  t.ok(g.stats.lines > first.stats.lines, "the new run measures both models", [first.stats.lines, g.stats.lines]);
  for (const c of [ctx, actx]) t.ok(c.qa.problems().length === 0, "no console errors, failed requests or 5xx", c.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-070", ev);
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
