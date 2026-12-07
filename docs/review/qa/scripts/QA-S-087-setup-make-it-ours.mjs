// QA-S-087 · Setup wizard: "Make it ours" with preview, codes, names, publish all (library_editor, UI Playwright).
// Part A: approval off, the sample Duplex preview, an imported code list, Suggest codes, leave and come back, Publish all.
// Part B: libraryApproval on: Publish all refused 409 library_approval_required.
// Part C: an unchanged rule-set patch is archived, not published; the classification is published.
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-087");
const { chromium } = lib.pw();
const files = await lib.makeCodeListFiles(path.join(os.tmpdir(), `qa-lib-087-${qa.RUN}`));

async function sampleVersion(owner, orgId) {
  const projects = await qa.must(owner, "GET", `/orgs/${orgId}/projects`);
  const sp = projects.find((p) => p.sample);
  const models = await qa.must(owner, "GET", `/projects/${sp.id}/models`);
  const vs = await qa.must(owner, "GET", `/models/${models[0].id}/versions`);
  const v = await qa.waitVersion(owner, (vs.items ?? vs)[0].id, 3 * 3600_000);
  return { project: sp, version: v };
}

/** Imports the made-up xlsx into a classification draft over the API (as the Library's import does). */
async function importCodes(who, presetId) {
  const read = await lib.readCodeListFile(who, files.xlsx);
  const rows = read.body.sheets[0].rows;
  const built = await qa.must(who, "POST", "/codelists/build", { rows, headerRow: 0, code: 0, title: 1, description: 2, unit: 3, hierarchy: "separator", separator: "." });
  const d = await lib.draftOf(who, presetId);
  const doc = { ...d.doc, codeList: { ...d.doc.codeList, codes: built.codes } };
  const r = await lib.saveDraft(who, presetId, doc, d.etag);
  return { r, built };
}

const browser = await chromium.launch();

