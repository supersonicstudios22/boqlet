// QA-S-011: an org requires two-step sign-in: the owner can't turn it on without it on their own account; once on,
// a member without it is held (only /me, /me/mfa, /auth, /sessions, /legal answer) until they enrol.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { join, personOf, teamOrg, totp } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-011");
const { org, owner } = await teamOrg("a11");
const member = await personOf("member");
await join(owner, org.id, member, "member");
const project = await qa.createProject(owner, org.id, "P-auth-11");
await qa.must(owner, "POST", `/projects/${project.id}/members`, { userId: member.id, role: "estimator" });
const browser = await chromium.launch();
try {
  // 1. the owner without MFA: in the UI and the API
  const octx = await qa.signedInContext(browser, owner);
  const op = await octx.newPage();
  await op.goto(`${qa.APP}/${org.slug}/settings/general`);
  await op.locator("#org-require-mfa").waitFor({ timeout: 20000 });
  await op.locator("#org-require-mfa").click();
  await op.getByTestId("settings-save").click();
  const err = await op.locator("main [role=alert]").first().innerText({ timeout: 10000 }).catch(() => "");
  t.ok(/two-step/i.test(err), "the settings page refuses with 'turn on two-step sign-in on your own account first'", err);
  await qa.shot(op, "QA-S-011-owner-refused");
  const refused = await qa.call(owner, "PATCH", `/orgs/${org.id}`, { settings: { requireMfa: true } });
  t.ok(refused.status === 409 && refused.body?.code === "mfa_not_enabled", "PATCH requireMfa without own MFA → 409 mfa_not_enabled", `${refused.status} ${refused.body?.code}`);
  // 2. the owner enrols and turns it on
  const setup = await qa.must(owner, "POST", "/me/mfa");
  await qa.must(owner, "POST", "/me/mfa/confirm", { code: totp(setup.secret) });
  const on = await qa.call(owner, "PATCH", `/orgs/${org.id}`, { settings: { requireMfa: true } });
  t.ok(on.status === 200 && on.body?.settings?.requireMfa === true, "with MFA on the owner turns requireMfa on", `${on.status} ${on.body?.settings?.requireMfa}`);
  // 3. the member without MFA
  const blocked = [];
  for (const [m, p, b] of [["GET", `/orgs/${org.id}`], ["GET", `/orgs/${org.id}/projects`], ["GET", `/projects/${project.id}`], ["POST", `/projects/${project.id}/boqs`, { name: "x" }], ["GET", "/orgs"], ["GET", "/notifications"]]) {
    const r = await qa.call(member, m, p, b);
    blocked.push(`${m} ${p.replace(/[0-9a-f-]{36}/g, "{id}")} → ${r.status} ${r.body?.code ?? ""}`);
    t.ok(r.status === 403 && r.body?.code === "mfa_required_by_org", `member ${m} ${p.replace(/[0-9a-f-]{36}/g, "{id}")} → 403 mfa_required_by_org`, `${r.status} ${r.body?.code}`);
  }
  for (const p of ["/me", "/me/mfa", "/sessions/current", "/legal/terms"]) {
    const r = await qa.call(member, "GET", p);
    t.ok(r.status === 200, `member GET ${p} still answers (exempt)`, r.status);
  }
  const mctx = await qa.signedInContext(browser, member);
  const mp = await mctx.newPage();
  await mp.goto(`${qa.APP}/${org.slug}`);
  await mp.waitForLoadState("networkidle").catch(() => {});
  await qa.sleep(1500);
  const where = new URL(mp.url()).pathname;
  const text = await mp.locator("body").innerText();
  const toAccount = await mp.locator("main a[href='/account'], main a[href^='/account?'], main a[href^='/account#']").count();
  const retries = await mp.getByRole("button", { name: /try again/i }).count();
  t.ok(where.startsWith("/account") || (/two-step/i.test(text) && toAccount > 0 && retries === 0), "the member opening the org is held at enrolment (the account page, or one prompt linking to it; no 'Try again')", { where, toAccount, retries, text: text.replace(/\s+/g, " ").slice(0, 200) });
  t.ok(!text.includes("P-auth-11"), "no org data shown to the member");
  await qa.shot(mp, "QA-S-011-member-held");
  await mp.goto(`${qa.APP}/${org.slug}/projects/${project.id}`);
  await mp.waitForLoadState("networkidle").catch(() => {});
  await qa.sleep(1000);
  const ptext = await mp.locator("body").innerText();
  t.ok(/two-step/i.test(ptext) && !ptext.includes("P-auth-11"), "a project URL also says two-step sign-in is required", ptext.replace(/\s+/g, " ").slice(0, 160));
  await qa.shot(mp, "QA-S-011-member-project");
  // the member enrols: access comes back
  const ms = await qa.must(member, "POST", "/me/mfa");
  await qa.must(member, "POST", "/me/mfa/confirm", { code: totp(ms.secret) });
  const after = await qa.call(member, "GET", `/projects/${project.id}`);
  t.ok(after.status === 200, "after enrolling the member reaches the project", after.status);
  // turning MFA off again while the org requires it
  await qa.sleep(Math.max(0, (Math.floor(Date.now() / 30000) + 1) * 30000 - Date.now() + 500));
  const off = await qa.call(member, "POST", "/me/mfa/disable", { code: totp(ms.secret) });
  const again = await qa.call(member, "GET", `/projects/${project.id}`);
  t.ok(off.status === 204 && again.status === 403 && again.body?.code === "mfa_required_by_org", "turning it off again holds the member again", `${off.status} → ${again.status} ${again.body?.code}`);
  t.ok(mctx.qa.problems().filter((p) => !/status of 40[134]/.test(p.text)).length === 0, "no console errors beyond the 403s", mctx.qa.problems().map((p) => p.text).slice(0, 3));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
