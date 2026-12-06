// QA-S-009 (BUG-113): a manual line saved after the session has expired. The session's last_seen_at is moved back
// 13 h (SQL) while "Add line" is open and filled in; Save answers 401, the app sends the person to sign in and back
// to the BoQ, and offers the line again like an edit (TF-146); "Save again" adds it.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-009-manual");
const { a } = await shared();
const lead = a.lead;
const sheetPath = `/${a.org.slug}/projects/${a.project.id}/boqs/${a.boq.id}`;
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, null);
  // the tab's live events are held back, so it learns of the expiry from its next request (the TF-146 path)
  await ctx.route("**/api/v1/events**", (r) => r.abort());
  const page = await ctx.newPage();
  const saves = [];
  page.on("response", (r) => { if (r.request().method() === "POST" && /\/manual-items$/.test(new URL(r.url()).pathname)) saves.push(r.status()); });
  const signIn = async () => {
    await page.getByTestId("sign-in-email").fill(lead.email);
    await page.locator('input[name="password"]').fill(qa.PASSWORD);
    await page.getByTestId("auth-submit").click();
    if (await page.getByTestId("takeover-question").waitFor({ timeout: 6000 }).then(() => true).catch(() => false)) await page.getByTestId("auth-submit").click();
    await page.waitForURL((u) => u.pathname.includes("/boqs/"), { timeout: 30000 }).catch(() => {});
  };
  await page.goto(`${qa.APP}/sign-in?returnTo=${encodeURIComponent(sheetPath)}`);
  await signIn();
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 30000 });
  const sid = qa.sql(`SELECT id FROM sessions WHERE user_id = ${qa.quote(lead.id)} AND status = 'active'`);

  const text = `Site fence after idle ${qa.RUN}`;
  await page.getByTestId("add-line").click();
  await page.getByTestId("manual-line-dialog").waitFor();
  await page.getByTestId("manual-description").fill(text);
  await page.getByTestId("manual-quantity").fill("40");
  // expired with the dialog filled in: the Save is the tab's next request (any other would sign it out first)
  qa.sql(`UPDATE sessions SET last_seen_at = now() - interval '13 hours' WHERE id = ${qa.quote(sid)}`);
  await page.getByTestId("manual-save").click();
  await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 20000 }).catch(() => {});
  t.ok(saves.includes(401), "the manual line's request answers 401", saves);
  t.ok(new URL(page.url()).pathname.startsWith("/sign-in"), "the app sends the person to sign in", page.url());
  await page.waitForLoadState("networkidle").catch(() => {});
  const kept = await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith("boqlet-kept-edits")).map((k) => `${k}=${sessionStorage.getItem(k).length}`));
  t.ok(kept.length === 1, "the refused manual line is kept in the tab while signed out", kept);
  await signIn();
  t.ok(page.url().includes(sheetPath), "signing in returns to the BoQ", page.url());
  const offered = await page.getByTestId("edit-unsaved").waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  t.ok(offered, "the refused manual line is offered again (TF-146)", offered ? await page.getByTestId("edit-unsaved").innerText() : "none");
  if (offered) {
    await page.getByTestId("edit-unsaved-retry").click();
    await qa.sleep(3000);
  }
  const who = await qa.signIn(lead.email);
  const stored = (await qa.must(who, "GET", `/boqs/${a.boq.id}/manual-items`)).filter((m) => m.item.description === text);
  t.ok(stored.length === 1 && stored[0].item.quantity === 40, "\"Save again\" adds the line, once", stored.map((m) => m.item));
  for (const m of stored) await qa.call(who, "DELETE", `/manual-items/${m.id}`);
  const problems = ctx.qa.problems().filter((p) => !/status of 40[19]|ERR_FAILED/.test(p.text));
  t.ok(problems.length === 0, "no console errors beyond the 401", problems.map((p) => p.text).slice(0, 4));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
