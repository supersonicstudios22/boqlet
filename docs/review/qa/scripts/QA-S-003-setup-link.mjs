// QA-S-003: the operator's setup link (npm run local:user) and its one-hour expiry.
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-003");
const addr = qa.email("auth-setup");
const issue = () => {
  const r = spawnSync(process.execPath, ["scripts/local.mjs", "user", addr], { cwd: qa.ROOT, encoding: "utf8" });
  const link = (r.stdout.match(/http:\/\/\S+sign-up\?token=\S+/) ?? [])[0];
  if (!link) throw new Error(`local:user printed no link: ${r.stdout} ${r.stderr}`);
  return link.replace(/^http:\/\/localhost:\d+/, qa.APP);
};
const since = new Date(Date.now() - 2000).toISOString();
const browser = await chromium.launch();
try {
  const stale = issue();
  const staleToken = new URL(stale).searchParams.get("token");
  const ok = await qa.call(null, "POST", "/auth/setup-link", { token: staleToken });
  t.ok(ok.status === 200 && ok.body.email === addr, "a fresh link names its address (getSetupLink)", ok.body);
  qa.sql(`UPDATE native_setup_links SET expires_at = now() - interval '61 minutes' WHERE email = ${qa.quote(addr)}`);
  const expired = await qa.call(null, "POST", "/auth/setup-link", { token: staleToken });
  // C124 (BUG-012): a link that can't be used is an answer, `200 {stale: true}` and nothing else, not a 400 the console logs.
  t.ok(expired.status === 200 && expired.body?.stale === true && Object.keys(expired.body).length === 1, "the back-dated link: getSetupLink → 200 stale, nothing else", `${expired.status} ${JSON.stringify(expired.body)}`);

  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  await page.goto(stale);
  // BUG-012: the stale link's page has no form any more: the notice (or, before the fix, the form) is waited for.
  await page.locator('[data-testid="link-stale"], input[name="password"]').first().waitFor({ timeout: 15000 });
  await qa.sleep(1500);
  const named = await page.getByTestId("link-email").count();
  t.ok(named === 0, "the stale link's page doesn't name an address");
  const before = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  const saysStaleUpfront = /expired|no longer|can't be used|cannot be used|ask for a new/i.test(before);
  t.ok(saysStaleUpfront, "the stale link says so before a password is typed", before.slice(0, 300));
  const formShown = (await page.locator('input[name="password"]').count()) > 0;
  t.ok(!formShown, "the stale link's page has no password form to fill in");
  if (formShown) {
    await page.locator('input[name="name"]').fill("QA Setup");
    await page.locator('input[name="password"]').fill(qa.PASSWORD);
    await page.locator('input[name="acceptTerms"]').check();
    await page.getByTestId("auth-submit").click();
    await page.locator("main [role=alert]").first().waitFor({ timeout: 10000 }).catch(() => {});
  }
  const alert = await page.locator("main [role=alert]").first().innerText().catch(() => "");
  t.ok(/link/i.test(alert), "the stale link is refused with a message about the link", alert);
  const links = await page.locator("main a").evaluateAll((as) => as.map((a) => `${a.textContent.trim()} → ${a.getAttribute("href")}`));
  t.ok(links.some((l) => /reset-password|new link|ask/i.test(l)), "the refusal offers a way to ask for a new link", links);
  await qa.shot(page, "QA-S-003-stale-link");
  t.ok(qa.sql(`SELECT count(*) FROM users WHERE lower(email) = ${qa.quote(addr)}`) === "0", "no account made by the stale link");

  // fresh link: sets a password and signs in
  const fresh = issue();
  const reuse = await qa.call(null, "POST", "/auth/setup-link", { token: staleToken });
  t.ok(reuse.status === 200 && reuse.body?.stale === true, "the replaced (old) token stays refused (stale)", `${reuse.status} ${JSON.stringify(reuse.body)}`);
  await page.goto(fresh);
  await page.getByTestId("link-email").waitFor({ timeout: 15000 });
  t.ok((await page.getByTestId("link-email").innerText()).includes(addr), "the fresh link names the address");
  await page.locator('input[name="name"]').fill("QA Setup");
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.locator('input[name="acceptTerms"]').check();
  await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-up"), { timeout: 30000 }).catch(() => {});
  t.ok(/\/onboarding|\/app/.test(page.url()), "the fresh link sets the password and signs in", page.url());
  const [id, name, role, terms] = qa.rows(`SELECT id, name, coalesce(platform_role,''), coalesce(terms_version::text,'') FROM users WHERE lower(email) = ${qa.quote(addr)}`)[0] ?? [];
  t.ok(id && name === "QA Setup" && role === "" && terms === "0", "the account: the given name, no platform role, terms v0", { name, role, terms });
  const memberships = qa.sql(`SELECT count(*) FROM memberships WHERE user_id = ${qa.quote(id)}`);
  t.ok(memberships === "0", "no org memberships", memberships);
  t.ok(qa.sql(`SELECT count(*) FROM native_setup_links WHERE email = ${qa.quote(addr)}`) === "0", "the link is consumed");
  const acts = audit(`actor_id = ${qa.quote(id)}`, since).map((a) => a.action);
  t.ok(acts.includes("user.password_set") && acts.includes("session.opened"), "password set and session opened are audited", acts);
  const sameAgain = await qa.call(null, "POST", "/auth/set-password", { token: new URL(fresh).searchParams.get("token"), password: qa.PASSWORD, acceptTerms: true });
  t.ok(sameAgain.status === 400, "the used fresh link can't be used again", sameAgain.status);
  // password rule: 14 characters refused, 129 refused (fresh link each time)
  const fr2 = new URL(issue()).searchParams.get("token");
  const short = await qa.call(null, "POST", "/auth/set-password", { token: fr2, password: "x".repeat(14) });
  t.ok(short.status === 400, "a 14-character password is refused (400)", `${short.status} ${short.body?.code}`);
  const long = await qa.call(null, "POST", "/auth/set-password", { token: fr2, password: "x".repeat(129) });
  t.ok(long.status === 400, "a 129-character password is refused (400)", `${long.status} ${long.body?.code}`);
  const problems = ctx.qa.problems().filter((p) => !/401 \(Unauthorized\)/.test(p.text));
  t.ok(problems.length === 0, "no console errors other than AUTH-1's 401", problems);
  await ctx.close();
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
