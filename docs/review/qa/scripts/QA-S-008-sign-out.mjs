// QA-S-008: sign out from the user menu on a project page; the Back button; the old cookie.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-008");
const { org, owner } = await teamOrg("a8");
const project = await qa.createProject(owner, org.id, "P-auth sign-out ✓ Čačak");
const since = new Date(Date.now() - 2000).toISOString();
const browser = await chromium.launch();
try {
  // signed in through the page (the API sets its own cookie, path /api/v1), not with an injected cookie
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/sign-in?returnTo=${encodeURIComponent(`/${org.slug}/projects/${project.id}`)}`);
  await page.getByTestId("sign-in-email").fill(owner.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click({ timeout: 15000 });
  if (await page.getByTestId("takeover-question").waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => u.pathname.includes("/projects/"), { timeout: 30000 });
  const live = { cookie: (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0] };
  await page.getByText("P-auth sign-out").first().waitFor({ timeout: 20000 });
  t.ok(true, "the project page shows the project");
  await page.getByTestId("user-menu").click();
  await page.getByTestId("sign-out").click();
  await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 20000 }).catch(() => {});
  t.ok(page.url().includes("/sign-in"), "sign-out leads to the sign-in page", page.url());
  const notice = await page.locator("main").innerText().catch(() => "");
  t.ok(!/session was ended|signed out elsewhere/i.test(notice), "no 'your session was ended elsewhere' notice after one's own sign-out", notice.slice(0, 160));
  await page.waitForLoadState("networkidle").catch(() => {});
  await qa.shot(page, "QA-S-008-after-sign-out");
  const row = qa.rows(`SELECT status, coalesce(ended_at::text,'') FROM sessions WHERE user_id = ${qa.quote(owner.id)} ORDER BY created_at DESC LIMIT 1`)[0];
  t.ok(row?.[0] === "ended" && row[1], "the session row is ended", row);
  await page.goBack();
  await page.waitForLoadState("networkidle").catch(() => {});
  await qa.sleep(2000);
  const body = await page.locator("body").innerText();
  t.ok(!body.includes("P-auth sign-out"), "Back does not show the project's cached data", page.url());
  t.ok(/\/sign-in/.test(page.url()) || /sign in/i.test(body), "Back shows the sign-in page", page.url());
  await qa.shot(page, "QA-S-008-back");
  const me = await qa.call(live, "GET", "/me");
  t.ok(me.status === 401 && me.body?.code === "unauthenticated", "GET /me with the old cookie → 401 unauthenticated", `${me.status} ${me.body?.code}`);
  const write = await qa.call(live, "PATCH", `/projects/${project.id}`, { name: "x" });
  t.ok(write.status === 401, "a write with the old cookie → 401", write.status);
  const acts = audit(`actor_id = ${qa.quote(owner.id)}`, since).map((a) => a.action);
  t.ok(acts.includes("session.ended"), "the sign-out is audited (session.ended)", acts);
  const cookies = await ctx.cookies();
  t.ok(!cookies.some((c) => c.name === "boqlet_session" && c.value), "the browser no longer holds the session cookie", cookies.map((c) => c.name));
  // 401 after signing out and the 409 of the takeover question at sign-in are AUTH-1 (QA-S-001/004)
  const problems = ctx.qa.problems().filter((p) => !/status of 40[19]/.test(p.text));
  t.ok(problems.length === 0, "no console errors other than 401s after signing out", problems);
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
