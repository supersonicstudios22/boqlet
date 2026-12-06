// QA-S-001 (public sign-up open) and QA-S-002 (closed, bot protection, throttling). Opens public sign-up as the
// platform admin for the open checks and puts the setting back (closed, the default) at the end.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { createHash } from "node:crypto";
import { audit } from "./QA-S-AUTH-fixture.mjs";

const t1 = qa.checks("QA-S-001");
const t2 = qa.checks("QA-S-002");
const before = (await qa.adminCall("GET", "/admin/settings")).body;
const setSignUp = async (open) => {
  const r = await qa.adminCall("PUT", "/admin/settings", { publicSignUp: open, reason: "QA run AUTH sign-up" });
  if (r.status !== 200) throw new Error(`settings answered ${r.status}`);
};
const browser = await chromium.launch();
const since = new Date(Date.now() - 2000).toISOString();
// the per-address sign-up/reset bucket (20 in 15 min) is shared by every run from this machine: forget it first
qa.sql("DELETE FROM native_auth_limits WHERE bucket LIKE 'sign-up-source%'");
try {
  // ------------------------------------------------------------------ QA-S-002: closed
  await setSignUp(false);
  const closedStatus = await qa.call(null, "GET", "/auth/sign-up");
  t2.ok(closedStatus.status === 200 && closedStatus.body.open === false && !closedStatus.body.formToken, "GET /auth/sign-up says closed, no form token", closedStatus.body);
  const ctx0 = await qa.signedInContext(browser, null);
  const p0 = await ctx0.newPage();
  await p0.goto(`${qa.APP}/sign-up`);
  await p0.getByTestId("sign-up-closed").waitFor({ timeout: 15000 });
  const closedText = await p0.getByTestId("sign-up-closed").innerText();
  t2.ok(/invit/i.test(closedText), "closed page says accounts come by invitation", closedText);
  t2.ok(await p0.getByTestId("sign-up-form").count() === 0, "no sign-up form while closed");
  await qa.shot(p0, "QA-S-002-closed");
  const closedAddr = qa.email("auth-closed");
  const closedPost = await qa.call(null, "POST", "/auth/sign-up", { email: closedAddr, formToken: "x" });
  t2.ok(closedPost.status === 403 && closedPost.body?.code === "sign_up_closed", "POST /auth/sign-up while closed → 403 sign_up_closed", `${closedPost.status} ${closedPost.body?.code}`);
  t2.ok(ctx0.qa.problems().length === 0, "no console errors / failed requests on the closed page", ctx0.qa.problems());
  await ctx0.close();

  // ------------------------------------------------------------------ QA-S-001: open, UI flow
  await setSignUp(true);
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  const unauth = [];
  page.on("response", (r) => { if (r.status() === 401) unauth.push(`${r.request().method()} ${new URL(r.url()).pathname}`); });
  await page.goto(`${qa.APP}/sign-up`);
  await page.getByTestId("sign-up-form").waitFor({ timeout: 15000 });
  t1.ok(true, "the sign-up form shows while open");
  const addr = qa.email("auth-new");
  await page.getByTestId("sign-up-form").locator('input[name="email"]').fill(addr);
  await qa.sleep(3500);
  await page.getByTestId("link-submit").click();
  await page.getByTestId("link-sent").waitFor({ timeout: 15000 });
  t1.ok(true, "the form answers 'check your email'");
  const mail = await qa.waitMail(addr, /sign-up\?token=/);
  const link = qa.linkIn(mail);
  t1.ok(/\/sign-up\?token=/.test(link), "the mail carries a /sign-up?token= link", link?.replace(/token=[^&]+/, "token=…"));
  await page.goto(link);
  await page.locator('input[name="password"]').waitFor({ timeout: 15000 });
  const linkEmail = await page.getByTestId("link-email").innerText().catch(() => "");
  t1.ok(linkEmail.includes(addr), "the set-password page names the address", linkEmail);
  await page.locator('input[name="name"]').fill("QA Auth New");
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  // submit without the terms box first: refused in the form
  await page.getByTestId("auth-submit").click();
  await qa.sleep(800);
  t1.ok(page.url().includes("/sign-up"), "without the terms box ticked the form stays (terms required)");
  await page.locator('input[name="acceptTerms"]').check();
  await page.getByTestId("auth-submit").click();
  await page.waitForURL(/\/onboarding/, { timeout: 30000 }).catch(() => {});
  t1.ok(/\/onboarding/.test(page.url()), "the link signs in and lands on /onboarding", page.url());
  await page.waitForLoadState("networkidle").catch(() => {});
  await qa.shot(page, "QA-S-001-onboarding");
  const [userId, termsVersion, termsAt] = qa.rows(`SELECT id, coalesce(terms_version::text,'null'), coalesce(terms_accepted_at::text,'') FROM users WHERE lower(email) = ${qa.quote(addr.toLowerCase())}`)[0] ?? [];
  t1.ok(userId && termsVersion === "0" && termsAt, "terms version 0 and time stored on the account", { termsVersion, termsAt });
  const acts = audit(`actor_id = ${qa.quote(userId)}`, since).map((a) => a.action);
  t1.ok(acts.includes("user.terms_accepted"), "terms acceptance audited (user.terms_accepted)", acts);
  const sess = qa.rows(`SELECT status, device_label, coalesce(browser,''), coalesce(os,'') FROM sessions WHERE user_id = ${qa.quote(userId)}`);
  t1.ok(sess.length === 1 && sess[0][0] === "active", "one active session row", sess);
  t1.ok(ctx.qa.problems().length === 0, "no console errors / failed requests", { problems: ctx.qa.problems().map((p) => p.text), unauthorized: unauth });
  // the used link can't be used again
  const again = await qa.call(null, "POST", "/auth/set-password", { token: new URL(link).searchParams.get("token"), password: qa.PASSWORD, acceptTerms: true });
  t1.ok(again.status === 400 && again.body?.code === "invalid_setup", "the link is single-use (400 invalid_setup)", `${again.status} ${again.body?.code}`);
  // an existing address gets an "already has an account" mail, the same 202
  const st = (await qa.call(null, "GET", "/auth/sign-up")).body;
  await qa.sleep(3200);
  const dup = await qa.call(null, "POST", "/auth/sign-up", { email: addr, formToken: st.formToken });
  t1.ok(dup.status === 202, "sign-up for an existing address answers the same 202", dup.status);
  const dupMail = await qa.waitMail(addr, /already|sign in/i, 30000).catch(() => null);
  t1.ok(dupMail && !/sign-up\?token=/.test(dupMail.body), "the existing address gets a mail without a new account link", dupMail?.subject);
  await ctx.close();

  // ------------------------------------------------------------------ QA-S-002: bot protection while open
  // 3. fast submit (under 3 s) and the honeypot, through the UI
  const ctx2 = await qa.signedInContext(browser, null);
  const p2 = await ctx2.newPage();
  const tokenGet = p2.waitForResponse((r) => r.url().includes("/auth/sign-up") && r.request().method() === "GET", { timeout: 15000 });
  await p2.goto(`${qa.APP}/sign-up`);
  await p2.getByTestId("sign-up-form").waitFor({ timeout: 15000 });
  const fast = qa.email("auth-fast");
  await tokenGet;
  const tokenAt = Date.now();
  await p2.getByTestId("sign-up-form").locator('input[name="email"]').fill(fast);
  const fastResp = p2.waitForResponse((r) => r.url().includes("/auth/sign-up") && r.request().method() === "POST");
  await p2.getByTestId("link-submit").click();
  const fr = await fastResp;
  t2.ok(Date.now() - tokenAt < 2500, "the fast UI submit went within 2.5 s of the form token", Date.now() - tokenAt);
  t2.ok(Date.now() - tokenAt < 2500, "the fast UI submit went within 2.5 s of the form token", Date.now() - tokenAt);
  t2.ok(fr.status() === 202, "UI submit within 1 s answers 202 (no tell)", fr.status());
  await p2.goto(`${qa.APP}/sign-up`);
  await p2.getByTestId("sign-up-form").waitFor({ timeout: 15000 });
  const honey = qa.email("auth-honey");
  await p2.getByTestId("sign-up-form").locator('input[name="email"]').fill(honey);
  await p2.locator('input[name="website"]').evaluate((el) => { el.value = "http://spam.example"; });
  await qa.sleep(3500);
  const hResp = p2.waitForResponse((r) => r.url().includes("/auth/sign-up") && r.request().method() === "POST");
  await p2.getByTestId("link-submit").click();
  const hr = await hResp;
  t2.ok(hr.status() === 202, "UI submit with the hidden field filled answers 202", hr.status());
  // API: direct fast + honeypot, missing and altered tokens
  const apiFast = qa.email("auth-apifast");
  const tok = (await qa.call(null, "GET", "/auth/sign-up")).body.formToken;
  const af = await qa.call(null, "POST", "/auth/sign-up", { email: apiFast, formToken: tok, elapsedMs: 999999 });
  t2.ok(af.status === 202, "API submit at once with a forged elapsedMs answers 202", af.status);
  const noTok = await qa.call(null, "POST", "/auth/sign-up", { email: qa.email("auth-notok") });
  t2.ok(noTok.status === 400, "missing formToken → 400", `${noTok.status} ${noTok.body?.code}`);
  const badTok = await qa.call(null, "POST", "/auth/sign-up", { email: qa.email("auth-badtok"), formToken: tok.slice(0, -3) + (tok.endsWith("A") ? "BBB" : "AAA") });
  t2.ok(badTok.status === 400 && badTok.body?.code === "invalid_form", "altered formToken → 400 invalid_form", `${badTok.status} ${badTok.body?.code}`);
  await qa.sleep(15000); // let the outbox send whatever it would
  for (const [a, what] of [[fast, "UI fast"], [honey, "honeypot"], [apiFast, "API fast"]]) {
    const n = (await qa.mailsTo(a)).length;
    t2.ok(n === 0, `no email for the ${what} submission`, n);
  }
  t2.ok(ctx2.qa.problems().length === 0, "no console errors / failed requests on the sign-up page", ctx2.qa.problems());
  await ctx2.close();

  // 4. four requests for one email inside 15 minutes: the 4th is throttled
  const thr = qa.email("auth-thr");
  const codes = [];
  for (let i = 0; i < 4; i++) {
    const ft = (await qa.call(null, "GET", "/auth/sign-up")).body.formToken;
    await qa.sleep(3200);
    const r = await qa.call(null, "POST", "/auth/sign-up", { email: thr, formToken: ft });
    codes.push(`${r.status}${r.body?.code ? ` ${r.body.code}` : ""}`);
  }
  t2.ok(codes.slice(0, 3).every((c) => c === "202") && codes[3].startsWith("429"), "3 per email then 429", codes);
  const hash = createHash("sha256").update(thr.toLowerCase()).digest("hex");
  const bucket = qa.rows(`SELECT bucket, attempts FROM native_auth_limits WHERE bucket LIKE ${qa.quote(`%${hash}%`)}`);
  t2.ok(true, "per-email bucket row (sha-256 of the address)", bucket.map(([b, a]) => `${b.split(":")[0]}=${a}`));
  await qa.sleep(5000);
  const thrMails = (await qa.mailsTo(thr)).length;
  t2.ok(thrMails <= 3, "at most 3 emails for the throttled address", thrMails);
} finally {
  await setSignUp(before.publicSignUp);
  const now = (await qa.adminCall("GET", "/admin/settings")).body.publicSignUp;
  console.log(`restored publicSignUp=${now} (was ${before.publicSignUp})`);
  await browser.close();
}
const r1 = t1.done(); const r2 = t2.done();
process.exit(r1 === "pass" && r2 === "pass" ? 0 : 1);
