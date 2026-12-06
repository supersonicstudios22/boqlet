// QA-S-019: platform admin boundaries (BR-57, X02): a platform admin without memberships gets 404 on org content;
// an org owner gets 404 on /admin/*; no session gets 401.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-019");
const { org, owner } = await teamOrg("a19");
const project = await qa.createProject(owner, org.id, "P-auth-19");
const boq = await qa.createBoq(owner, project.id, "B-auth-19");
const model = await qa.createModel(owner, project.id, "M-19");
const admin = await personOf("platform-admin");
qa.sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${qa.quote(admin.id)}`);
t.ok(qa.sql(`SELECT count(*) FROM memberships WHERE user_id = ${qa.quote(admin.id)}`) === "0", "the platform admin is in no org");

// 1. as the platform admin: org content is 404, as for an unknown id
const unknown = await qa.call(admin, "GET", `/projects/01a00000-0000-7000-8000-000000000000`);
const reads = [
  ["GET", `/projects/${project.id}`], ["GET", `/boqs/${boq.id}`], ["GET", `/orgs/${org.id}/members`], ["GET", `/orgs/${org.id}`],
  ["GET", `/orgs/${org.id}/projects`], ["GET", `/models/${model.id}`], ["GET", `/orgs/${org.id}/audit`], ["GET", `/projects/${project.id}/boqs`],
  ["PATCH", `/projects/${project.id}`, { name: "admin rename" }], ["POST", `/orgs/${org.id}/invitations`, { email: qa.email("auth-x"), role: "member" }],
  ["DELETE", `/orgs/${org.id}/members/${owner.id}`],
];
for (const [m, p, b] of reads) {
  const r = await qa.call(admin, m, p, b);
  t.ok(r.status === 404 && r.body?.code === "not_found" && r.body?.message === unknown.body?.message, `platform admin ${m} ${p.replace(/[0-9a-f-]{36}/g, "{id}")} → 404 like an unknown id`, `${r.status} ${r.body?.code}`);
}
t.ok(qa.sql(`SELECT name FROM projects WHERE id = ${qa.quote(project.id)}`) === "P-auth-19", "the project is unchanged");
const console_ = await qa.call(admin, "GET", `/admin/orgs/${org.id}`);
t.ok(console_.status === 200, "the console's org view answers the admin (metadata)", console_.status);
const leaked = JSON.stringify(console_.body ?? {});
t.ok(!leaked.includes("B-auth-19") && !leaked.includes("M-19"), "the console's org view names no BoQ or model", leaked.length);

// 2. as the org owner: /admin/* is 404 and the console page is not-found
for (const p of ["/admin/overview", "/admin/orgs", `/admin/orgs/${org.id}`, "/admin/settings", "/admin/users"]) {
  const r = await qa.call(owner, "GET", p);
  t.ok(r.status === 404 && r.body?.code === "not_found", `org owner GET ${p.replace(/[0-9a-f-]{36}/, "{id}")} → 404`, `${r.status} ${r.body?.code}`);
}
const put = await qa.call(owner, "PUT", `/admin/orgs/${org.id}/subscription`, { planId: "enterprise", reason: "self-upgrade" });
t.ok(put.status === 404, "org owner PUT /admin/orgs/{id}/subscription → 404 (no self-upgrade)", put.status);
t.ok(qa.sql(`SELECT plan_id FROM subscriptions WHERE org_id = ${qa.quote(org.id)} ORDER BY created_at DESC LIMIT 1`) !== "enterprise", "the org's plan is unchanged");
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, owner);
  const page = await ctx.newPage();
  const resp = await page.goto(`${qa.APP}/admin`);
  await page.waitForLoadState("networkidle").catch(() => {});
  const text = await page.locator("body").innerText();
  t.ok(/not found|doesn't exist|does not exist|404/i.test(text) && !/Overview|Organisations|Plans/.test(text.slice(0, 400)), "the owner sees the not-found page at /admin", `${resp?.status()} ${text.slice(0, 120).replace(/\s+/g, " ")}`);
  await qa.shot(page, "QA-S-019-owner-admin");
  const adminCtx = await qa.signedInContext(browser, admin);
  const ap = await adminCtx.newPage();
  await ap.goto(`${qa.APP}/${org.slug}/projects/${project.id}`);
  await ap.waitForLoadState("networkidle").catch(() => {});
  const at = await ap.locator("body").innerText();
  t.ok(!at.includes("P-auth-19"), "the platform admin opening the project URL sees no project data", at.slice(0, 120).replace(/\s+/g, " "));
  await qa.shot(ap, "QA-S-019-admin-project");
} finally {
  await browser.close();
}
// 3. no session
const none = await qa.call(null, "GET", "/admin/orgs");
t.ok(none.status === 401 && none.body?.code === "unauthenticated", "no session GET /admin/orgs → 401", `${none.status} ${none.body?.code}`);
qa.sql(`UPDATE users SET platform_role = NULL WHERE id = ${qa.quote(admin.id)}`);
process.exit(t.done() === "pass" ? 0 : 1);
