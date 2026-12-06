// QA-S-184 · Double-clicked (and triple-clicked) submit buttons (UI + DB): Create project, Add model, New BoQ,
// Generate, Save version, Submit for review, Confirm, Invite, Create share link, Export, Add manual line, Request
// this plan. Exactly one row per action in the database, no 5xx. Each action runs twice: a double click, then a
// triple click (on fresh data). "New BoQ" is the known RUN-3: checked, reported there.
import * as qa from "./lib/qa.mjs";
import { robFixture, boqWithRun, boqUrl, until, finish } from "./QA-S-ROB-lib.mjs";
import { pw } from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-184");
const f = await robFixture({ reuse: true });
const { chromium } = pw();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.lead);
const page = await ctx.newPage();
const n = (q) => Number(qa.sql(q));
// wait for the page to settle (hydration) before typing: a field filled earlier loses its value
const go = async (url) => { await page.goto(url); await page.waitForLoadState("networkidle").catch(() => {}); };
const org = qa.quote(f.org.id), project = qa.quote(f.project.id);
const ev = {};
const writes = [];
page.on("response", (r) => { const m = r.request().method(); if (m !== "GET" && r.url().includes("/api/v1/")) writes.push({ m, url: r.url().replace(/^.*\/api\/v1/, ""), status: r.status(), key: r.request().headers()["idempotency-key"] ?? null }); });

/** Clicks `locator` `clicks` times in one gesture and records what the database gained. */
async function multi(name, clicks, locator, countSql, settle = 2500) {
  const before = n(countSql);
  writes.length = 0;
  await locator.waitFor({ timeout: 30_000 });
  await locator.click({ clickCount: clicks, delay: 30 }).catch(async (e) => { ev[`${name} x${clicks} click`] = e.message.split("\n")[0]; });
  await qa.sleep(settle);
  const made = n(countSql) - before;
  const sent = writes.filter((w) => w.m === "POST" || w.m === "PUT");
  const row = { made, requests: sent.map((w) => `${w.m} ${w.url.replace(/[0-9a-f-]{36}/g, "{id}")} ${w.status}${w.key ? " (key)" : ""}`) };
  ev[`${name} x${clicks}`] = row;
  t.ok(made === 1, `${name}, ${clicks} clicks: exactly one row is made`, row);
  t.ok(!sent.some((w) => w.status >= 500), `${name}, ${clicks} clicks: no 5xx`);
  return row;
}

