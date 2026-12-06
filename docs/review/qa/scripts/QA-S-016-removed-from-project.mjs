// QA-S-016: an estimator removed from the project mid-session: the edit is refused (404) and not applied, the
// reload shows not-found, GET /boqs/{id} is 404, the project's live events stop reaching them, the removal is audited.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { audit, join, personOf, shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-016");
const { a } = await shared();
const est = await personOf("est16");
await join(a.owner, a.org.id, est, "member", [{ projectId: a.project.id, role: "estimator" }]);
const sheetPath = `/${a.org.slug}/projects/${a.project.id}/boqs/${a.boq.id}`;
// a raw live-events stream of the estimator
const events = [];
const ac = new AbortController();
(async () => {
  try {
    const res = await fetch(`${qa.API}/events`, { headers: { Cookie: est.cookie, Accept: "text/event-stream", Origin: qa.APP }, signal: ac.signal });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    for (;;) { const { value, done } = await reader.read(); if (done) break; events.push(dec.decode(value)); }
  } catch { /* aborted */ }
})();
const browser = await chromium.launch();
const since = new Date(Date.now() - 1000).toISOString();
try {
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}${sheetPath}`); // no cookie yet: through the sign-in page below
  await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 20000 });
  await page.getByTestId("sign-in-email").fill(est.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click();
  if (await page.getByTestId("takeover-question").waitFor({ timeout: 6000 }).then(() => true).catch(() => false)) await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => u.pathname.includes("/boqs/"), { timeout: 30000 });
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 30000 });
  t.ok(await page.getByTestId("sheet").getAttribute("data-editable") === "true", "the estimator's sheet is editable");
  // the raw stream used the API session made by personOf; the page sign-in took it over, so re-open with the page's cookie
  ac.abort();
  const cookie = (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0];
  const ac2 = new AbortController();
  (async () => {
    try {
      const res = await fetch(`${qa.API}/events`, { headers: { Cookie: cookie, Accept: "text/event-stream", Origin: qa.APP }, signal: ac2.signal });
      const reader = res.body.getReader(); const dec = new TextDecoder();
      for (;;) { const { value, done } = await reader.read(); if (done) break; events.push(dec.decode(value)); }
    } catch { /* aborted */ }
  })();
  await qa.sleep(1500);
  // baseline: a change in the project reaches the estimator's stream
  const mark1 = `B-auth renamed ${qa.RUN} one`;
  await qa.must(a.lead, "PATCH", `/boqs/${a.boq.id}`, { name: mark1 });
  await qa.sleep(4000);
  const before = events.join("");
  t.ok(before.includes(a.project.id) || before.includes(a.boq.id), "before removal the project's events reach the estimator", before.slice(-200).replace(/\s+/g, " "));
  // 1. the lead removes the estimator (project settings, UI)
  const lctx = await qa.signedInContext(browser, a.lead);
  const lp = await lctx.newPage();
  await lp.goto(`${qa.APP}/${a.org.slug}/projects/${a.project.id}/settings`);
  const row = lp.getByTestId(`project-member-${est.email}`);
  await row.waitFor({ timeout: 20000 });
  await row.getByRole("button", { name: /remove/i }).click();
  await lp.getByTestId("project-member-remove-confirm").click(); // BUG-014: removing asks first
  await row.waitFor({ state: "detached", timeout: 15000 }).catch(() => {});
  t.ok(await lp.getByTestId(`project-member-${est.email}`).count() === 0, "the lead removes the estimator on project settings");
  await lctx.close();
  const cut = events.join("").length;
  // 2. the estimator edits a line in the open sheet
  const batch = [];
  page.on("response", (r) => { if (r.url().includes("/overrides/batch")) batch.push(r.status()); });
  const text = `Edited after removal ${qa.RUN}`;
  const line = page.getByTestId("sheet-line").filter({ hasText: "Wall" }).first();
  await line.locator("[data-column=description]").dblclick();
  await page.getByTestId("cell-editor").waitFor({ timeout: 10000 }).catch(() => {});
  if (await page.getByTestId("cell-editor").count()) {
    await page.getByTestId("cell-editor").fill(text);
    await page.getByTestId("cell-editor").press("Enter");
  }
  await qa.sleep(2500);
  t.ok(batch.length > 0 && batch.every((s) => s === 404), "the edit is refused with 404", batch);
  t.ok(qa.sql(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(a.boq.id)} AND edit->>'description' = ${qa.quote(text)}`) === "0", "the edit is not applied");
  const msg = await page.locator("body").innerText();
  t.ok(true, "what the sheet says after the refused edit", msg.replace(/\s+/g, " ").slice(0, 160));
  await qa.shot(page, "QA-S-016-refused-edit");
  await page.reload();
  await page.waitForLoadState("networkidle").catch(() => {});
  const nf = await page.locator("body").innerText();
  t.ok(/not found/i.test(nf) && !nf.includes("Wall,"), "the reload shows not-found", nf.slice(0, 80).replace(/\s+/g, " "));
  await qa.shot(page, "QA-S-016-reload");
  const g = await qa.call({ cookie }, "GET", `/boqs/${a.boq.id}`);
  t.ok(g.status === 404, "GET /boqs/{id} → 404", g.status);
  // 3. the project's later events don't reach the estimator
  await qa.must(a.lead, "PATCH", `/boqs/${a.boq.id}`, { name: `B-auth renamed ${qa.RUN} two` });
  await qa.sleep(4000);
  const after = events.join("").slice(cut);
  t.ok(!after.includes(a.boq.id) && !after.includes(a.project.id), "after removal the project's events no longer reach the estimator", after.replace(/\s+/g, " ").slice(0, 200));
  ac2.abort();
  await qa.must(a.lead, "PATCH", `/boqs/${a.boq.id}`, { name: "B-auth" });
  // 4. audited
  const rows = audit(`project_id = ${qa.quote(a.project.id)} AND action LIKE '%member%'`, since);
  t.ok(rows.some((r) => /removed/.test(r.action) && r.actor === a.lead.id), "the removal is audited", rows.map((r) => r.action));
  const problems = ctx.qa.problems().filter((p) => !/status of 40[1349]|ApiError: The resource was not found/.test(p.text));
  t.ok(problems.length === 0, "no console errors beyond 4xx / AUTH-4", problems.map((p) => p.text).slice(0, 3));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
