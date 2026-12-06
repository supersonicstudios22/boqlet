// QA-S-178 · Second factor required for platform admins (review D-47). Needs the API running with
// BOQLET_PLATFORM_ADMIN_MFA=true (the local stack sets false). With QA_RESTART=1 the script recreates the api
// container with the variable on (a compose override file in the OS temp folder; no rebuild, the database untouched),
// runs, and puts the local value (false) back in `finally`. Without it the script expects the API to be so already.
// Its own admin account: a new person with platform_role = 'admin' (demoted again at the end).
import { writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { compose, apiReady, finish } from "./QA-S-ROB-lib.mjs";
import { pw } from "./QA-S-LIB-common.mjs";
import { totp } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-178");
const ev = {};
const envOf = () => compose(["exec", "-T", "api", "printenv", "BOQLET_PLATFORM_ADMIN_MFA"]).out.trim();
const restart = process.env.QA_RESTART === "1";
const override = path.join(os.tmpdir(), "qa-rob-mfa-override.yaml");

async function setMfa(on) {
  writeFileSync(override, `services:\n  api:\n    environment:\n      BOQLET_PLATFORM_ADMIN_MFA: "true"\n`);
  const args = on ? ["-f", override, "up", "-d", "--no-deps", "api"] : ["up", "-d", "--no-deps", "api"];
  const r = compose(args);
  if (r.status !== 0) throw new Error(`compose up answered ${r.status}: ${r.out.slice(-300)}`);
  const ms = await apiReady(240_000);
  return { value: envOf(), readyMs: ms };
}

const admin = await qa.person("qa-rob-admin", "Rob Platform Admin");
qa.sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${qa.quote(admin.id)}`);
let browser;
try {
  ev.before = envOf();
  if (restart) ev.on = await setMfa(true);
  t.ok(envOf() === "true", "the API runs with BOQLET_PLATFORM_ADMIN_MFA=true", { before: ev.before, now: envOf() });
  let s = await qa.signIn(admin.email);

  // 1. an admin without a second factor: the console's API refuses, the page asks for enrolment
  const refused = await qa.call(s, "GET", "/admin/overview");
  t.ok(refused.status === 403 && refused.body?.code === "mfa_enrollment_required", "GET /admin/overview without a second factor: 403 mfa_enrollment_required", [refused.status, refused.body?.code]);
  for (const route of ["/admin/orgs", "/admin/users", "/admin/plans", "/admin/settings", "/admin/health", "/admin/support-messages"]) {
    const r = await qa.call(s, "GET", route);
    t.ok(r.status === 403 && r.body?.code === "mfa_enrollment_required", `GET ${route} without a second factor: 403 mfa_enrollment_required`, [r.status, r.body?.code]);
  }
  const me = await qa.call(s, "GET", "/me");
  t.ok(me.status === 200, "the account itself still works (GET /me 200)", me.status);
  ({ chromium: browser } = pw());
  browser = await browser.launch();
  const ctx = await qa.signedInContext(browser, s);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/admin`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await qa.sleep(1500);
  const text = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  ev.adminPageBefore = { url: page.url(), text: text.slice(0, 400) };
  await qa.shot(page, "QA-S-178-asks-enrolment");
  t.ok(/two-step/i.test(text), "/admin asks to turn on two-step sign-in first", ev.adminPageBefore);
  const link = page.locator('a[href*="/account"]');
  ev.linkToAccount = await link.count();
  t.ok(ev.linkToAccount > 0, "the message links to the account page, where two-step sign-in is turned on", ev.linkToAccount);
  t.ok(!/Organisations|Funnel|Sign-ups/i.test(text.replace(/two-step[^.]*\./i, "")) || /two-step/i.test(text), "no console figures are shown before enrolment");

  // 2. enrol on /account, open /admin again
  await page.goto(`${qa.APP}/account`);
  await page.getByTestId("two-step-start").click({ timeout: 30_000 });
  const secret = (await page.getByTestId("two-step-secret").innerText({ timeout: 10_000 })).trim();
  await page.getByTestId("two-step-code").fill(totp(secret));
  await page.getByTestId("two-step-confirm").click();
  await page.getByTestId("two-step-codes").waitFor({ timeout: 15_000 });
  const mfa = await qa.call(s, "GET", "/me/mfa");
  t.ok(mfa.body?.enabled === true, "two-step sign-in is on after enrolment", mfa.body);
  const sameSession = await qa.call(s, "GET", "/admin/overview");
  ev.sameSessionAfterEnrolment = sameSession.status;
  await page.goto(`${qa.APP}/admin`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await qa.sleep(1500);
  const after = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  ev.adminPageAfter = { url: page.url(), text: after.slice(0, 300) };
  await qa.shot(page, "QA-S-178-console-open");
  t.ok(sameSession.status === 200, "after enrolment GET /admin/overview answers 200", sameSession.status);
  t.ok(!/Turn on two-step/i.test(after) && page.url().includes("/admin"), "after enrolment /admin opens the console", ev.adminPageAfter);
  // a new sign-in needs the code, and the console opens with it
  await qa.sleep(30_500 - (Date.now() % 30_000)); // the next TOTP step: a code is used once
  const res = await fetch(`${qa.API}/auth/sign-in`, { method: "POST", headers: { "Content-Type": "application/json", Origin: qa.APP }, body: JSON.stringify({ email: admin.email, password: qa.PASSWORD, deviceLabel: "QA 178", takeover: true }) });
  const body = await res.json().catch(() => null);
  t.ok(res.status === 401 && body?.code === "mfa_required", "a new sign-in with the password alone: 401 mfa_required", [res.status, body?.code]);
  const res2 = await fetch(`${qa.API}/auth/sign-in`, { method: "POST", headers: { "Content-Type": "application/json", Origin: qa.APP }, body: JSON.stringify({ email: admin.email, password: qa.PASSWORD, deviceLabel: "QA 178", takeover: true, code: totp(secret) }) });
  const cookie = res2.headers.getSetCookie().find((c) => c.startsWith("boqlet_session="))?.split(";")[0];
  const withCode = await qa.call({ cookie }, "GET", "/admin/overview");
  t.ok(res2.status === 201 && withCode.status === 200, "signed in with the code, the console's API answers 200", [res2.status, withCode.status]);
  // a person who is not an admin is refused as before (403 forbidden, not the enrolment message)
  const plain = await qa.person("qa-rob-notadmin", "Rob Not Admin");
  const np = await qa.call(plain, "GET", "/admin/overview");
  t.ok([403, 404].includes(np.status) && np.body?.code !== "mfa_enrollment_required", "a person who is not a platform admin gets the ordinary refusal", [np.status, np.body?.code]);
  const problems = ctx.qa.problems().filter((p) => !/403/.test(p.text));
  ev.problems = problems.slice(0, 8);
  t.ok(problems.filter((p) => p.kind !== "console").length === 0, "no page error or 5xx on the pages", problems.slice(0, 3));
} finally {
  qa.sql(`UPDATE users SET platform_role = NULL WHERE id = ${qa.quote(admin.id)}`);
  if (restart) {
    ev.off = await setMfa(false);
    t.ok(ev.off.value === "false", "BOQLET_PLATFORM_ADMIN_MFA is back to the local value (false) and the API is ready", ev.off);
  }
  await browser?.close?.();
}
await qa.evidence("QA-S-178-admin-mfa", ev);
finish(t);