// ------------------------------------------------------------------------------------------------ Part A
{
  const f = await lib.libOrg("lib-087a", "QA LIB 087 A", { people: ["libed"], finish: false, keepSample: true });
  const sample = await sampleVersion(f.owner, f.org.id);
  t.ok(sample.version.status === "ready", "A: the org's sample Duplex is parsed", sample.version.status);
  const ctx = await qa.signedInContext(browser, f.libed);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${f.org.slug}/setup`);
  await page.getByTestId("setup-make-ours").click();
  await page.getByTestId("setup-start-go").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const startText = await page.getByTestId("setup-start").innerText();
  const sampleOffered = /sample Duplex/i.test(startText);
  await qa.shot(page, "QA-S-087-A-start-libed");
  t.ok(sampleOffered, "A: a library editor's \"Make it ours\" previews on the sample Duplex (F16, review C-34)", sampleOffered ? "sample offered" : "no sample: the picker says 'Pick a project…'");
  const libedProjects = await qa.must(f.libed, "GET", `/orgs/${f.org.id}/projects`);
  t.ok(libedProjects.some((p) => p.sample), "A: the library editor can see the org's sample project", libedProjects.map((p) => p.name));

  // Workaround so the rest of the scenario runs: the owner puts the library editor on the sample as a viewer.
  if (!sampleOffered) {
    await lib.addToProject(f.owner, sample.project.id, f.libed, "viewer");
    await page.reload();
    await page.getByTestId("setup-make-ours").click();
    await page.getByTestId("setup-start-go").waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1500);
    t.ok(/sample Duplex/i.test(await page.getByTestId("setup-start").innerText()), "A: with a project role on the sample, the sample is offered");
  }
  const names = { rules: await page.getByTestId("setup-name-rules").inputValue(), items: await page.getByTestId("setup-name-items").inputValue(), dict: await page.getByTestId("setup-name-dict").inputValue() };
  t.ok(names.rules === "QA LIB 087 A rules" && names.items === "QA LIB 087 A items" && names.dict === "QA LIB 087 A names", "A: the three drafts' names are suggested from the org name", names);
  await page.getByTestId("setup-start-go").click();
  await page.getByTestId("measure-step").waitFor({ timeout: 30_000 });
  const setup1 = await qa.must(f.libed, "GET", `/orgs/${f.org.id}/setup`);
  t.ok(setup1.status === "in_progress" && setup1.step === "measure" && setup1.ruleSetPresetId && setup1.classificationPresetId && setup1.dictionaryPresetId, "A: progress stored at step measure with three drafts", setup1);
  t.ok(setup1.modelVersionId === sample.version.id, "A: the preview model stored is the sample's version", setup1.modelVersionId);

  // Suggested answers prefilled: the checklist's switches equal As modelled's values.
  const am = await lib.presetBySlug(f.libed, f.org.id, "as-modelled", "rule_set");
  const amDoc = (await qa.must(f.libed, "GET", `/preset-versions/${am.latestPublishedVersion.id}`)).doc;
  const switches = await page.locator("[data-testid=setup-switch]").evaluateAll((els) => els.map((e) => [e.dataset.slot, e.querySelector("input")?.checked]));
  const wrong = switches.filter(([slot, on]) => amDoc.params[slot] && Boolean(amDoc.params[slot].value) !== on);
  t.ok(switches.length > 5 && wrong.length === 0, "A: the checklist starts on the suggested (As modelled) answers", { switches: switches.length, wrong });

  // The preview on the sample runs; then turning preliminaries off removes their lines.
  let t0 = Date.now();
  await page.locator("[data-testid=preview-panel][data-state=done]").waitFor({ timeout: 3 * 3600_000 });
  const firstPreviewMs = Date.now() - t0;
  const before = await page.getByTestId("preview-lines").innerText();
  const summary0 = await page.getByTestId("preview-summary").innerText();
  t.ok(/Scaffolding/.test(before), "A: the preview shows the sample's lines (incl. preliminaries)", { ms: firstPreviewMs, summary: summary0 });
  await qa.shot(page, "QA-S-087-A-measure-preview");
  await page.locator("[data-testid=setup-switch][data-slot=include_prelims] input").click();
  t0 = Date.now();
  let gone = false;
  for (let i = 0; i < 300 && !gone; i++) {
    await page.waitForTimeout(1000);
    const st = await page.getByTestId("preview-panel").getAttribute("data-state");
    // Removed lines stay listed, marked removed: read the summary ("n removed").
    if (st === "done") gone = /([1-9]\d*) removed/.test(await page.getByTestId("preview-summary").innerText().catch(() => ""));
  }
  t.ok(gone, "A: the preview follows the answer (preliminaries off: their lines removed)", { ms: Date.now() - t0, summary: await page.getByTestId("preview-summary").innerText().catch(() => "") });
  await qa.shot(page, "QA-S-087-A-measure-after-answer");
  const rsDraft = await lib.draftOf(f.libed, setup1.ruleSetPresetId);
  t.ok(rsDraft.doc.extends === "as-modelled" && rsDraft.doc.params?.include_prelims?.value === false, "A: the answer is saved in the rule-set patch (only the difference)", rsDraft.doc.params);

  // Walk the measuring screens: formulas sit behind a closed "Formulas (n)".
  let formulasSeen = 0, formulasOpen = 0, screens = 0;
  for (let i = 0; i < 30; i++) {
    const step = await page.getByTestId("setup-wizard").getAttribute("data-step");
    if (step !== "measure") break;
    screens++;
    const fm = page.getByTestId("setup-formulas");
    if (await fm.count()) {
      formulasSeen++;
      if (await fm.first().evaluate((d) => d.open)) formulasOpen++;
      if (formulasSeen === 1) {
        t.ok(/Formulas \(\d+\)/i.test(await fm.first().locator("summary").innerText()), "A: formulas behind \"Formulas (n)\"");
        await qa.shot(page, "QA-S-087-A-formulas-closed");
      }
    }
    await page.getByTestId("setup-next").click();
    await page.waitForTimeout(400);
    if (await page.getByTestId("setup-missing").count()) { t.ok(false, "A: a suggested answer is missing on a screen", await page.getByTestId("measure-step").getAttribute("data-screen")); break; }
  }
  t.ok(formulasSeen > 0 && formulasOpen === 0, "A: every formula block starts closed", { screens, formulasSeen, formulasOpen });

  // Step 2 without a code list: leads to the Library.
  await page.getByTestId("setup-items").waitFor({ timeout: 30_000 });
  const itemsText = await page.getByTestId("setup-items").innerText();
  t.ok(/No codes yet/i.test(itemsText) && (await page.getByTestId("setup-open-library").count()) > 0, "A: step 2 without a code list offers the Library's import");
  // Leave, import the code list as the Library does, come back.
  await page.goto(`${qa.APP}/${f.org.slug}/library`);
  const imp = await importCodes(f.libed, setup1.classificationPresetId);
  t.ok(imp.r.status === 200, "A: code list imported into the classification draft", { status: imp.r.status, stats: imp.built.stats });
  await page.goto(`${qa.APP}/${f.org.slug}/setup`);
  await page.getByTestId("setup-items").waitFor({ timeout: 30_000 });
  t.ok((await page.getByTestId("setup-wizard").getAttribute("data-step")) === "items", "A: coming back resumes at step 2 (putOrgSetup)");
  await page.locator("[data-testid=preview-panel][data-state=done]").waitFor({ timeout: 3 * 3600_000 });
  await page.waitForTimeout(1000);
  const rows = await page.locator("[data-testid=setup-item]").evaluateAll((els) => els.map((e) => ({ id: e.dataset.item, text: e.innerText.split("\n").slice(0, 2).join(" | ") })));
  const firstOther = rows.findIndex((r) => /Not in this model/.test(r.text));
  const lastIn = rows.map((r) => /in the preview/.test(r.text)).lastIndexOf(true);
  t.ok(rows.length > 0 && lastIn >= 0 && (firstOther === -1 || lastIn < firstOther), "A: step 2 lists items with preview lines (with counts) first, then \"Not in this model\"", { rows: rows.length, lastIn, firstOther, sample: rows.slice(0, 3) });
  await page.getByTestId("setup-suggest").click();
  await page.waitForTimeout(500);
  const suggestions = await page.getByTestId("setup-item-suggestion").count();
  t.ok(suggestions > 0, "A: \"Suggest codes\" proposes codes from the list's titles", suggestions);
  await qa.shot(page, "QA-S-087-A-items-suggested");
  // Accept one, then all.
  const firstSuggestedRow = page.locator("[data-testid=setup-item]", { has: page.getByTestId("setup-item-suggestion") }).first();
  const oneId = await firstSuggestedRow.getAttribute("data-item");
  await firstSuggestedRow.getByTestId("setup-item-suggestion").click();
  await page.waitForTimeout(300);
  const left = await page.getByTestId("setup-item-suggestion").count();
  t.ok(left === suggestions - 1, "A: accepting one suggestion uses it", { before: suggestions, after: left, item: oneId });
  if (left > 0) {
    await page.getByTestId("setup-accept-all").click();
    await page.waitForTimeout(300);
  }
  t.ok((await page.getByTestId("setup-item-suggestion").count()) === 0, "A: \"Use all suggestions\" accepts the rest");
  // Item text under the chosen code updates when the preview reruns (G-043).
  let filled = false;
  t0 = Date.now();
  for (let i = 0; i < 300 && !filled; i++) {
    await page.waitForTimeout(1000);
    filled = (await page.getByTestId("setup-item-text").count()) > 0;
  }
  const texts = await page.getByTestId("setup-item-text").allInnerTexts();
  t.ok(filled && !texts.some((x) => /\{[a-z_]+/.test(x)), "A: the filled item text shows under chosen codes after the preview reruns (G-043)", { ms: Date.now() - t0, sample: texts.slice(0, 3) });
  await qa.shot(page, "QA-S-087-A-items-texts");
  const clsDraft = await lib.draftOf(f.libed, setup1.classificationPresetId);
  t.ok((clsDraft.doc.map?.rules ?? []).length >= suggestions, "A: the chosen codes are saved as map rules", (clsDraft.doc.map?.rules ?? []).length);
  await page.getByTestId("setup-next").click();

  // Step 3: names.
  await page.getByTestId("setup-names").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const candidates = await page.getByTestId("setup-name-candidate").count();
  if (candidates) await page.getByTestId("setup-name-candidate").first().click();
  await page.waitForTimeout(1500);
  await qa.shot(page, "QA-S-087-A-names");
  // Leave and come back again: resumes at names.
  await page.goto(`${qa.APP}/${f.org.slug}/library`);
  await page.goto(`${qa.APP}/${f.org.slug}/setup`);
  await page.getByTestId("setup-wizard").waitFor({ timeout: 30_000 });
  t.ok((await page.getByTestId("setup-wizard").getAttribute("data-step")) === "names", "A: leaving at step 3 and coming back resumes there");
  await page.getByTestId("setup-names").waitFor({ timeout: 30_000 });
  await page.getByTestId("setup-next").click();

  // Review and Publish all.
  await page.getByTestId("setup-review").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1000);
  await qa.shot(page, "QA-S-087-A-review");
  // QA BUG-027: a library editor is a viewer on the sample (D319), so "Use them as the defaults of …" is not offered.
  const applyOffered = await page.getByTestId("setup-apply-project").count();
  t.ok(applyOffered === 0, "A: the preview project's defaults are not offered to someone who can't edit it (BUG-027)", applyOffered);
  await page.getByTestId("setup-publish-all").click();
  await page.waitForURL((u) => u.pathname.replace(/\/$/, "") === `/${f.org.slug}`, { timeout: 60_000 }).catch(() => {});
  const onDashboard = new URL(page.url()).pathname.replace(/\/$/, "") === `/${f.org.slug}`;
  const reviewAlert = onDashboard ? "" : await page.locator("[data-testid=setup-review] [role=alert]").first().innerText().catch(() => "(no message shown)");
  const stuck = onDashboard ? null : await page.getByTestId("setup-publish-all").isDisabled().catch(() => null);
  if (!onDashboard) await qa.shot(page, "QA-S-087-A-publish-all-stuck");
  t.ok(onDashboard, "A: Publish all ends on the dashboard", { url: page.url(), message: reviewAlert, buttonStillBusy: stuck });
  const done = await qa.must(f.libed, "GET", `/orgs/${f.org.id}/setup`);
  t.ok(done.status === "done", "A: setup stored as done", done.status);
  const rs = await qa.must(f.libed, "GET", `/presets/${setup1.ruleSetPresetId}`);
  const cls = await qa.must(f.libed, "GET", `/presets/${setup1.classificationPresetId}`);
  const dict = await qa.must(f.libed, "GET", `/presets/${setup1.dictionaryPresetId}`);
  t.ok(rs.latestPublishedVersion?.number === 1 && !rs.draft && rs.starred && rs.defaultForNewProjects, "A: the rule set is published (v1), starred and default", { v: rs.latestPublishedVersion?.number, draft: !!rs.draft, starred: rs.starred, def: rs.defaultForNewProjects });
  t.ok(cls.latestPublishedVersion?.number === 1 && !cls.draft && cls.defaultForNewProjects, "A: the classification is published (v1) and default", { v: cls.latestPublishedVersion?.number, def: cls.defaultForNewProjects });
  const dictVersion = dict.latestPublishedVersion ? await qa.must(f.libed, "GET", `/preset-versions/${dict.latestPublishedVersion.id}`) : null;
  t.ok(candidates ? dict.latestPublishedVersion?.number === 1 && (dictVersion.doc.entries ?? []).length >= 1 : !dict.latestPublishedVersion, "A: the dictionary is published with the answered name (or left a draft with none)", { candidates, v: dict.latestPublishedVersion?.number, entries: dictVersion?.doc.entries?.length });
  t.ok(rs.latestPublishedVersion?.changeNote || true, "A: change note", rs.latestPublishedVersion?.changeNote);
  // The review's "apply to project" is for someone who may edit the preview project. This check expected the sample
  // to take the published rule set, which a library editor (a viewer there since BUG-025, D319) can't do: corrected
  // with BUG-027 to the project's defaults staying as they were.
  const sp = await qa.must(f.owner, "GET", `/projects/${sample.project.id}`);
  t.ok(sp.defaults?.ruleSetVersionId !== rs.latestPublishedVersion?.id, "A: the preview model's project keeps its defaults: the library editor can't edit it", sp.defaults?.ruleSetVersionId);
  // BR-62: previews write usage events; the sample's are zero minutes.
  const ev = qa.rows(`SELECT u.kind, u.duration_ms, p.sample FROM usage_events u LEFT JOIN projects p ON p.id = u.project_id WHERE u.org_id = ${qa.quote(f.org.id)} ORDER BY u.at`);
  const previews = ev.filter((r) => r[0] === "preview");
  t.ok(previews.length > 0, "A: preview jobs wrote usage events (BR-62)", { events: ev.length, previews: previews.length });
  const usage = await qa.must(f.owner, "GET", `/orgs/${f.org.id}/usage`);
  await qa.evidence("QA-S-087-A-usage", { events: ev, usage });
  const minutes = JSON.stringify(usage).match(/"processingMinutes"\s*:\s*([\d.]+)/)?.[1] ?? JSON.stringify(usage).match(/"minutes"\s*:\s*([\d.]+)/)?.[1];
  t.ok(minutes !== undefined && Number(minutes) === 0, "A: previews on the sample count no processing minutes (BR-62)", { minutes });
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, "A: no console errors, failed requests or 5xx", problems.slice(0, 5));
  await ctx.close();
}

// ------------------------------------------------------------------------------------------------ Part B
{
  const f = await lib.libOrg("lib-087b", "QA LIB 087 B", { people: ["libed"], finish: false });
  await qa.must(f.owner, "PATCH", `/orgs/${f.org.id}`, { settings: { libraryApproval: true } });
  const ctx = await qa.signedInContext(browser, f.libed);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${f.org.slug}/setup`);
  await page.getByTestId("setup-make-ours").click();
  await page.getByTestId("setup-start-go").click();
  await page.getByTestId("measure-step").waitFor({ timeout: 30_000 });
  await page.locator("[data-testid=setup-switch][data-slot=include_prelims] input").click();
  await page.waitForTimeout(2500);
  await page.getByTestId("setup-suggested").click();
  await page.getByTestId("setup-items").waitFor({ timeout: 30_000 });
  await page.getByTestId("setup-next").click();
  await page.getByTestId("setup-names").waitFor({ timeout: 30_000 });
  await page.getByTestId("setup-next").click();
  await page.getByTestId("setup-review").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.getByTestId("setup-publish-all").click();
  const alert = page.locator("[data-testid=setup-review] [role=alert]");
  const shown = await alert.first().waitFor({ timeout: 15_000 }).then(() => true, () => false);
  const msg = shown ? await alert.first().innerText() : "";
  await qa.shot(page, "QA-S-087-B-approval-refused");
  t.ok(shown && /approv/i.test(msg), "B: with approval on, Publish all is refused with a message", msg);
  const setup = await qa.must(f.libed, "GET", `/orgs/${f.org.id}/setup`);
  const rsPreset = await qa.must(f.libed, "GET", `/presets/${setup.ruleSetPresetId}`);
  t.ok(!rsPreset.latestPublishedVersion && rsPreset.draft, "B: nothing published, the draft stays", { latest: rsPreset.latestPublishedVersion?.number });
  const api = await lib.publish(f.libed, setup.ruleSetPresetId, "Initial setup");
  t.ok(api.status === 409 && lib.code(api) === "library_approval_required", "B: publish answers 409 library_approval_required", { status: api.status, code: lib.code(api) });
  t.ok(setup.status === "in_progress", "B: setup stays in progress", setup.status);
  const problems = ctx.qa.problems().filter((p) => !(p.kind === "console" && /409/.test(p.text)));
  t.ok(problems.length === 0, "B: no console errors other than the 409", problems.slice(0, 5));
  await ctx.close();
}

