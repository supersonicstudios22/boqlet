// QA-S-176: the support inbox (read, mark handled, open again; open messages by default) and announcements (create
// one ending tomorrow, edit, dismissal count, delete), audited (D-57). The announcement runs for under a minute
// (every agent's app shows it) and is deleted at the end whatever happens.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { dropAdmin, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-176");
const since = new Date(Date.now() - 2000).toISOString();
const admin = await ownAdmin("176");
const text = `QA ADM 176 announcement ${qa.RUN}`;
try {
  const owner = await qa.person("adm-176-owner", "QA ADM 176 Ђорђе");
  const org = await qa.createOrg(owner, "QA ADM 1 support", "qa-adm-1");
  await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  const subject = `QA ADM 176 help ${qa.RUN}`;
  const sent = await qa.call(owner, "POST", "/support/messages", { subject, body: "Line one\nČačak — Ђурђевдан\n<script>alert(1)</script>", orgId: org.id, page: `/${org.slug}/projects` });
  t.ok(sent.status === 201 || sent.status === 202, "the owner sends a support message", sent.status);
  const msgId = sent.body?.id;
  const listed = await qa.call(admin, "GET", "/admin/support-messages");
  const m = (listed.body ?? []).find((x) => x.id === msgId);
  t.ok(m && m.orgId === org.id && m.orgName === org.name && m.sender?.email === owner.email && m.page === `/${org.slug}/projects` && !m.handledAt, "the inbox lists it open, with sender, org, plan and page", m && { org: m.orgName, plan: m.orgPlanId, page: m.page });
  t.ok((listed.body ?? []).every((x) => !x.handledAt), "the default list holds open messages only");
  const bad = await qa.call(admin, "GET", "/admin/support-messages?status=nonsense");
  t.ok(bad.status === 400, "an unknown status filter → 400", bad.status);

  const browser = await chromium.launch();
  let annId;
  try {
    const ctx = await qa.signedInContext(browser, admin);
    const page = await ctx.newPage();
    await open(page, "/admin/support");
    await page.getByTestId("admin-support").waitFor({ timeout: 20_000 });
    const row = page.getByTestId("support-row").filter({ hasText: subject });
    await row.click();
    await page.getByTestId("support-detail").waitFor({ timeout: 10_000 });
    const body = await page.getByTestId("support-body").innerText();
    t.ok(body.includes("<script>alert(1)</script>") && body.includes("Ђурђевдан"), "the message text shows as plain text (markup not run), Unicode intact");
    const reply = await page.getByTestId("support-reply").getAttribute("href");
    t.ok(reply?.startsWith(`mailto:${owner.email}`), "'Answer by email' is a mailto to the sender", reply?.slice(0, 80));
    await qa.shot(page, "QA-S-176-support");
    await page.getByTestId("support-toggle").click();
    await page.waitForTimeout(800);
    t.ok(qa.sql(`SELECT handled_at IS NOT NULL FROM support_messages WHERE id = ${qa.quote(msgId)}`) === "t", "Mark handled stores handled_at");
    await page.getByTestId("support-status").selectOption("handled");
    await page.getByTestId("support-row").filter({ hasText: subject }).first().click();
    await page.getByTestId("support-detail").waitFor({ timeout: 10_000 });
    t.ok(/Handled/i.test(await page.getByTestId("support-detail").innerText()), "the handled list shows it with who and when");
    await page.getByTestId("support-toggle").click();
    await page.waitForTimeout(800);
    t.ok(qa.sql(`SELECT handled_at IS NULL FROM support_messages WHERE id = ${qa.quote(msgId)}`) === "t", "Open again clears handled_at");
    await qa.call(admin, "PATCH", `/admin/support-messages/${msgId}`, { handled: true }); // leave it handled
    const unk = await qa.call(admin, "PATCH", `/admin/support-messages/01a00000-0000-7000-8000-000000000000`, { handled: true });
    t.ok(unk.status === 404, "an unknown message → 404", unk.status);

    // ---- announcements
    await open(page, "/admin/announcements");
    await page.getByTestId("admin-announcements").waitFor({ timeout: 20_000 });
    await page.getByTestId("announcement-new").click();
    const tomorrow = new Date(Date.now() + 86_400_000);
    const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    await page.getByTestId("announcement-text").fill(text);
    await page.getByTestId("announcement-link").fill("javascript:alert(1)");
    t.ok(await page.getByTestId("announcement-save").isDisabled(), "a javascript: link is refused in the form");
    await page.getByTestId("announcement-link").fill("/help");
    await page.getByTestId("announcement-level").selectOption("warning");
    await page.getByTestId("announcement-ends").fill(local(tomorrow));
    await page.getByTestId("announcement-save").click();
    await page.getByTestId("announcement-row").filter({ hasText: text }).waitFor({ timeout: 10_000 });
    annId = qa.sql(`SELECT id FROM announcements WHERE text = ${qa.quote(text)}`);
    t.ok(!!annId, "the announcement is created");
    const endsDb = qa.sql(`SELECT to_char(ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') FROM announcements WHERE id = ${qa.quote(annId)}`);
    t.ok(endsDb === new Date(Math.floor(tomorrow.getTime() / 60000) * 60000).toISOString().slice(0, 16), "it ends tomorrow at the minute typed (local time stored as UTC)", endsDb);
    // a signed-in person sees it and dismisses it
    const uctx = await qa.signedInContext(browser, owner);
    const up = await uctx.newPage();
    await open(up, `/${org.slug}`);
    await up.getByTestId("announcement").filter({ hasText: text }).waitFor({ timeout: 15_000 }).catch(() => {});
    t.ok((await up.getByTestId("announcement").filter({ hasText: text }).count()) === 1, "the owner sees the announcement in the app");
    await qa.shot(up, "QA-S-176-announcement-shown");
    await up.getByTestId("announcement").filter({ hasText: text }).getByTestId("announcement-dismiss").click();
    await up.waitForTimeout(800);
    await open(up, `/${org.slug}/projects`);
    t.ok((await up.getByTestId("announcement").filter({ hasText: text }).count()) === 0, "once dismissed it stays away on other pages");
    await uctx.close();
    // edit, dismissal count
    await open(page, "/admin/announcements");
    const arow = page.getByTestId("announcement-row").filter({ hasText: text });
    await arow.waitFor({ timeout: 10_000 });
    t.ok(/1/.test(await arow.innerText()) && /dismiss/i.test(await arow.innerText()), "the row counts one dismissal", (await arow.innerText()).replace(/\s+/g, " ").slice(0, 200));
    await arow.getByTestId("announcement-edit").click();
    await page.getByTestId("announcement-text").fill(`${text} edited`);
    await page.getByTestId("announcement-save").click();
    await page.getByTestId("announcement-row").filter({ hasText: `${text} edited` }).waitFor({ timeout: 10_000 }).catch(() => {});
    t.ok(qa.sql(`SELECT text FROM announcements WHERE id = ${qa.quote(annId)}`) === `${text} edited`, "the edit is saved");
    await qa.shot(page, "QA-S-176-announcements");
    // API bounds
    const base = { text: "x", level: "info", startsAt: new Date().toISOString(), endsAt: tomorrow.toISOString() };
    for (const [b, what] of [[{ text: "x".repeat(501) }, "a 501-character text"], [{ text: "" }, "an empty text"], [{ endsAt: new Date(Date.now() - 1000).toISOString() }, "an end before the start"], [{ level: "urgent" }, "level 'urgent'"], [{ link: "javascript:alert(1)" }, "a javascript: link"], [{ link: "help" }, "a relative link without /"]]) {
      const r = await qa.call(admin, "POST", "/admin/announcements", { ...base, ...b });
      t.ok(r.status === 400, `an announcement with ${what} → 400`, r.status);
      if (r.status === 201) await qa.call(admin, "DELETE", `/admin/announcements/${r.body.id}`);
    }
    // delete
    await page.getByTestId("announcement-row").filter({ hasText: `${text} edited` }).getByTestId("announcement-delete").click();
    await page.getByTestId("announcement-delete-confirm").click();
    await page.waitForTimeout(800);
    t.ok(qa.sql(`SELECT count(*) FROM announcements WHERE id = ${qa.quote(annId)}`) === "0", "the announcement is deleted");
    const pub = await qa.call(owner, "GET", "/announcements");
    t.ok(!(pub.body ?? []).some((a) => a.id === annId), "it no longer reaches anyone");
    const problems = realProblems(ctx);
    t.ok(problems.length === 0, "no console errors or 5xx in the console", problems.slice(0, 3));
    await ctx.close();
  } finally {
    await browser.close();
    if (annId) await qa.call(admin, "DELETE", `/admin/announcements/${annId}`);
  }
  const acts = qa.rows(`SELECT action, coalesce(data::text,'') FROM audit_events WHERE created_at >= ${qa.quote(since)} AND actor_id = ${qa.quote(admin.id)} AND (action LIKE 'admin.support%' OR action LIKE 'admin.announcement%') ORDER BY created_at`);
  const names = acts.map((r) => r[0]);
  for (const a of ["admin.support_listed", "admin.support_handled", "admin.support_reopened", "admin.announcements_listed", "admin.announcement_created", "admin.announcement_updated", "admin.announcement_deleted"]) t.ok(names.includes(a), `${a} audited`);
  t.ok(!acts.some((r) => r[1].includes(text) || r[1].includes("Ђурђевдан")), "the audit holds no message or announcement text (D-57)");
} finally {
  qa.sql(`DELETE FROM announcements WHERE text LIKE ${qa.quote(`QA ADM 176 announcement ${qa.RUN}%`)}`);
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
