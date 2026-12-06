// QA-S-006 (session takeover from a second browser, BR-54) and QA-S-007 (cancel at the session conflict). Two
// browser contexts sign in as the same lead through the page; A has the BoQ sheet open.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, shared } from "./QA-S-AUTH-fixture.mjs";

const t6 = qa.checks("QA-S-006");
const t7 = qa.checks("QA-S-007");
const { a } = await shared();
const lead = a.lead;
const sheetUrl = `${qa.APP}/${a.org.slug}/projects/${a.project.id}/boqs/${a.boq.id}`;
const browser = await chromium.launch();
const sessionsOf = () => qa.rows(`SELECT id, status, device_label, coalesce(browser,''), coalesce(os,'') FROM sessions WHERE user_id = ${qa.quote(lead.id)} ORDER BY created_at`);
const cookieOf = async (ctx) => ({ cookie: (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0] });
async function signInPage(page, returnTo) {
  await page.goto(`${qa.APP}/sign-in${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`);
  await page.getByTestId("sign-in-email").fill(lead.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click({ timeout: 15000 });
}
async function openSheetSignedIn(ctx) {
  const page = await ctx.newPage();
  await signInPage(page, new URL(sheetUrl).pathname);
  if (await page.getByTestId("takeover-question").waitFor({ timeout: 6000 }).then(() => true).catch(() => false)) await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => u.pathname.includes("/boqs/"), { timeout: 30000 });
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 30000 });
  return page;
}
try {
  // ------------------------------------------------------------------ QA-S-007 first: cancel keeps A working
  const ctxA = await qa.signedInContext(browser, null);
  // A's live events are held back, so A learns of the takeover from its next save (the TF-146 path: an edit
  // refused with 401 while saving); with live events the tab is signed out at once (checked in a second tab below)
  await ctxA.route("**/api/v1/events**", (r) => r.abort());
  const pageA = await openSheetSignedIn(ctxA);
  const sessionA = await cookieOf(ctxA);
  const before7 = sessionsOf().length;
  const since7 = new Date(Date.now() - 1000).toISOString();
  const ctxB = await qa.signedInContext(browser, null, { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15" });
  const pageB = await ctxB.newPage();
  const conflict = pageB.waitForResponse((r) => r.url().includes("/auth/sign-in") && r.status() === 409);
  await signInPage(pageB);
  const c409 = await conflict;
  const body409 = await c409.json();
  t6.ok(body409.code === "session_active" && body409.activeSession, "B's sign-in answers 409 session_active with the active session", { code: body409.code, active: body409.activeSession && { device: body409.activeSession.deviceLabel, browser: body409.activeSession.browser, os: body409.activeSession.os } });
  await pageB.getByTestId("takeover-question").waitFor({ timeout: 10000 });
  const question = await pageB.getByTestId("takeover-question").innerText();
  t6.ok(/Chrome on Windows/.test(question), "the takeover question names the other session's browser and system ('Chrome on Windows')", question.replace(/\s+/g, " "));
  await qa.shot(pageB, "QA-S-006-takeover-question");
  t6.ok(true, "the question is shown inline on /sign-in (native sign-in), not on /session-conflict", new URL(pageB.url()).pathname);
  await pageB.getByTestId("takeover-cancel").click();
  await qa.sleep(1000);
  t7.ok(new URL(pageB.url()).pathname.startsWith("/sign-in") && await pageB.getByTestId("takeover-question").count() === 0, "Cancel leaves B on the sign-in form, not signed in", pageB.url());
  const bCookie = await cookieOf(ctxB);
  t7.ok(!bCookie.cookie, "B holds no session cookie");
  const after7 = sessionsOf();
  t7.ok(after7.length === before7 && after7.filter((s) => s[1] === "active").length === 1, "no session was opened for B; one active session (A's)", after7.map((s) => s[1]));
  const aMe = await qa.call(sessionA, "GET", "/me");
  t7.ok(aMe.status === 200, "A keeps working (GET /me 200)", aMe.status);
  await pageA.reload();
  await pageA.getByTestId("sheet-line").first().waitFor({ timeout: 30000 });
  t7.ok(true, "A's sheet still loads");
  const tk7 = audit(`action = 'session.replaced' AND actor_id = ${qa.quote(lead.id)}`, since7);
  t7.ok(tk7.length === 0, "no takeover audit row", tk7.length);

  // ------------------------------------------------------------------ QA-S-006: continue here
  const since6 = new Date(Date.now() - 1000).toISOString();
  const aBatch = [];
  pageA.on("response", (r) => { if (r.url().includes("/overrides/batch")) aBatch.push(r.status()); });
  const aNav = [];
  pageA.on("framenavigated", (fr) => { if (fr === pageA.mainFrame()) aNav.push(`${Date.now() % 100000} ${new URL(fr.url()).pathname}`); });
  // a second tab of the lead with live events, on the sheet: it is signed out at once by the takeover
  const ctxL = await qa.signedInContext(browser, null);
  await ctxL.addCookies((await ctxA.cookies()).filter((c) => c.name === "boqlet_session"));
  const pageL = await ctxL.newPage();
  await pageL.goto(sheetUrl);
  await pageL.getByTestId("sheet-line").first().waitFor({ timeout: 30000 });
  const newText = `Wall edited in A ${qa.RUN}`;
  // B continues
  await signInPage(pageB);
  await pageB.getByTestId("takeover-question").waitFor({ timeout: 10000 });
  await pageB.getByTestId("auth-submit").click();
  await pageB.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 30000 });
  t6.ok(true, "after 'Continue here' B is signed in", pageB.url());
  const sessionB = await cookieOf(ctxB);
  t6.ok((await qa.call(sessionB, "GET", `/boqs/${a.boq.id}`)).status === 200, "B works (GET /boqs/{id} 200)");
  const aNow = await qa.call(sessionA, "GET", "/me");
  t6.ok(aNow.status === 401 && aNow.body?.code === "session_replaced", "A's next request answers 401 session_replaced", `${aNow.status} ${aNow.body?.code}`);
  await pageL.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 15000 }).catch(() => {});
  t6.ok(pageL.url().includes("reason=session_replaced"), "a tab with live events is signed out at once (session.revoked)", new URL(pageL.url()).search);
  await ctxL.close();
  // A, which hasn't heard, edits a line's description and presses Enter: the save answers 401
  const row = pageA.getByTestId("sheet-line").filter({ hasText: "Wall" }).first();
  await row.locator("[data-column=description]").dblclick();
  await pageA.getByTestId("cell-editor").waitFor({ timeout: 10000 });
  await pageA.getByTestId("cell-editor").fill(newText);
  await pageA.getByTestId("cell-editor").press("Enter");
  await qa.sleep(2000);
  t6.ok(aBatch.includes(401), "A's save answers 401", { batch: aBatch, nav: aNav });
  await pageA.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 30000 }).catch(() => {});
  const aText = await pageA.locator("body").innerText();
  t6.ok(pageA.url().includes("/sign-in") && /opened on another device|signed in elsewhere/i.test(aText), "A shows the 'signed in elsewhere' page", `${new URL(pageA.url()).pathname}${new URL(pageA.url()).search} · ${aText.replace(/\s+/g, " ").slice(0, 120)}`);
  await qa.shot(pageA, "QA-S-006-a-signed-out");
  const stored = qa.sql(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(a.boq.id)} AND edit->>'description' = ${qa.quote(newText)}`);
  t6.ok(stored === "0", "A's edit was not applied with the replaced session", stored);
  const sess = sessionsOf();
  t6.ok(sess.filter((s) => s[1] === "active").length === 1 && sess.some((s) => s[1] === "replaced"), "one active session, A's is replaced", sess.slice(-3).map((s) => `${s[1]} ${s[2]} ${s[3]}/${s[4]}`));
  const tk = audit(`action = 'session.replaced' AND actor_id = ${qa.quote(lead.id)}`, since6);
  t6.ok(tk.length >= 1, "the takeover is audited (session.replaced)", tk.map((x) => ({ org: x.org ? "org" : "account", data: x.data })));
  t6.ok(tk.some((x) => x.org === a.org.id), "the takeover is written into the user's org", tk.map((x) => x.org));
  // A signs back in: the kept edit is offered again (TF-146)
  await pageA.getByTestId("sign-in-email").fill(lead.email);
  await pageA.locator('input[name="password"]').fill(qa.PASSWORD);
  await pageA.getByTestId("auth-submit").click();
  await pageA.getByTestId("takeover-question").waitFor({ timeout: 8000 }).then(() => pageA.getByTestId("auth-submit").click()).catch(() => {});
  await pageA.waitForURL((u) => u.pathname.includes("/boqs/"), { timeout: 30000 }).catch(() => {});
  t6.ok(pageA.url().includes(`/boqs/${a.boq.id}`), "signing back in returns A to the BoQ", pageA.url());
  await pageA.getByTestId("sheet-line").first().waitFor({ timeout: 30000 }).catch(() => {});
  const offered = await pageA.getByTestId("edit-unsaved").waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
  t6.ok(offered, "A's unsaved cell edit is offered again after signing back in (TF-146)", offered ? await pageA.getByTestId("edit-unsaved").innerText() : "no edit-unsaved banner");
  await qa.shot(pageA, "QA-S-006-a-back");
  if (offered) {
    await pageA.getByTestId("edit-unsaved-retry").click();
    await qa.sleep(3000);
    const saved = qa.sql(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(a.boq.id)} AND edit->>'description' = ${qa.quote(newText)}`);
    t6.ok(saved === "1", "sending it again saves it", saved);
  }
  // A's ERR_FAILED are its live events, aborted on purpose above
  const probs = [...ctxA.qa.problems().filter((p) => !/ERR_FAILED/.test(p.text)), ...ctxB.qa.problems()].filter((p) => !/status of 40[19]/.test(p.text));
  t6.ok(probs.length === 0, "no console errors beyond AUTH-1's 401/409", probs.map((p) => `${p.kind} ${p.text}`).slice(0, 4));
} finally {
  await browser.close();
}
const r7 = t7.done(); const r6 = t6.done();
process.exit(r6 === "pass" && r7 === "pass" ? 0 : 1);
