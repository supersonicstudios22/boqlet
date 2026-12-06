// QA-S-017: removed from the org mid-session: the admin removes the viewer in Settings › Members while the viewer
// is on the org dashboard; every org call of the viewer answers 404, /app goes to onboarding, project roles go.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, join, personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-017");
const { org, owner } = await teamOrg("a17");
const project = await qa.createProject(owner, org.id, "P-auth-17");
const admin = await personOf("admin");
await join(owner, org.id, admin, "admin");
const viewer = await personOf("viewer");
await join(owner, org.id, viewer, "member", [{ projectId: project.id, role: "viewer" }]);
t.ok(qa.sql(`SELECT count(*) FROM project_members WHERE user_id = ${qa.quote(viewer.id)}`) === "1", "the viewer has a project role before");
const since = new Date(Date.now() - 2000).toISOString();
const browser = await chromium.launch();
try {
  const vctx = await qa.signedInContext(browser, viewer);
  const vp = await vctx.newPage();
  await vp.goto(`${qa.APP}/${org.slug}`);
  await vp.waitForLoadState("networkidle").catch(() => {});
  t.ok(new URL(vp.url()).pathname.startsWith(`/${org.slug}`), "the viewer is on the org dashboard", vp.url());

  const actx = await qa.signedInContext(browser, admin);
  const ap = await actx.newPage();
  await ap.goto(`${qa.APP}/${org.slug}/settings/members`);
  const row = ap.getByTestId(`member-${viewer.email}`);
  await row.waitFor({ timeout: 20000 });
  const confirmAsked = { value: false };
  ap.on("dialog", (d) => { confirmAsked.value = true; void d.accept(); });
  await row.getByRole("button", { name: /remove/i }).click();
  await qa.sleep(1500);
  const dialog = await ap.getByRole("alertdialog").count() + await ap.getByRole("dialog").count();
  if (dialog) { await ap.getByRole("alertdialog").or(ap.getByRole("dialog")).getByRole("button", { name: /remove/i }).last().click(); confirmAsked.value = true; }
  await row.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  t.ok(await ap.getByTestId(`member-${viewer.email}`).count() === 0, "the admin removes the viewer in Settings › Members");
  t.ok(confirmAsked.value, "removing a member asks for confirmation first", confirmAsked.value);
  await qa.shot(ap, "QA-S-017-members-after");

  // the viewer's org calls
  for (const p of [`/orgs/${org.id}`, `/orgs/${org.id}/projects`, `/projects/${project.id}`, `/orgs/${org.id}/members`, `/orgs/${org.id}/presets`]) {
    const r = await qa.call(viewer, "GET", p);
    t.ok(r.status === 404, `viewer GET ${p.replace(/[0-9a-f-]{36}/g, "{id}")} → 404`, `${r.status} ${r.body?.code}`);
  }
  const me = await qa.must(viewer, "GET", "/me");
  t.ok(me.memberships.length === 0, "GET /me lists no memberships", me.memberships.length);
  t.ok(qa.sql(`SELECT count(*) FROM project_members WHERE user_id = ${qa.quote(viewer.id)}`) === "0", "the viewer's project roles in the org are gone");
  // the viewer navigates
  await vp.getByRole("link").filter({ hasText: /projects/i }).first().click().catch(() => {});
  await vp.waitForLoadState("networkidle").catch(() => {});
  await qa.sleep(1500);
  const after = await vp.locator("body").innerText();
  t.ok(!after.includes("P-auth-17"), "the viewer's next navigation shows no org data", vp.url());
  await qa.shot(vp, "QA-S-017-viewer-after");
  await vp.goto(`${qa.APP}/app`);
  await vp.waitForURL((u) => u.pathname.startsWith("/onboarding"), { timeout: 20000 }).catch(() => {});
  t.ok(vp.url().includes("/onboarding"), "/app sends the viewer to onboarding (no org left)", vp.url());
  const acts = audit(`org_id = ${qa.quote(org.id)} AND action LIKE 'member.%'`, since);
  t.ok(acts.some((a) => a.action === "member.removed" && a.actor === admin.id), "audited member.removed by the admin", acts.map((a) => a.action));
  const problems = vctx.qa.problems().filter((p) => !/status of 40[134]|ApiError: The resource was not found/.test(p.text));
  t.ok(problems.length === 0, "no console errors beyond 4xx / AUTH-4", problems.map((p) => p.text).slice(0, 4));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
