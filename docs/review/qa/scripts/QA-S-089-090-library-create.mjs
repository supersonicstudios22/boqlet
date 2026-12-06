// QA-S-089 · Library page: kinds, system presets, examples, advanced (member; library_editor).
// QA-S-090 · Create presets: empty, copy, "Based on it" (library_editor).
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-089/090");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-089", "QA LIB 089", { people: ["libed", "member"] });
const browser = await chromium.launch();
const KINDS = ["rule_set", "classification", "dictionary", "federation", "resolution"];

// ------------------------------------------------------------------------------------------- QA-S-089 member
{
  const ctx = await qa.signedInContext(browser, f.member);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${f.org.slug}/library`);
  await page.getByTestId("library-list").waitFor({ timeout: 30_000 });
  const tabs = await Promise.all(KINDS.map((k) => page.getByTestId(`library-kind-${k}`).count()));
  t.ok(tabs.every((n) => n === 1), "089: the Library has a tab per kind (rule sets, classifications, dictionaries, federation, resolution)", tabs);
  const order = await page.locator("nav [data-testid^=library-]").evaluateAll((els) => els.map((e) => e.dataset.testid));
  t.ok(order.indexOf("library-advanced") === order.indexOf("library-kind-federation") - 1, "089: federation and resolution sit after an \"Advanced\" label", order);
  t.ok((await page.getByTestId("library-new").count()) === 0, "089: a member sees no \"New\"");
  const all = await qa.must(f.member, "GET", `/orgs/${f.org.id}/presets`);
  const examples = all.filter((p) => p.example);
  for (const k of KINDS) {
    await page.getByTestId(`library-kind-${k}`).click();
    await page.waitForTimeout(800);
    const listed = await page.locator("[data-testid=library-table] [data-testid=library-row]").evaluateAll((els) => els.map((e) => e.dataset.preset));
    const exListed = await page.locator("[data-testid=library-examples-table] [data-testid=library-row]").evaluateAll((els) => els.map((e) => e.dataset.preset));
    const sys = all.filter((p) => p.kind === k && !p.example).map((p) => p.id);
    const ex = examples.filter((p) => p.kind === k).map((p) => p.id);
    t.ok(sys.every((id) => listed.includes(id)) && !listed.some((id) => ex.includes(id)), `089: ${k}: presets listed, examples not in the main list`, { listed: listed.length, sys: sys.length });
    t.ok(ex.every((id) => exListed.includes(id)), `089: ${k}: examples only under "Examples"`, { examples: ex.length, shown: exListed.length });
    if (k === "rule_set") await qa.shot(page, "QA-S-089-member-rule-sets");
  }
  // Examples hidden from pickers elsewhere (the create form, the setup wizard): `example: true` flag.
  t.ok(examples.length >= 5 && examples.every((p) => p.layer === "system"), "089: shipped examples are flagged (C-42)", examples.map((p) => p.slug));
  // BR-53: no compliance claim in system presets' names or descriptions.
  const claims = all.filter((p) => p.layer === "system" && /complian|certified|conforms? to|in accordance with|official/i.test(`${p.name} ${p.description ?? ""}`));
  t.ok(claims.length === 0, "089: no system preset claims compliance with a standard (BR-53)", claims.map((p) => `${p.slug}: ${p.description}`));
  // A system preset opens read-only.
  const am = all.find((p) => p.slug === "as-modelled");
  await page.goto(`${qa.APP}/${f.org.slug}/library/rule_set/${am.id}`);
  await page.getByTestId("preset-page").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  t.ok(/system/i.test(await page.getByTestId("preset-layer").innerText()), "089: the system preset is marked as such");
  const editControls = await Promise.all(["discard-draft", "preset-archive", "preset-default-toggle", "preset-details"].map((id) => page.getByTestId(id).count()));
  t.ok(editControls.every((n) => n === 0), "089: no edit, archive, default or details controls for the member", editControls);
  const enabledInputs = await page.locator("[data-testid=preset-page] main input:not([disabled]):not([readonly]), [data-testid=preset-page] textarea:not([disabled]):not([readonly])").count();
  const anyEnabledFormFields = await page.locator("[data-testid=preset-page] input:not([type=checkbox]):not([disabled]):not([readonly]), [data-testid=preset-page] textarea:not([disabled]):not([readonly])").count();
  t.ok(anyEnabledFormFields === 0, "089: the member's editor is read-only (no editable fields)", { enabledInputs, anyEnabledFormFields });
  await qa.shot(page, "QA-S-089-member-system-preset", { fullPage: true });
  await page.getByTestId("preset-tab-versions").click();
  await page.waitForTimeout(1000);
  const versions = await qa.must(f.member, "GET", `/presets/${am.id}/versions`);
  t.ok(versions.length >= 1, "089: the member lists the system preset's versions", versions.length);
  // A member's writes are refused.
  const c = await qa.call(f.member, "POST", `/orgs/${f.org.id}/presets`, { kind: "dictionary", name: "member try", start: { mode: "empty" } });
  t.ok(c.status === 403, "089: a member can't create a preset (403)", c.status);
  const d = await qa.call(f.member, "PUT", `/presets/${am.id}/draft`, { doc: {} });
  t.ok(d.status === 403 || d.status === 409, "089: a member can't save a draft of a system preset", d.status);
  // The member's own route to a new preset says not allowed.
  await page.goto(`${qa.APP}/${f.org.slug}/library/dictionary/new`);
  await page.waitForTimeout(1500);
  t.ok((await page.getByTestId("create-preset").count()) === 0, "089: the member's /library/dictionary/new shows no form");
  t.ok(ctx.qa.problems().length === 0, "089: member screens without console errors or 5xx", ctx.qa.problems().slice(0, 5));
  await ctx.close();
}

// ------------------------------------------------------------------------------------- QA-S-089/090 library editor
{
  const ctx = await qa.signedInContext(browser, f.libed);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${f.org.slug}/library`);
  await page.getByTestId("library-list").waitFor({ timeout: 30_000 });
  t.ok((await page.getByTestId("library-new").count()) === 1, "089: the library editor sees \"New\"");
  await page.getByTestId("library-examples").locator("summary").click();
  await page.waitForTimeout(400);
  await qa.shot(page, "QA-S-089-libed-examples");
  await page.getByTestId("library-kind-federation").click();
  await page.waitForTimeout(600);
  await qa.shot(page, "QA-S-089-libed-advanced");

  const am = await lib.presetBySlug(f.libed, f.org.id, "as-modelled", "rule_set");
  const created = [];
  async function createVia(kind, mode, name, basedOn, sourceSlug) {
    await page.goto(`${qa.APP}/${f.org.slug}/library/${kind}/new`);
    await page.getByTestId("create-preset").waitFor({ timeout: 30_000 });
    if (await page.getByTestId("licence-ok").count()) await page.getByTestId("licence-ok").click();
    await page.getByTestId("preset-name-input").fill(name);
    if (basedOn) await page.locator("#preset-based-on").fill(basedOn);
    await page.getByTestId(`start-${mode}`).check();
    if (mode !== "empty" && sourceSlug) {
      const src = await lib.presetBySlug(f.libed, f.org.id, sourceSlug, kind);
      await page.getByTestId("preset-source").selectOption(src.id);
      await page.waitForTimeout(600);
    }
    await page.getByTestId("create-preset-submit").click();
    await page.waitForURL(new RegExp(`/library/${kind}/[0-9a-f-]{36}`), { timeout: 30_000 }).catch(() => {});
    const id = page.url().match(/\/library\/[a-z_]+\/([0-9a-f-]{36})/)?.[1];
    await page.getByTestId("preset-page").waitFor({ timeout: 30_000 }).catch(() => {});
    const p = id ? await qa.must(f.libed, "GET", `/presets/${id}`) : null;
    created.push(p);
    return p;
  }
  // Rule sets: empty, copy of As modelled, patch on As modelled ("Based on it", FL-6).
  const rsEmpty = await createVia("rule_set", "empty", "QA 090 empty rule set");
  t.ok(rsEmpty?.draft && rsEmpty.layer === "org", "090: empty rule set opens its editor with a draft", rsEmpty?.draft?.id);
  const rsCopy = await createVia("rule_set", "copy", "QA 090 copy of As modelled", "", "as-modelled");
  const rsCopyDraft = await lib.draftOf(f.libed, rsCopy.id);
  t.ok(rsCopyDraft && !rsCopyDraft.doc.extends && (rsCopyDraft.doc.items ?? []).length > 10, "090: copy of As modelled is a full rule set draft", { items: rsCopyDraft?.doc.items?.length });
  const rsPatch = await createVia("rule_set", "patch", "QA 090 patch on As modelled", "Our house rules, based on As modelled", "as-modelled");
  const rsPatchDraft = await lib.draftOf(f.libed, rsPatch.id);
  t.ok(rsPatchDraft?.doc.extends === "as-modelled" && rsPatchDraft.extendsVersionId === am.latestPublishedVersion.id, "090: the patch extends As modelled's latest version", { extends: rsPatchDraft?.doc.extends });
  t.ok(rsPatch.basedOn === "Our house rules, based on As modelled", "090: \"Based on\" text kept", rsPatch.basedOn);
  // The patch's editor says what it changes over the original (nothing yet).
  await page.waitForTimeout(1500);
  await qa.shot(page, "QA-S-090-patch-editor", { fullPage: true });
  const patchPage = await page.locator("main").innerText();
  t.ok(/As modelled/.test(patchPage), "090: the patch's page names the original it is based on");
  // Classification and dictionary: empty and copy.
  const clsEmpty = await createVia("classification", "empty", "QA 090 empty classification");
  t.ok(clsEmpty?.draft, "090: empty classification has a draft");
  const clsCopy = await createVia("classification", "copy", "QA 090 copy classification", "", (await qa.must(f.libed, "GET", `/orgs/${f.org.id}/presets?kind=classification`)).find((p) => !p.example && p.latestPublishedVersion)?.slug);
  t.ok(clsCopy?.draft, "090: copied classification has a draft", clsCopy?.name);
  const dEmpty = await createVia("dictionary", "empty", "QA 090 empty dictionary");
  t.ok(dEmpty?.draft, "090: empty dictionary has a draft");
  const dCopy = await createVia("dictionary", "copy", "QA 090 copy of the global seed", "", "global-seed");
  const dCopyDraft = await lib.draftOf(f.libed, dCopy.id);
  t.ok((dCopyDraft?.doc.terms ?? []).length > 10 || (dCopyDraft?.doc.entries ?? []).length > 10, "090: copied dictionary carries the seed's terms and entries", { terms: dCopyDraft?.doc.terms?.length, entries: dCopyDraft?.doc.entries?.length });
  t.ok((await page.getByTestId("start-patch").count()) === 0, "090: \"patch\" is offered for rule sets only");
  // Names: 200 characters accepted, 201 refused; Unicode kept.
  const n200 = "Č".repeat(10) + "x".repeat(190);
  const ok200 = await qa.call(f.libed, "POST", `/orgs/${f.org.id}/presets`, { kind: "dictionary", name: n200, start: { mode: "empty" } });
  t.ok(ok200.status === 201 && ok200.body.name === n200, "090: a 200-character Unicode name is accepted as written", ok200.status);
  const bad201 = await qa.call(f.libed, "POST", `/orgs/${f.org.id}/presets`, { kind: "dictionary", name: "y".repeat(201), start: { mode: "empty" } });
  t.ok(bad201.status === 400, "090: a 201-character name is refused (400)", { status: bad201.status, code: lib.code(bad201) });
  const blank = await qa.call(f.libed, "POST", `/orgs/${f.org.id}/presets`, { kind: "dictionary", name: "   ", start: { mode: "empty" } });
  t.ok(blank.status === 400, "090: a blank name is refused (400)", { status: blank.status, code: lib.code(blank) });
  const maxLen = await page.goto(`${qa.APP}/${f.org.slug}/library/dictionary/new`).then(() => page.getByTestId("preset-name-input").getAttribute("maxlength"));
  t.ok(maxLen === "200", "090: the name field stops at 200 characters", maxLen);
  // A patch on a classification is refused; copy without a source version refused.
  const badPatch = await qa.call(f.libed, "POST", `/orgs/${f.org.id}/presets`, { kind: "classification", name: "patch cls", start: { mode: "patch", fromVersionId: am.latestPublishedVersion.id } });
  t.ok(badPatch.status === 400 || badPatch.status === 409, "090: a classification patch (or a rule-set version as its source) is refused", { status: badPatch.status, code: lib.code(badPatch) });
  const noSrc = await qa.call(f.libed, "POST", `/orgs/${f.org.id}/presets`, { kind: "rule_set", name: "copy without source", start: { mode: "copy" } });
  t.ok(noSrc.status === 400, "090: a copy without fromVersionId is refused (400)", { status: noSrc.status, code: lib.code(noSrc) });
  // Same slug twice (same name) gets a distinct slug, not a 500.
  const dup = await qa.call(f.libed, "POST", `/orgs/${f.org.id}/presets`, { kind: "dictionary", name: "QA 090 empty dictionary", start: { mode: "empty" } });
  t.ok(dup.status === 201 || dup.status === 409, "090: the same name twice is handled (201 with another slug, or 409)", { status: dup.status, slug: dup.body?.slug });
  // Double submit of the create form makes one preset.
  await page.getByTestId("preset-name-input").fill("QA 090 double submit");
  await Promise.all([page.getByTestId("create-preset-submit").click(), page.getByTestId("create-preset-submit").click({ force: true }).catch(() => {})]);
  await page.waitForTimeout(3000);
  const dbl = (await qa.must(f.libed, "GET", `/orgs/${f.org.id}/presets?kind=dictionary`)).filter((p) => p.name === "QA 090 double submit");
  t.ok(dbl.length === 1, "090: a double click on Create makes one preset", dbl.length);
  t.ok(ctx.qa.problems().length === 0, "089/090: library editor screens without console errors or 5xx", ctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-090-created", created.map((p) => p && { kind: p.kind, name: p.name, slug: p.slug, basedOn: p.basedOn, draft: !!p.draft }));
  await ctx.close();
}

await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
