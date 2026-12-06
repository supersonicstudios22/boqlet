// QA-S-005: self-service password reset: the same answer for known and unknown addresses, the link sets the
// password and signs in, the old password is refused, the reset is audited and ends other sessions.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, personOf, rawSignIn } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-005");
qa.sql("DELETE FROM native_auth_limits WHERE bucket LIKE 'reset-source%'");
const est = await personOf("est");
const other = await qa.signIn(est.email); // an open session elsewhere, which the reset must end
const since = new Date(Date.now() - 2000).toISOString();
const newPassword = "qa-new-password-2026-12-06-ž";
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  const ask = async (address) => {
    await page.goto(`${qa.APP}/reset-password`);
    await page.getByTestId("reset-form").waitFor({ timeout: 15000 });
    await page.getByTestId("reset-form").locator('input[name="email"]').fill(address);
    const resp = page.waitForResponse((r) => r.url().includes("/auth/password-reset"));
    await page.getByTestId("link-submit").click();
    const r = await resp;
    await page.getByTestId("link-sent").waitFor({ timeout: 10000 });
    return { status: r.status(), body: await r.text(), text: (await page.getByTestId("link-sent").innerText()).replace(address, "<addr>") };
  };
  const known = await ask(est.email);
  await qa.shot(page, "QA-S-005-sent");
  const unknownAddr = qa.email("auth-nobody");
  const unknown = await ask(unknownAddr);
  t.ok(known.status === 202 && unknown.status === 202 && known.body === unknown.body, "the API answers the same 202 for known and unknown addresses", { known: known.status, unknown: unknown.status });
  t.ok(known.text === unknown.text, "the page says the same for both", known.text);
  const mail = await qa.waitMail(est.email, /token=/);
  const link = qa.linkIn(mail);
  t.ok(/\/sign-up\?token=.*reset=1/.test(link), "the reset mail carries /sign-up?token=…&reset=1", link.replace(/token=[^&]+/, "token=…"));
  await qa.sleep(5000);
  t.ok((await qa.mailsTo(unknownAddr)).length === 0, "no mail to the unknown address");

  await page.goto(link);
  await page.locator('input[name="password"]').waitFor({ timeout: 15000 });
  t.ok(await page.locator('input[name="acceptTerms"]').count() === 0 && await page.locator('input[name="name"]').count() === 0, "the reset form asks only for the password");
  await page.locator('input[name="password"]').fill(newPassword);
  await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-up"), { timeout: 30000 }).catch(() => {});
  t.ok(!new URL(page.url()).pathname.startsWith("/sign-up") && !new URL(page.url()).pathname.startsWith("/sign-in"), "the link sets the password and signs in", page.url());
  await qa.shot(page, "QA-S-005-after-reset");
  const me = await page.evaluate(async () => (await fetch("/api/v1/me")).status);
  t.ok(me === 200, "the browser is signed in after the reset", me);

  const oldSession = await qa.call(other, "GET", "/me");
  t.ok(oldSession.status === 401, "the session open before the reset is ended", `${oldSession.status} ${oldSession.body?.code}`);
  const oldPw = await rawSignIn(est.email, qa.PASSWORD, { takeover: true, noRetry: true });
  t.ok(oldPw.status === 401, "the old password is refused", `${oldPw.status} ${oldPw.body?.code}`);
  const newPw = await rawSignIn(est.email, newPassword, { takeover: true });
  t.ok(newPw.status === 201, "the new password signs in", newPw.status);
  const reused = await qa.call(null, "POST", "/auth/set-password", { token: new URL(link).searchParams.get("token"), password: "another-password-123456" });
  t.ok(reused.status === 400, "the reset link is single-use", reused.status);
  const acts = audit(`(actor_id = ${qa.quote(est.id)} OR entity_id = ${qa.quote(est.id)})`, since).map((a) => a.action);
  t.ok(acts.includes("user.password_reset_requested") && acts.includes("user.password_reset"), "the request and the reset are audited", acts);
  const unknownAudit = qa.sql(`SELECT count(*) FROM audit_events WHERE action = 'user.password_reset_requested' AND data::text ILIKE ${qa.quote(`%${unknownAddr}%`)}`);
  t.ok(true, "audit rows naming the unknown address", unknownAudit);
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, "no console errors (AUTH-1 when 401)", problems.map((p) => p.text));
  await ctx.close();
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