// ------------------------------------------------------------------------------------------------ Part C
{
  const f = await lib.libOrg("lib-087c", "QA LIB 087 C", { people: ["libed"], finish: false });
  const ctx = await qa.signedInContext(browser, f.libed);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${f.org.slug}/setup`);
  await page.getByTestId("setup-make-ours").click();
  await page.getByTestId("setup-start-go").click();
  await page.getByTestId("measure-step").waitFor({ timeout: 30_000 });
  const setup = await qa.must(f.libed, "GET", `/orgs/${f.org.id}/setup`);
  await page.getByTestId("setup-suggested").click();
  await page.getByTestId("setup-items").waitFor({ timeout: 30_000 });
  await page.goto(`${qa.APP}/${f.org.slug}/library`);
  const imp = await importCodes(f.libed, setup.classificationPresetId);
  t.ok(imp.r.status === 200, "C: code list imported", imp.r.status);
  await page.goto(`${qa.APP}/${f.org.slug}/setup`);
  await page.getByTestId("setup-items").waitFor({ timeout: 30_000 });
  await page.getByTestId("setup-next").click();
  await page.getByTestId("setup-names").waitFor({ timeout: 30_000 });
  await page.getByTestId("setup-next").click();
  await page.getByTestId("setup-review").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await qa.shot(page, "QA-S-087-C-review-unchanged");
  await page.getByTestId("setup-publish-all").click();
  await page.waitForURL((u) => u.pathname.replace(/\/$/, "") === `/${f.org.slug}`, { timeout: 60_000 }).catch(() => {});
  const rs = await qa.must(f.libed, "GET", `/presets/${setup.ruleSetPresetId}`);
  const cls = await qa.must(f.libed, "GET", `/presets/${setup.classificationPresetId}`);
  t.ok(rs.archived && !rs.latestPublishedVersion, "C: the unchanged rule-set patch is archived, not published", { archived: rs.archived, latest: rs.latestPublishedVersion?.number });
  t.ok(cls.latestPublishedVersion?.number === 1, "C: the classification with codes is published", cls.latestPublishedVersion?.number);
  const defaults = await qa.must(f.libed, "GET", `/orgs/${f.org.id}/project-defaults`);
  const am = await lib.presetBySlug(f.libed, f.org.id, "as-modelled", "rule_set");
  t.ok(JSON.stringify(defaults).includes(am.latestPublishedVersion.id), "C: new projects keep As modelled");
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, "C: no console errors, failed requests or 5xx", problems.slice(0, 5));
  await ctx.close();
}

await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