for (const clicks of [2, 3]) {
  const tag = `${clicks}c ${qa.RUN}`;
  // ---- Create project
  await go(`${qa.APP}/${f.org.slug}/projects/new`);
  await page.getByTestId("project-name").fill(`Dbl project ${tag}`);
  await multi("Create project", clicks, page.getByTestId("create-project"), `SELECT count(*) FROM projects WHERE org_id = ${org} AND name = ${qa.quote(`Dbl project ${tag}`)}`);

  // ---- Add model (the empty model form on the models page)
  await go(`${qa.APP}/${f.org.slug}/projects/${f.project.id}/models`);
  await page.getByTestId("add-empty-model").click();
  await page.locator("#model-name").fill(`Dbl model ${tag}`);
  await multi("Add model", clicks, page.getByTestId("add-model-submit"), `SELECT count(*) FROM models WHERE project_id = ${project} AND name = ${qa.quote(`Dbl model ${tag}`)}`);

  // ---- New BoQ (RUN-3)
  await go(`${qa.APP}/${f.org.slug}/projects/${f.project.id}/boqs`);
  await page.getByTestId("new-boq").click();
  await page.getByTestId("boq-name").fill(`Dbl boq ${tag}`);
  const boqRow = await multi("New BoQ (known: RUN-3)", clicks, page.getByTestId("create-boq-submit"), `SELECT count(*) FROM boqs WHERE project_id = ${project} AND name = ${qa.quote(`Dbl boq ${tag}`)}`);
  void boqRow;

  // ---- Generate
  const g = await boqWithRun(f, f, `Dbl generate ${tag}`, f.lead, false);
  await go(boqUrl(f, g.boq));
  await multi("Generate", clicks, page.getByTestId("generate"), `SELECT count(*) FROM runs WHERE revision_id = ${qa.quote(g.revision.id)}`, 4000);
  await until(() => n(`SELECT count(*) FROM runs WHERE revision_id = ${qa.quote(g.revision.id)} AND status IN ('queued','running')`) === 0, "the run finishes", 300_000);

  // ---- Add manual line
  const b = await boqWithRun(f, f, `Dbl sheet ${tag}`);
  await go(boqUrl(f, b.boq));
  await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
  await page.getByTestId("add-line").click();
  await page.getByTestId("manual-line-dialog").waitFor();
  await page.getByTestId("manual-description").fill(`Dbl manual ${tag}`);
  await page.getByTestId("manual-quantity").fill("3");
  await multi("Add manual line", clicks, page.getByTestId("manual-save"), `SELECT count(*) FROM manual_items WHERE boq_id = ${qa.quote(b.boq.id)}`);
  await page.keyboard.press("Escape").catch(() => {});

  // ---- Export (the sheet's Excel button; a stale run asks first)
  await go(boqUrl(f, b.boq, "?tab=exports"));
  await page.getByTestId("exports-tab").waitFor({ timeout: 60_000 });
  await page.getByTestId("exports-format").selectOption("xlsx");
  const exportsSqlSafe = `SELECT count(*) FROM jobs WHERE org_id = ${org} AND type = 'export_xlsx'`;
  const stale = page.getByTestId("export-stale");
  const before = n(exportsSqlSafe);
  writes.length = 0;
  await page.getByTestId("exports-new").click({ clickCount: clicks, delay: 30 }).catch(() => {});
  if (await stale.waitFor({ timeout: 3000 }).then(() => true, () => false)) await page.getByTestId("export-last-run").click({ clickCount: clicks, delay: 30 }).catch(() => {});
  await qa.sleep(4000);
  const exRow = { made: n(exportsSqlSafe) - before, requests: writes.filter((w) => w.m === "POST").map((w) => `${w.url.replace(/[0-9a-f-]{36}/g, "{id}")} ${w.status}${w.key ? " (key)" : ""}`) };
  ev[`Export x${clicks}`] = exRow;
  t.ok(exRow.made === 1, `Export, ${clicks} clicks: exactly one export is made`, exRow);

  // ---- Create share link
  await go(boqUrl(f, b.boq));
  await page.getByTestId("share-boq").click();
  await page.getByTestId("share-dialog").waitFor();
  await page.getByTestId("share-label").fill(`Dbl share ${tag}`);
  await multi("Create share link", clicks, page.getByTestId("share-create"), `SELECT count(*) FROM share_links WHERE boq_id = ${qa.quote(b.boq.id)}`);
  await page.keyboard.press("Escape").catch(() => {});

  // ---- Save version (a BoQ of its own: the manual line above makes Save wait for a Generate)
  const sv = await boqWithRun(f, f, `Dbl save ${tag}`);
  await go(boqUrl(f, sv.boq));
  await page.getByTestId("save-version").click();
  let dlg = page.getByTestId("save-version-dialog");
  await dlg.waitFor();
  if (await dlg.getByTestId("save-not-modelled-tick").count()) await dlg.getByTestId("save-not-modelled-tick").check();
  await multi("Save version", clicks, dlg.getByTestId("save-version-submit"), `SELECT count(*) FROM boq_revisions WHERE boq_id = ${qa.quote(sv.boq.id)} AND status = 'issued'`, 4000);
  const drafts = n(`SELECT count(*) FROM boq_revisions WHERE boq_id = ${qa.quote(sv.boq.id)} AND status = 'draft'`);
  t.ok(drafts === 1, `Save version, ${clicks} clicks: one working draft follows`, drafts);

  // ---- Confirm (on a further BoQ)
  const c = await boqWithRun(f, f, `Dbl confirm ${tag}`);
  await go(boqUrl(f, c.boq));
  await page.getByTestId("boq-header").waitFor();
  if (!(await page.getByTestId("confirm-boq").first().isVisible().catch(() => false))) await page.getByTestId("boq-menu").click();
  await page.getByTestId("confirm-boq").first().click();
  dlg = page.getByTestId("save-version-dialog");
  await dlg.waitFor();
  if (await dlg.getByTestId("save-not-modelled-tick").count()) await dlg.getByTestId("save-not-modelled-tick").check();
  await multi("Confirm", clicks, dlg.getByTestId("save-version-submit"), `SELECT count(*) FROM boq_revisions WHERE boq_id = ${qa.quote(c.boq.id)} AND status = 'issued'`, 4000);
  t.ok(qa.sql(`SELECT status FROM boqs WHERE id = ${qa.quote(c.boq.id)}`) === "confirmed", `Confirm, ${clicks} clicks: the BoQ is confirmed`);
  t.ok(n(`SELECT count(*) FROM audit_events WHERE entity_id = ${qa.quote(c.boq.id)} AND action = 'boq.confirmed'`) <= 1, `Confirm, ${clicks} clicks: audited once`, n(`SELECT count(*) FROM audit_events WHERE entity_id = ${qa.quote(c.boq.id)} AND action LIKE 'boq.confirm%'`));

  // ---- Invite
  const invitee = `qa+rob-dbl-${clicks}-${qa.RUN}@example.test`;
  await go(`${qa.APP}/${f.org.slug}/settings/members`);
  await page.getByTestId("invite-email").fill(invitee);
  await multi("Invite", clicks, page.getByTestId("invite-submit"), `SELECT count(*) FROM org_invitations WHERE org_id = ${org} AND lower(email) = ${qa.quote(invitee)}`);
  await qa.sleep(6000);
  const mails = (await qa.mailsTo(invitee)).length;
  t.ok(mails === 1, `Invite, ${clicks} clicks: one invitation email`, mails);
}

