// QA-S-172: /admin/users: search the owner, end their session (T SE5); the owner's next request is 401 and the
// app asks to sign in; audited. Two browser contexts: the admin's and the owner's.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { dropAdmin, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-172");
const since = new Date(Date.now() - 2000).toISOString();
const admin = await ownAdmin("172");
try {
  const owner = await qa.person("adm-owner", "QA ADM owner 172 Đorđe");
  const org = await qa.createOrg(owner, "QA ADM 172", "qa-adm-172");
  await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  const project = await qa.createProject(owner, org.id, "ADM-SECRET-172");

  // API: search
  const list = await qa.call(admin, "GET", `/admin/users?q=${encodeURIComponent(owner.email)}`);
  const row = list.body?.items?.[0];
  t.ok(list.status === 200 && list.body.items.length === 1 && row.id === owner.id, "search by email finds exactly the owner", list.body?.items?.length);
  t.ok(row?.activeSession?.id && row?.orgs?.[0]?.orgId === org.id && row.orgs[0].role === "owner", "the row shows the active session and the org with its role", { session: row?.activeSession?.deviceLabel, orgs: row?.orgs });
  const byName = await qa.call(admin, "GET", `/admin/users?q=${encodeURIComponent("Đorđe")}`);
  t.ok((byName.body?.items ?? []).some((u) => u.id === owner.id), "search by a non-ASCII name finds the owner", byName.body?.items?.length);
  t.ok(!JSON.stringify(list.body).includes("ADM-SECRET"), "the users list names no project");

  const browser = await chromium.launch();
  try {
    const oc = await qa.signedInContext(browser, owner);
    const op = await oc.newPage();
    await open(op, `/${org.slug}/projects/${project.id}`);
    t.ok(!/sign in/i.test(op.url()), "the owner works in the project", op.url());

    const ac = await qa.signedInContext(browser, admin);
    const ap = await ac.newPage();
    await open(ap, "/admin/users");
    await ap.getByTestId("users-search").fill(owner.email);
    await ap.getByTestId(`users-row-${owner.email}`).waitFor({ timeout: 15_000 });
    const rowText = await ap.getByTestId(`users-row-${owner.email}`).innerText();
    t.ok(rowText.includes("QA ADM 172") && /owner/i.test(rowText), "the UI row shows the org and role", rowText.replace(/\s+/g, " ").slice(0, 200));
    await qa.shot(ap, "QA-S-172-users");
    await ap.getByTestId(`users-end-${owner.email}`).click();
    await ap.getByTestId("users-end-confirm").click();
    await ap.getByTestId(`users-end-${owner.email}`).waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    t.ok((await ap.getByTestId(`users-end-${owner.email}`).count()) === 0, "after ending, the row offers no End session (no active session)");
    t.ok(qa.sql(`SELECT status FROM sessions WHERE id = ${qa.quote(owner.sessionId)}`) === "ended", "the session row is ended", qa.sql(`SELECT status FROM sessions WHERE id = ${qa.quote(owner.sessionId)}`));
    const me = await qa.call(owner, "GET", "/me");
    t.ok(me.status === 401, "the owner's next request → 401", `${me.status} ${me.body?.code}`);
    // the owner clicks something
    await op.getByRole("link").filter({ hasText: /Models|BoQs|Activity/i }).first().click().catch(() => {});
    await op.waitForURL(/sign-in/, { timeout: 20_000 }).catch(() => {});
    const text = await op.locator("body").innerText();
    t.ok(/\/sign-in/.test(op.url()), "the app sends the owner to sign in", op.url());
    t.ok(!text.includes("ADM-SECRET-172"), "no project data stays on screen");
    await qa.shot(op, "QA-S-172-owner-signed-out");
    t.ok(realProblems(ac).length === 0, "no console errors in the admin's console", realProblems(ac).slice(0, 2));
    await oc.close(); await ac.close();
  } finally {
    await browser.close();
  }
  // twice, and unknown users
  const again = await qa.call(admin, "DELETE", `/admin/users/${owner.id}/session`);
  t.ok(again.status === 404, "ending it again (no active session) → 404", again.status);
  const unknown = await qa.call(admin, "DELETE", `/admin/users/01a00000-0000-7000-8000-000000000000/session`);
  t.ok(unknown.status === 404, "an unknown user → 404", unknown.status);
  const audited = qa.rows(`SELECT action, actor_kind, coalesce(org_id::text,'') FROM audit_events WHERE created_at >= ${qa.quote(since)} AND action = 'admin.session_ended' AND actor_id = ${qa.quote(admin.id)}`);
  t.ok(audited.length === 1 && audited[0][1] === "platform_admin", "admin.session_ended audited as platform_admin", audited);
  const orgLog = await qa.call(await qa.signIn(owner.email), "GET", `/orgs/${org.id}/audit`);
  const inOrg = (orgLog.body?.items ?? orgLog.body ?? []).filter((e) => /session/.test(e.action)).map((e) => e.action);
  await qa.evidence("QA-S-172-audit", { admin: audited, orgLogSessionRows: inOrg });
  t.ok(inOrg.includes("admin.session_ended") || inOrg.includes("session.ended"), "the ended session shows in the org's audit log (plan)", inOrg);
} finally {
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
