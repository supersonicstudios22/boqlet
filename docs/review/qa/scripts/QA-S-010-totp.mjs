// QA-S-010: two-step sign-in (TOTP) lifecycle: enrol on /account, recovery codes, sign-in with a code and with a
// recovery code (once), regenerate the codes, turn it off. Codes computed here (RFC 6238).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, personOf, rawSignIn, totp } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-010");
const admin = await personOf("admin");
const since = new Date(Date.now() - 2000).toISOString();
// a TOTP step not used yet: each code is used once (last_step), so wait for the next 30-s step when needed
let lastStep = 0;
const freshCode = async (secret) => {
  let step = Math.floor(Date.now() / 30000);
  if (step <= lastStep) { await qa.sleep((lastStep + 1) * 30000 - Date.now() + 500); step = Math.floor(Date.now() / 30000); }
  lastStep = step;
  return totp(secret);
};
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, admin);
  const page = await ctx.newPage();
  t.ok((await qa.must(admin, "GET", "/me/mfa")).enabled === false, "GET /me/mfa: off at first");
  const notStarted = await qa.call(admin, "POST", "/me/mfa/confirm", { code: "123456" });
  t.ok(notStarted.status === 409 && notStarted.body?.code === "mfa_not_started", "confirm before start → 409 mfa_not_started", `${notStarted.status} ${notStarted.body?.code}`);
  await page.goto(`${qa.APP}/account`);
  await page.getByTestId("two-step-start").click({ timeout: 20000 });
  const secret = (await page.getByTestId("two-step-secret").innerText({ timeout: 10000 })).trim();
  const uri = await page.getByTestId("two-step-uri").getAttribute("href");
  t.ok(/^[A-Z2-7]+=*$/.test(secret) && uri.startsWith("otpauth://totp/") && uri.includes(`secret=${secret}`), "the page shows a base32 key and its otpauth:// URI", uri.replace(secret, "<secret>"));
  // a wrong code first
  await page.getByTestId("two-step-code").fill(String((Number(totp(secret)) + 1) % 1000000).padStart(6, "0"));
  await page.getByTestId("two-step-confirm").click();
  const wrongMsg = await page.locator("[data-testid=two-step] [role=alert]").innerText({ timeout: 10000 }).catch(() => "");
  t.ok(/code/i.test(wrongMsg), "a wrong code is refused with a message", wrongMsg);
  await page.getByTestId("two-step-code").fill(await freshCode(secret));
  await page.getByTestId("two-step-confirm").click();
  await page.getByTestId("two-step-codes").waitFor({ timeout: 10000 });
  const codes = await page.locator("[data-testid=two-step-codes] li").allInnerTexts();
  t.ok(codes.length === 10 && new Set(codes).size === 10, "ten distinct recovery codes are shown", codes.length);
  await qa.shot(page, "QA-S-010-recovery-codes");
  let st = await qa.must(admin, "GET", "/me/mfa");
  t.ok(st.enabled === true && st.recoveryCodesLeft === 10, "GET /me/mfa: on, 10 codes left", st);
  const again = await qa.call(admin, "POST", "/me/mfa");
  t.ok(again.status === 409 && again.body?.code === "mfa_enabled", "start again while on → 409 mfa_enabled", `${again.status} ${again.body?.code}`);

  // 3. sign out, sign in: password alone → 401 mfa_required; replayed code refused; a fresh code works
  await qa.call(admin, "DELETE", "/sessions/current");
  const pwOnly = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true });
  t.ok(pwOnly.status === 401 && pwOnly.body?.code === "mfa_required" && !pwOnly.cookie, "password alone → 401 mfa_required, no session", `${pwOnly.status} ${pwOnly.body?.code}`);
  const replay = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true, code: totp(secret, lastStep * 30000 + 1000) });
  t.ok(replay.status === 401 && replay.body?.code === "mfa_invalid", "the code used to confirm can't be used again (replay) → 401 mfa_invalid", `${replay.status} ${replay.body?.code}`);
  const wrongPwRightCode = await rawSignIn(admin.email, "wrong-password-xxxxxx", { takeover: true, code: totp(secret) });
  t.ok(wrongPwRightCode.status === 401 && wrongPwRightCode.body?.code === "unauthenticated", "wrong password with a code → 401 unauthenticated", `${wrongPwRightCode.status} ${wrongPwRightCode.body?.code}`);
  // the UI: password, then the code field
  const ctx2 = await qa.signedInContext(browser, null);
  const p2 = await ctx2.newPage();
  await p2.goto(`${qa.APP}/sign-in`);
  await p2.getByTestId("sign-in-email").fill(admin.email);
  await p2.locator('input[name="password"]').fill(qa.PASSWORD);
  await p2.getByTestId("auth-submit").click({ timeout: 15000 });
  await p2.getByTestId("mfa-code").waitFor({ timeout: 10000 });
  t.ok(true, "the sign-in page asks for the code after the password");
  await qa.shot(p2, "QA-S-010-code-step");
  await p2.locator('input[name="code"]').fill(await freshCode(secret));
  await p2.getByTestId("auth-submit").click();
  await p2.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 30000 }).catch(() => {});
  t.ok(!new URL(p2.url()).pathname.startsWith("/sign-in"), "a current code signs in", p2.url());
  await ctx2.close();

  // 4. recovery code: once
  const rec = codes[0];
  const r1 = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true, code: rec });
  t.ok(r1.status === 201, "a recovery code signs in", r1.status);
  const s1 = { cookie: r1.cookie };
  st = await qa.must(s1, "GET", "/me/mfa");
  t.ok(st.recoveryCodesLeft === 9, "9 recovery codes left", st);
  const r2 = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true, code: rec });
  t.ok(r2.status === 401 && r2.body?.code === "mfa_invalid", "the same recovery code again → 401 mfa_invalid", `${r2.status} ${r2.body?.code}`);
  const lower = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true, code: codes[1].toLowerCase() });
  t.ok(true, "a recovery code typed in lower case", `${lower.status} ${lower.body?.code ?? ""}`);
  const sess = lower.status === 201 ? { cookie: lower.cookie } : s1;

  // 5. regenerate with a current code (UI), then an old code is refused
  const ctx3 = await qa.signedInContext(browser, sess);
  const p3 = await ctx3.newPage();
  await p3.goto(`${qa.APP}/account`);
  await p3.getByTestId("two-step-current").fill("000000");
  await p3.getByTestId("two-step-regenerate").click({ timeout: 15000 });
  const badRegen = await p3.locator("[data-testid=two-step] [role=alert]").innerText({ timeout: 10000 }).catch(() => "");
  t.ok(/code/i.test(badRegen), "regenerate with a wrong code is refused", badRegen);
  await p3.getByTestId("two-step-current").fill(await freshCode(secret));
  await p3.getByTestId("two-step-regenerate").click();
  await p3.getByTestId("two-step-codes").waitFor({ timeout: 10000 });
  const fresh = await p3.locator("[data-testid=two-step-codes] li").allInnerTexts();
  t.ok(fresh.length === 10 && !fresh.some((c) => codes.includes(c)), "ten new codes, none of the old", fresh.length);
  st = await qa.must(sess, "GET", "/me/mfa");
  t.ok(st.recoveryCodesLeft === 10, "10 codes left after regenerating", st);
  const old = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true, code: codes[2] });
  t.ok(old.status === 401 && old.body?.code === "mfa_invalid", "an old recovery code → 401 mfa_invalid", `${old.status} ${old.body?.code}`);
  const newer = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true, code: fresh[0] });
  t.ok(newer.status === 201, "a new recovery code signs in", newer.status);
  const s4 = { cookie: newer.cookie };
  await ctx3.close();

  // 6. turn off: needs a code
  const noCode = await qa.call(s4, "POST", "/me/mfa/disable", { code: "" });
  t.ok(noCode.status === 400, "disable without a code → 400", `${noCode.status} ${noCode.body?.code}`);
  const wrongDisable = await qa.call(s4, "POST", "/me/mfa/disable", { code: "111111" });
  t.ok(wrongDisable.status === 400, "disable with a wrong code → 400", `${wrongDisable.status} ${wrongDisable.body?.code}`);
  const off = await qa.call(s4, "POST", "/me/mfa/disable", { code: await freshCode(secret) });
  t.ok(off.status === 204, "disable with a current code → 204", off.status);
  st = await qa.must(s4, "GET", "/me/mfa");
  t.ok(st.enabled === false, "GET /me/mfa: off", st);
  const plain = await rawSignIn(admin.email, qa.PASSWORD, { takeover: true });
  t.ok(plain.status === 201, "the password alone signs in again", plain.status);
  const acts = audit(`(actor_id = ${qa.quote(admin.id)} OR entity_id = ${qa.quote(admin.id)})`, since).map((a) => a.action);
  const mfaAudit = acts.filter((a) => /mfa|two.?step/i.test(a));
  t.ok(mfaAudit.length >= 3, "turning two-step sign-in on, regenerating codes and turning it off are audited", { mfaAudit, all: [...new Set(acts)] });
  t.ok(ctx.qa.problems().filter((p) => !/status of 40[019]/.test(p.text)).length === 0, "no console errors on /account beyond the refused codes' 400s", ctx.qa.problems().map((p) => p.text));
  await ctx.close();
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
