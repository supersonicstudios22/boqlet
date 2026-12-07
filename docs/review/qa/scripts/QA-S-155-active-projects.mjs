// QA-S-155 · Active projects limit and the limit dialog (Free: 1 active project; the sample doesn't count).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-155");
const owner = await qa.person("qa-plan-ap-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Free AP ${qa.RUN}`, "qa-plan-free");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
const sample = qa.sql(`SELECT count(*) FROM projects WHERE org_id = ${qa.quote(org.id)} AND sample AND status = 'active'`);
t.ok(sample === "1", "the org has its sample project (active)", sample);

// Exactly at the limit: the first own project is allowed (the sample doesn't count).
const p1 = await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "First project" });
t.ok(p1.status === 201, "at the limit: the first own project is created (the sample doesn't count)", p1.status);
const ent = await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`);
t.ok(ent.usage.activeProjects === 1, "usage counts 1 active project", ent.usage);
// One above: refused.
const p2 = await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "Second project" });
t.ok(p2.status === 402 && p2.body?.code === "limit_reached" && p2.body?.details?.limit === "activeProjects" && p2.body?.details?.current === 1 && p2.body?.details?.max === 1,
  "one above: 402 limit_reached {activeProjects, current 1, max 1}", p2.body);
t.ok(qa.sql(`SELECT count(*) FROM projects WHERE org_id = ${qa.quote(org.id)} AND name = 'Second project'`) === "0", "nothing was created");

// UI: the quota before the wall, the dialog, Archive a project.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await open(ctx, `/${org.slug}/projects/new`);
const quota = page.getByTestId("project-quota");
await quota.waitFor({ timeout: 15_000 });
const qtext = await quota.innerText();
t.ok((await quota.getAttribute("data-full")) === "true" && /active projects? .*in use/.test(qtext), "the quota shows on New project before the form is sent", qtext);
await page.locator("#project-name").fill("Second project (UI)").catch(async () => page.locator("input").first().fill("Second project (UI)"));
const createBtn = page.getByTestId("create-project");
t.ok(await createBtn.isDisabled(), "Create is disabled while the plan is full (refused before the request)");
t.ok(!/All 1 active projects/.test(qtext), "the full-quota sentence reads naturally for a one-project plan (not \"All 1 active projects\")", qtext);
await qa.shot(page, "QA-S-155-quota-full");
await quota.getByRole("link").click();
await page.waitForURL(new RegExp(`/${org.slug}/projects$`), { timeout: 15_000 }).catch(() => {});
t.ok(new URL(page.url()).pathname === `/${org.slug}/projects`, "the quota's link opens the projects list", page.url());

// Archive the first through its settings.
const settings = await open(ctx, `/${org.slug}/projects/${p1.body.id}/settings`);
const toggle = settings.getByTestId("archive-toggle");
await toggle.waitFor({ timeout: 15_000 });
await toggle.click();
await settings.waitForTimeout(2000);
const st1 = qa.sql(`SELECT status FROM projects WHERE id = ${qa.quote(p1.body.id)}`);
t.ok(st1 === "archived", "the owner archives the first project in Settings", st1);

// Create again: allowed now.
const p3 = await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "Second project" });
t.ok(p3.status === 201, "after archiving, the create works", p3.status);
// Double submit at the limit: a second identical create right after is refused.
const [d1, d2] = await Promise.all([
  qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "Race A" }),
  qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "Race B" }),
]);
t.ok(d1.status === 402 && d2.status === 402, "full again: two parallel creates are both refused", [d1.status, d2.status]);

// Unarchive needs room: API 402, and the UI's Restore shows the dialog.
const un = await qa.call(owner, "POST", `/projects/${p1.body.id}/unarchive`);
t.ok(un.status === 402 && un.body?.details?.limit === "activeProjects", "unarchive needs room: 402 activeProjects", { status: un.status, body: un.body });
await settings.reload({ waitUntil: "load" });
await settings.getByTestId("archive-toggle").waitFor({ timeout: 15_000 });
const restoreLabel = await settings.getByTestId("archive-toggle").innerText();
await settings.getByTestId("archive-toggle").click();
const d3 = settings.getByTestId("limit-dialog");
const shown = await d3.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
const dtext = shown ? (await d3.innerText()).replace(/\s+/g, " ") : "";
t.ok(/Restore/i.test(restoreLabel) && shown, "Restore project in Settings shows the limit dialog", { restoreLabel, dtext });
t.ok(/Your plan's limit is reached/.test(dtext) && /Active projects: 1 of 1 in use/.test(dtext), "the limit dialog names the limit, 1 of 1", dtext);
t.ok(await d3.getByTestId("limit-archive").count() === 1 && await d3.getByTestId("limit-upgrade").count() === 1, "it offers Archive a project and Compare plans (owner)");
await qa.shot(settings, "QA-S-155-limit-dialog");
if (shown) {
  await d3.getByTestId("limit-archive").click();
  await settings.waitForURL(new RegExp(`/${org.slug}/projects$`), { timeout: 15_000 }).catch(() => {});
  t.ok(new URL(settings.url()).pathname === `/${org.slug}/projects`, "Archive a project opens the projects list", settings.url());
}
t.ok(qa.sql(`SELECT status FROM projects WHERE id = ${qa.quote(p1.body.id)}`) === "archived", "the first stays archived");

// Unarchive concurrency race: archive the second, then two parallel unarchives of two archived projects.
await qa.must(owner, "POST", `/projects/${p3.body.id}/archive`);
const [u1, u2] = await Promise.all([qa.call(owner, "POST", `/projects/${p1.body.id}/unarchive`), qa.call(owner, "POST", `/projects/${p3.body.id}/unarchive`)]);
const active = qa.sql(`SELECT count(*) FROM projects WHERE org_id = ${qa.quote(org.id)} AND NOT sample AND status = 'active'`);
t.ok(active === "1" && [u1.status, u2.status].sort().join() === "200,402", "two parallel unarchives with room for one: one succeeds, one 402; 1 active", { statuses: [u1.status, u2.status], active });

const audit = qa.rows(`SELECT action FROM audit_events WHERE org_id = ${qa.quote(org.id)} AND action LIKE 'project.%' ORDER BY created_at`).map((r) => r[0]);
t.ok(audit.includes("project.archived") && audit.includes("project.restored"), "archive and unarchive are audited", audit);

const probs = problems(ctx).filter((p) => !/402/.test(p));
t.ok(probs.length === 0, "no console errors other than the deliberate 402s", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
