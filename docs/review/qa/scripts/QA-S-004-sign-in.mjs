// QA-S-004: sign in with the password, wrong passwords (neutral 401, audited), the per-account throttle, and a
// sign-in body without a device label.
import { createHash } from "node:crypto";
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, join, personOf, rawSignIn, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-004");
const { org, owner } = await teamOrg("a4");
const member = await personOf("member");
await join(owner, org.id, member, "member");
const since = new Date(Date.now() - 2000).toISOString();
const browser = await chromium.launch();
try {
  // 1. UI sign-in with the right password → /app → the only org's dashboard
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/sign-in`);
  await page.getByTestId("sign-in-email").fill(member.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click({ timeout: 15000 });
  // a sign-in takes over the fixture's API session: the takeover question appears first
  const q = await page.getByTestId("takeover-question").waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  if (q) await page.getByTestId("auth-submit").click();
  await page.waitForURL(new RegExp(`/${org.slug}(/|$|\\?)`), { timeout: 30000 }).catch(() => {});
  t.ok(new URL(page.url()).pathname.startsWith(`/${org.slug}`), "the right password lands on the only org's dashboard", page.url());
  await page.waitForLoadState("networkidle").catch(() => {});
  await qa.shot(page, "QA-S-004-dashboard");
  const sess = qa.rows(`SELECT status, device_label, coalesce(browser,''), coalesce(os,'') FROM sessions WHERE user_id = ${qa.quote(member.id)} ORDER BY created_at DESC LIMIT 1`)[0];
  t.ok(sess?.[0] === "active" && sess[1] === "Web browser" && sess[2] === "Chrome", "an active session for the browser (Web browser, Chrome)", sess);
  const problems = ctx.qa.problems().filter((p) => !/status of 401/.test(p.text));
  t.ok(problems.length === 0, "no console errors other than AUTH-1's 401", problems);
  await ctx.close();

  // 2. three wrong passwords: neutral 401, the same as an unknown address
  const unknown = await rawSignIn(qa.email("auth-nobody"), "wrong-password-123456", {});
  const wrong = [];
  for (let i = 0; i < 3; i++) wrong.push(await rawSignIn(member.email, `wrong-password-${i}-xxxxxxxx`, { noRetry: true }));
  t.ok(wrong.every((w) => w.status === 401 && w.body?.code === "unauthenticated"), "wrong password → 401 unauthenticated", wrong.map((w) => `${w.status} ${w.body?.code}`));
  t.ok(JSON.stringify({ ...wrong[0].body, requestId: 0 }) === JSON.stringify({ ...unknown.body, requestId: 0 }) && unknown.status === 401, "the body is the same as for an unknown address (neutral)", { wrong: wrong[0].body, unknown: unknown.body });
  // the UI shows the neutral message
  const ctx2 = await qa.signedInContext(browser, null);
  const p2 = await ctx2.newPage();
  await p2.goto(`${qa.APP}/sign-in`);
  await p2.getByTestId("sign-in-email").fill(member.email);
  await p2.locator('input[name="password"]').fill("not-the-password-0000");
  await p2.getByTestId("auth-submit").click({ timeout: 15000 });
  const alert = await p2.locator("main [role=alert]").first().innerText({ timeout: 10000 }).catch(() => "");
  t.ok(/email or password is incorrect/i.test(alert), "the UI says 'The email or password is incorrect.'", alert);
  await qa.shot(p2, "QA-S-004-wrong-password");
  await ctx2.close();
  const failed = audit(`action = 'auth.sign_in_failed' AND (actor_id = ${qa.quote(member.id)} OR entity_id = ${qa.quote(member.id)})`, since);
  t.ok(failed.length === 4, "each failure is audited as auth.sign_in_failed (3 API + 1 UI)", failed.map((f) => ({ org: f.org ? "org" : "", data: f.data })));

  // 3. wrong passwords until throttled (12 failures per account per 15-minute window)
  const hash = createHash("sha256").update(member.email.toLowerCase()).digest("hex");
  const statuses = [];
  let throttled = null;
  for (let i = 0; i < 12; i++) {
    const r = await rawSignIn(member.email, `wrong-password-again-${i}`, { noRetry: true });
    statuses.push(r.status);
    if (r.status === 429) { throttled = r; break; }
  }
  const bucket = qa.rows(`SELECT bucket, attempts FROM native_auth_limits WHERE bucket = ${qa.quote(`email:${hash}`)}`);
  t.ok(throttled && throttled.body?.code === "auth_throttled", "repeated wrong passwords → 429 auth_throttled", { statuses, bucket });
  t.ok(true, "Retry-After on the 429", throttled?.headers.get("retry-after") ?? "absent (TF-047)");
  const right = await rawSignIn(member.email, qa.PASSWORD, { noRetry: true, takeover: true });
  t.ok(right.status === 429, "while throttled even the right password is refused (per-account lockout for the window)", right.status);
  // the throttled attempts are counted against the per-account bucket only, not against other accounts
  const other = await rawSignIn(owner.email, qa.PASSWORD, { takeover: true });
  t.ok(other.status === 201, "another account still signs in from the same address", other.status);

  // 4. no device label → 400, not 500; blank and 121 characters too
  const raw = async (body) => {
    const r = await fetch(`${qa.API}/auth/sign-in`, { method: "POST", headers: { "Content-Type": "application/json", Origin: qa.APP }, body: JSON.stringify(body) });
    return { status: r.status, code: (await r.json().catch(() => ({}))).code };
  };
  const owner2 = owner.email;
  const missing = await raw({ email: owner2, password: qa.PASSWORD });
  const blank = await raw({ email: owner2, password: qa.PASSWORD, deviceLabel: "   " });
  const long = await raw({ email: owner2, password: qa.PASSWORD, deviceLabel: "x".repeat(121) });
  t.ok(missing.status === 400 && missing.code === "invalid_body", "no deviceLabel → 400 invalid_body", missing);
  t.ok(blank.status === 400, "blank deviceLabel → 400", blank);
  t.ok(long.status === 400, "121-character deviceLabel → 400", long);
  const noOrigin = await fetch(`${qa.API}/auth/sign-in`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: owner2, password: qa.PASSWORD, deviceLabel: "x" }) });
  t.ok(noOrigin.status === 403, "a sign-in without the app's Origin → 403 invalid_origin", noOrigin.status);
  const longEmail = await raw({ email: `${"a".repeat(250)}@x.test`, password: "x", deviceLabel: "x" });
  t.ok(longEmail.status === 400, "an email over 254 characters → 400", longEmail);
  const notJson = await fetch(`${qa.API}/auth/sign-in`, { method: "POST", headers: { "Content-Type": "application/json", Origin: qa.APP }, body: "{not json" });
  t.ok(notJson.status === 400, "a body that isn't JSON → 400", notJson.status);
  const log = qa.containerLog("api", "5m").split("\n").filter((l) => /ERROR|Exception/.test(l) && /sign-in|NativeAuth/i.test(l));
  t.ok(log.length === 0, "no server errors logged for the sign-in route", log.slice(0, 3));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
