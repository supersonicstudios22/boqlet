// QA-S-069 · Create a BoQ; list, rename, archive and restore (estimator, lead; UI Playwright + API).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-069");
const { owner, org, project, people } = await run.runOrg("s069", ["lead", "est", "viewer"]);
const { est, lead, viewer } = people;
const { model, version } = await run.modelWith(est, project.id, "S05", "Duplex");
const proj = await qa.must(est, "GET", `/projects/${project.id}`);

const browser = await chromium.launch();
const problems = [];
try {
  // 1. Estimator: BoQs → New BoQ "Tender A" with S05 and the defaults.
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs`);
  await page.getByTestId("new-boq").click();
  const dialog = page.getByTestId("create-boq-dialog");
  await dialog.waitFor();
  const modelBox = dialog.getByTestId("create-model-Duplex");
  t.ok(await modelBox.isChecked().catch(() => false), "the dialog ticks the project's ready model (S05) by default");
  t.ok((await page.getByTestId("create-boq-reason").textContent())?.length > 0 && await page.getByTestId("create-boq-submit").isDisabled(), "Create is disabled with a reason while the name is empty");
  await page.getByTestId("boq-name").fill("Tender A");
  await qa.shot(page, "QA-S-069-create-dialog");
  await page.getByTestId("create-boq-submit").click();
  await page.waitForURL(/\/boqs\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const boqId = page.url().match(/boqs\/([0-9a-f-]{36})/)[1];
  await page.getByTestId("boq-title").waitFor();
  t.ok((await page.getByTestId("boq-title").textContent()).includes("Tender A"), "the workspace opens on the new BoQ");
  await qa.shot(page, "QA-S-069-workspace");

  const boq = await qa.must(est, "GET", `/boqs/${boqId}`);
  const inputs = boq.currentRevision.inputs;
  t.ok(boq.status === "working", "the BoQ is working", boq.status);
  t.ok(boq.currentRevision.status === "draft" && boq.currentRevision.label === "A", "a working version A in draft exists", `${boq.currentRevision.label} ${boq.currentRevision.status}`);
  t.ok(inputs.ruleSetVersionId === proj.defaults.ruleSetVersionId, "rule set prefilled from the project default");
  t.ok(JSON.stringify(inputs.classificationVersionIds) === JSON.stringify(proj.defaults.classificationVersionIds ?? []), "classifications prefilled from the project default");
  t.ok(JSON.stringify(inputs.dictionaryVersionIds) === JSON.stringify(proj.defaults.dictionaryVersionIds ?? []), "dictionaries prefilled from the project default");
  t.ok(inputs.models.length === 1 && inputs.models[0].modelVersionId === version.id, "the model's latest ready version is the input");
  const list = await qa.must(est, "GET", `/projects/${project.id}/boqs`);
  t.ok(list.some((b) => b.id === boqId), "listBoqs lists it");
  const revs = await qa.must(est, "GET", `/boqs/${boqId}/revisions`);
  t.ok(revs.length === 1 && revs[0].status === "draft", "listRevisions: one working version", revs.map((r) => r.status));

  // 2. Rename; set a description. The UI: is there a rename control anywhere in the workspace?
  const renameUi = await page.locator('[data-testid*="rename"], [aria-label*="Rename" i], button:has-text("Rename")').count();
  await page.getByTestId("boq-menu").click().catch(() => {});
  const menuItems = await page.getByRole("menuitem").allTextContents().catch(() => []);
  await page.keyboard.press("Escape");
  const setupDescription = await (async () => { await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}?tab=setup`); await page.getByTestId("setup-tab").waitFor(); return page.locator('[data-testid="setup-tab"] textarea, [data-testid="setup-tab"] input[id*="name" i]').count(); })();
  t.ok(renameUi + setupDescription > 0 || menuItems.some((m) => /rename|edit/i.test(m)), "the workspace offers a way to rename the BoQ or edit its description", { renameControls: renameUi, setupFields: setupDescription, menu: menuItems });
  const renamed = await qa.call(est, "PATCH", `/boqs/${boqId}`, { name: "Tender A — Ünïcode ✓", description: "Cost check, decimal 1,5 m²" });
  t.ok(renamed.status === 200 && renamed.body.name === "Tender A — Ünïcode ✓" && renamed.body.description === "Cost check, decimal 1,5 m²", "API: estimator renames and sets a description (Unicode kept)", renamed.status);
  const blank = await qa.call(est, "PATCH", `/boqs/${boqId}`, { name: "   " });
  t.ok(blank.status === 400, "a blank name is refused (400)", blank.status);
  const byViewer = await qa.call(viewer, "PATCH", `/boqs/${boqId}`, { name: "viewer" });
  t.ok(byViewer.status === 403, "a viewer can't rename (403)", byViewer.status);
  await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs`);
  await page.getByTestId("boq-row-Tender A — Ünïcode ✓").waitFor({ timeout: 15_000 }).catch(() => {});
  t.ok(await page.getByTestId("boq-row-Tender A — Ünïcode ✓").count() === 1, "the list shows the new name");

  // 3. The estimator can't archive; the lead archives, then restores (UI).
  const estArchive = await qa.call(est, "POST", `/boqs/${boqId}/archive`);
  t.ok(estArchive.status === 403, "an estimator can't archive (403)", estArchive.status);
  const lctx = await qa.signedInContext(browser, lead);
  const lpage = await lctx.newPage();
  await lpage.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}`);
  await lpage.getByTestId("boq-menu").click();
  await lpage.getByTestId("archive-boq").click();
  await lpage.getByText("This BoQ is archived").waitFor({ timeout: 15_000 });
  await qa.shot(lpage, "QA-S-069-archived");
  const archived = await qa.must(lead, "GET", `/boqs/${boqId}`);
  t.ok(archived.archived === true, "the lead archived it from the menu");
  const rev = archived.currentRevision.id;
  const writes = {
    rename: await qa.call(lead, "PATCH", `/boqs/${boqId}`, { name: "x" }),
    inputs: await qa.call(lead, "PATCH", `/revisions/${rev}`, { inputs: { classificationVersionIds: [] } }),
    generate: await qa.call(lead, "POST", `/revisions/${rev}/runs`),
  };
  for (const [k, r] of Object.entries(writes)) t.ok(r.status === 409 && r.body?.code === "boq_archived", `archived: ${k} answers 409 boq_archived`, `${r.status} ${r.body?.code}`);
  t.ok(await lpage.getByTestId("generate").count() === 0 || await lpage.getByTestId("generate").isDisabled(), "archived: the workspace offers no Generate");
  await lpage.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs`);
  await lpage.getByTestId("new-boq").waitFor({ timeout: 15_000 });
  await qa.sleep(2500);
  t.ok(await lpage.locator('[data-testid^="boq-row-"]').count() === 0, "the list hides the archived BoQ by default");
  // Corrected with the fix of BUG-007: the list leaves archived BoQs out unless asked (`includeArchived`, C112),
  // which is what the app's list does; the check used to expect them in the plain list.
  const plainList = await qa.must(lead, "GET", `/projects/${project.id}/boqs`);
  t.ok(!plainList.some((b) => b.id === boqId), "listBoqs without includeArchived leaves the archived BoQ out", plainList.map((b) => `${b.name}:${b.archived}`));
  const apiList = await qa.must(lead, "GET", `/projects/${project.id}/boqs?includeArchived=true`);
  t.ok(apiList.some((b) => b.id === boqId && b.archived), "listBoqs still returns the archived BoQ (flagged), so the list can offer it", apiList.map((b) => `${b.name}:${b.archived}`));
  const toggle = await lpage.getByTestId("show-archived").count();
  t.ok(toggle === 1, "the list offers \"Show archived\"", { toggle });
  if (toggle) {
    await lpage.getByTestId("show-archived").check();
    t.ok(await lpage.locator('[data-testid^="boq-row-"]').count() === 1, "\"Show archived\" lists it");
  }
  await qa.shot(lpage, "QA-S-069-list-after-archive");
  const estRestore = await qa.call(est, "PATCH", `/boqs/${boqId}`, { archived: false });
  t.ok(estRestore.status === 403, "an estimator can't restore (403)", estRestore.status);
  await lpage.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}`);
  await lpage.getByTestId("boq-menu").click();
  await lpage.getByTestId("restore-boq").click();
  await lpage.getByText("This BoQ is archived").waitFor({ state: "detached", timeout: 15_000 });
  const restored = await qa.must(lead, "GET", `/boqs/${boqId}`);
  t.ok(restored.archived === false, "the lead restored it");
  const afterRestore = await qa.call(est, "PATCH", `/boqs/${boqId}`, { name: "Tender A" });
  t.ok(afterRestore.status === 200, "writes work again after the restore", afterRestore.status);
  const audit = qa.sql(`SELECT string_agg(action, ',' ORDER BY created_at) FROM audit_events WHERE entity_id = ${qa.quote(boqId)}`);
  t.ok(/boq\.archived/.test(audit) && /boq\.restored/.test(audit), "archive and restore are audited", audit);

  // 4. 200 and 201 characters (UI maxLength and API).
  const n200 = "N".repeat(195) + "ĐšČć✓";
  const n201 = n200 + "x";
  const c200 = await qa.call(est, "POST", `/projects/${project.id}/boqs`, { name: n200 });
  t.ok(c200.status === 201 && c200.body.name === n200, "a 200-character name (with non-ASCII) is accepted", c200.status);
  const c201 = await qa.call(est, "POST", `/projects/${project.id}/boqs`, { name: n201 });
  t.ok(c201.status === 400, "a 201-character name is refused (400)", `${c201.status} ${c201.body?.code}`);
  const r201 = await qa.call(est, "PATCH", `/boqs/${boqId}`, { name: n201 });
  t.ok(r201.status === 400, "renaming to 201 characters is refused (400)", r201.status);
  const d4001 = await qa.call(est, "PATCH", `/boqs/${boqId}`, { description: "d".repeat(4001) });
  t.ok(d4001.status === 400, "a 4,001-character description is refused (400)", d4001.status);
  await page.getByTestId("new-boq").click().catch(async () => { await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs`); await page.getByTestId("new-boq").click(); });
  await page.getByTestId("boq-name").fill(n201);
  const typed = await page.getByTestId("boq-name").inputValue();
  t.ok(typed.length <= 200, "the dialog's name field stops at 200 characters", typed.length);
  await page.keyboard.press("Escape");

  // Double submit: two quick clicks make one BoQ.
  const before = (await qa.must(est, "GET", `/projects/${project.id}/boqs`)).length;
  await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs`);
  await page.getByTestId("new-boq").click();
  await page.getByTestId("boq-name").fill("Double");
  await page.getByTestId("create-boq-submit").dblclick();
  await page.waitForURL(/\/boqs\/[0-9a-f-]{36}/, { timeout: 30_000 });
  await qa.sleep(1500);
  const after = (await qa.must(est, "GET", `/projects/${project.id}/boqs`)).filter((b) => b.name === "Double").length;
  t.ok(after === 1, "a double click on Create makes one BoQ", { before, doubles: after });

  for (const c of [ctx, lctx]) problems.push(...c.qa.problems());
  t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
  await qa.evidence("QA-S-069", { org: org.slug, boqId, audit, writes: Object.fromEntries(Object.entries(writes).map(([k, r]) => [k, `${r.status} ${r.body?.code}`])), c201: c201.body, menuItems });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
