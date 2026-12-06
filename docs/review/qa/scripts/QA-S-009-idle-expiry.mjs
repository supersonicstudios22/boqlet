// QA-S-009: idle session expiry (platform default 12 h): the session's last_seen_at is moved back 13 h (SQL) while
// the BoQ sheet is open; the next edit answers 401, the app sends the person to sign in and back to the BoQ, and
// offers the refused edit again (TF-146); the session row is `expired`.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-009");
const { a } = await shared();
const lead = a.lead;
const settings = (await qa.adminCall("GET", "/admin/settings")).body;
t.ok(settings.sessionIdleMinutes === 720, "the platform idle expiry is the default 12 h", settings.sessionIdleMinutes);
const orgIdle = a.org.settings?.sessionIdleMinutes ?? null;
t.ok(true, "the org's own idle setting", orgIdle);
const sheetPath = `/${a.org.slug}/projects/${a.project.id}/boqs/${a.boq.id}`;
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, null);
  // this tab's live events are held back, so it learns of the expiry from its next edit (the TF-146 path); a
  // second tab with live events (below) is signed out on its own
  await ctx.route("**/api/v1/events**", (r) => r.abort());
  const page = await ctx.newPage();
  const batch = [];
  page.on("response", (r) => { if (r.url().includes("/overrides/batch")) batch.push(r.status()); });
  await page.goto(`${qa.APP}/sign-in?returnTo=${encodeURIComponent(sheetPath)}`);
  await page.getByTestId("sign-in-email").fill(lead.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click({ timeout: 15000 });
  if (await page.getByTestId("takeover-question").waitFor({ timeout: 6000 }).then(() => true).catch(() => false)) await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => u.pathname.includes("/boqs/"), { timeout: 30000 });
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 30000 });
  const sid = qa.sql(`SELECT id FROM sessions WHERE user_id = ${qa.quote(lead.id)} AND status = 'active'`);
  const live = await qa.signedInContext(browser, null);
  await live.addCookies((await ctx.cookies()).filter((c) => c.name === "boqlet_session"));
  const lp = await live.newPage();
  await lp.goto(`${qa.APP}${sheetPath}`);
  await lp.getByTestId("sheet-line").first().waitFor({ timeout: 30000 });
  qa.sql(`UPDATE sessions SET last_seen_at = now() - interval '13 hours' WHERE id = ${qa.quote(sid)}`);
  await qa.sleep(5000);
  const seen = qa.sql(`SELECT (last_seen_at < now() - interval '12 hours')::text FROM sessions WHERE id = ${qa.quote(sid)}`);
  t.ok(seen === "true", "the open sheet (live events) doesn't refresh a session past its idle time", seen);
  await lp.waitForURL((x) => x.pathname.startsWith("/sign-in"), { timeout: 20000 }).catch(() => {});
  t.ok(lp.url().includes("reason=session_expired"), "a tab with live events is sent to sign in on its own (session_expired)", new URL(lp.url()).search);
  await live.close();
  const stillOnSheet = page.url().includes("/boqs/");
  t.ok(stillOnSheet, "the tab without live events is still on the sheet", page.url());
  const text = `Wall after idle ${qa.RUN}`;
  if (stillOnSheet) {
    const row = page.getByTestId("sheet-line").filter({ hasText: "Wall" }).first();
    await row.locator("[data-column=description]").dblclick();
    await page.getByTestId("cell-editor").waitFor({ timeout: 10000 });
    await page.getByTestId("cell-editor").fill(text);
    await page.getByTestId("cell-editor").press("Enter");
    await qa.sleep(2500);
    t.ok(batch.includes(401), "the edit's request answers 401", batch);
  }
  await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 20000 }).catch(() => {});
  const u = new URL(page.url());
  t.ok(u.pathname.startsWith("/sign-in") && u.searchParams.get("returnTo") === sheetPath, "the app sends the person to sign in, returning to the BoQ", `${u.pathname}${u.search}`);
  await page.waitForLoadState("networkidle").catch(() => {});
  const notice = await page.locator("body").innerText();
  t.ok(/without activity|expired|inactiv|idle/i.test(notice) && !/another device/i.test(notice), "the sign-in page says the session expired (not 'another device')", notice.replace(/\s+/g, " ").slice(0, 140));
  await qa.shot(page, "QA-S-009-expired");
  const oldCookie = { cookie: (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0] };
  const cur = await qa.call(oldCookie.cookie ? oldCookie : { cookie: "boqlet_session=x" }, "GET", "/sessions/current");
  t.ok(true, "the old cookie on GET /sessions/current, and the row's stored status before the next sign-in", { status: cur.status, code: cur.body?.code, row: qa.sql(`SELECT status FROM sessions WHERE id = ${qa.quote(sid)}`) });
  t.ok(qa.sql(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(a.boq.id)} AND edit->>'description' = ${qa.quote(text)}`) === "0", "the refused edit was not applied");
  const kept = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("boqlet-kept-edits")).map((k) => `${k}=${sessionStorage.getItem(k).length}`));
  t.ok(kept.length === 1, "the refused edit is kept in the tab while signed out", kept);
  await page.getByTestId("sign-in-email").fill(lead.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click();
  await page.waitForURL((x) => x.pathname.includes("/boqs/"), { timeout: 30000 }).catch(() => {});
  t.ok(page.url().includes(sheetPath), "signing in returns to the BoQ", page.url());
  const offered = await page.getByTestId("edit-unsaved").waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
  t.ok(offered, "the refused edit is offered again (TF-146)", offered ? await page.getByTestId("edit-unsaved").innerText() : "none");
  await qa.shot(page, "QA-S-009-offered");
  if (offered) {
    await page.getByTestId("edit-unsaved-retry").click();
    await qa.sleep(2500);
    t.ok(qa.sql(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(a.boq.id)} AND edit->>'description' = ${qa.quote(text)}`) === "1", "saving it again stores it");
  }
  const sessions = qa.rows(`SELECT status FROM sessions WHERE user_id = ${qa.quote(lead.id)} ORDER BY created_at DESC LIMIT 2`).map((r) => r[0]);
  t.ok(sessions[0] === "active" && sessions[1] === "expired", "a new active session, the old one expired", sessions);
  // ERR_FAILED: this tab's live events, aborted on purpose
  const problems = ctx.qa.problems().filter((p) => !/status of 40[19]|ERR_FAILED/.test(p.text));
  t.ok(problems.length === 0, "no console errors beyond the 401", problems.map((p) => p.text).slice(0, 4));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