// ---- Submit for review and Request this plan: on an org of their own (approval on, plan Free → Team)
{
  const owner = await qa.person("qa-rob-dbl-owner", "Rob Dbl Owner");
  const o = await qa.createOrg(owner, "QA Rob Dbl Firm", "qa-rob-dbl");
  await qa.cancelSampleParse(owner, o.id);
  await qa.finishSetup(owner, o.id);
  const octx = await qa.signedInContext(browser, owner);
  const p = await octx.newPage();
  const w = [];
  p.on("response", (r) => { if (r.request().method() === "POST" && r.url().includes("/api/v1/")) w.push({ url: r.url().replace(/^.*\/api\/v1/, ""), status: r.status() }); });
  // Request this plan
  for (const [clicks, plan] of [[2, "professional"], [3, "team"]]) {
    await p.goto(`${qa.APP}/${o.slug}/settings/billing`);
    const card = p.locator(`[data-testid=plan-card][data-plan=${plan}]`);
    await card.getByTestId("choose-plan").click();
    const dialog = p.getByTestId("request-plan-dialog");
    await dialog.waitFor();
    const sql = `SELECT count(*) FROM plan_requests WHERE org_id = ${qa.quote(o.id)}`;
    const before = n(sql);
    w.length = 0;
    await dialog.getByTestId("request-plan-submit").click({ clickCount: clicks, delay: 30 }).catch(() => {});
    await qa.sleep(3000);
    const row = { made: n(sql) - before, requests: w.map((x) => `${x.url.replace(/[0-9a-f-]{36}/g, "{id}")} ${x.status}`) };
    ev[`Request this plan x${clicks}`] = row;
    t.ok(row.made === 1, `Request this plan, ${clicks} clicks: exactly one request`, row);
    t.ok(!w.some((x) => x.status >= 500), `Request this plan, ${clicks} clicks: no 5xx`);
    if (clicks === 2) { // close it as the admin so the next plan can be asked for
      const open = qa.sql(`SELECT id FROM plan_requests WHERE org_id = ${qa.quote(o.id)} ORDER BY created_at DESC LIMIT 1`);
      await qa.adminCall("POST", `/admin/plan-requests/${open}/close`, { reason: "QA-S-184" });
    }
  }
  // Submit for review (approval on needs Team)
  await qa.setPlan(o.id, "team");
  const s = await qa.call(owner, "PATCH", `/orgs/${o.id}`, { settings: { approvalRequired: true } });
  const proj = await qa.createProject(owner, o.id, `Dbl approval ${qa.RUN}`);
  const { model, version } = await qa.modelWith(owner, proj.id, "S05", "Duplex");
  for (const clicks of [2, 3]) {
    const boq = await qa.createBoq(owner, proj.id, `Dbl submit ${clicks} ${qa.RUN}`, { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
    await qa.waitRun(owner, (await qa.generateRun(owner, boq.currentRevision.id)).run.id);
    await p.goto(`${qa.APP}/${o.slug}/projects/${proj.id}/boqs/${boq.id}`);
    const btn = p.getByTestId("submit-for-review");
    if (!(await btn.waitFor({ timeout: 30_000 }).then(() => true, () => false))) { t.ok(false, `Submit for review, ${clicks} clicks: the button is offered`, { settings: s.status }); continue; }
    await btn.click();
    const dlg = p.getByTestId("submit-dialog");
    await dlg.getByTestId("reviewer").first().waitFor();
    await dlg.getByTestId("reviewer").first().click().catch(() => {});
    await dlg.getByTestId("save-not-modelled-tick").check();
    const audit = `SELECT count(*) FROM audit_events WHERE org_id = ${qa.quote(o.id)} AND action = 'revision.submitted' AND entity_id = ${qa.quote(boq.currentRevision.id)}`;
    const notes = `SELECT count(*) FROM notifications WHERE org_id = ${qa.quote(o.id)} AND kind = 'revision.review_requested' AND entity_id IN (${qa.quote(boq.currentRevision.id)}, ${qa.quote(boq.id)})`;
    const b0 = [n(audit), n(notes)];
    w.length = 0;
    const enabled = await dlg.getByTestId("submit-review").isEnabled();
    await dlg.getByTestId("submit-review").click({ clickCount: clicks, delay: 30 }).catch(() => {});
    await qa.sleep(3000);
    const row = { enabled, status: qa.sql(`SELECT status FROM boq_revisions WHERE id = ${qa.quote(boq.currentRevision.id)}`), audits: n(audit) - b0[0], notifications: n(notes) - b0[1], requests: w.map((x) => `${x.url.replace(/[0-9a-f-]{36}/g, "{id}")} ${x.status}`) };
    ev[`Submit for review x${clicks}`] = row;
    t.ok(row.status === "in_review" && row.audits <= 1 && row.notifications <= 1 && row.requests.filter((r) => /submit/.test(r)).length <= 1, `Submit for review, ${clicks} clicks: submitted once (one request, one audit entry, one notification)`, row);
    t.ok(!w.some((x) => x.status >= 500), `Submit for review, ${clicks} clicks: no 5xx`);
  }
  const op = octx.qa.problems();
  ev.problemsOwnOrg = op.slice(0, 10);
  await octx.close();
}

const problems = ctx.qa.problems();
ev.problems = problems.slice(0, 15);
t.ok(problems.filter((p) => p.kind !== "console").length === 0, "no page error, failed request or 5xx", problems.slice(0, 4));
await qa.evidence("QA-S-184-double-click", ev);
await browser.close();
finish(t);
