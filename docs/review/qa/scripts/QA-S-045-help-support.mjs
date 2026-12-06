// QA-S-045 · Help, support contact and support message (review D-11, G-023, D-57). Changes the platform's support
// email (global) and puts the value it found back. Uses its own platform admin account (not the shared one), so the
// other agents' admin session isn't taken over by the admin console in the browser.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-045");
const admin = await qa.person("qa-org-supadm", "QA Support Admin");
qa.sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${qa.quote(admin.id)}`);
const { owner, org: o } = await org.orgOn("qa-org-help", "team");
const member = await org.member(owner, o.id, "qa-org-help-m", "member");
const original = (await qa.must(admin, "GET", "/admin/settings")).supportEmail ?? null;
const address = qa.email("qa-org-support");
const browser = await chromium.launch();
const pages = ["/help", "/help/measuring", "/help/contact"];
try {
  // 1. No support email.
  if (original !== null) await qa.must(admin, "PUT", "/admin/settings", { supportEmail: "", reason: "QA-S-045 unset" });
  const unset = (await qa.must(member, "GET", "/support")).email;
  t.ok(unset === null, "GET /support answers no address", unset);
  const ctx = await qa.signedInContext(browser, member);
  for (const route of pages) {
    const p = await org.open(ctx, route);
    await p.waitForTimeout(1000);
    const text = await p.locator("body").innerText();
    // The contact page itself is the way to the boqlet team: its form, no address line.
    const ok = route === "/help/contact"
      ? /Write to the people who run boqlet/.test(text) && (await p.getByTestId("help-contact-send").count()) === 1
      : /Ask the boqlet team/i.test(text);
    t.ok(ok && !text.includes("null") && !text.includes("undefined"), `${route} says to ask the boqlet team (the contact page: its form)`, text.match(/Need help\?[^\n]*|Write to the people[^\n]*/)?.[0]);
    await qa.shot(p, `QA-S-045-unset${route.replaceAll("/", "-")}`);
    await p.close();
  }
  // 2. The admin sets it.
  const set = await qa.call(admin, "PUT", "/admin/settings", { supportEmail: address, reason: "QA-S-045" });
  t.ok(set.status === 200, "the admin sets the support email", set.status);
  const badSet = await qa.call(admin, "PUT", "/admin/settings", { supportEmail: "not an address", reason: "QA-S-045" });
  t.ok(badSet.status === 400, "an invalid support address is refused", badSet.status);
  const byMember = await qa.call(member, "PUT", "/admin/settings", { supportEmail: "x@example.test", reason: "no" });
  t.ok(byMember.status === 403 || byMember.status === 404, "a member may not change platform settings (admin routes answer 404 to others, BR-57)", byMember.status);
  for (const route of pages) {
    const p = await org.open(ctx, route);
    await p.waitForTimeout(1000);
    const text = await p.locator("body").innerText();
    t.ok(text.includes(address), `${route} shows the address`);
    await p.close();
  }
  // 3. Send a message from /help/contact.
  const p = await org.open(ctx, "/help/contact");
  const subject = `QA support ${qa.RUN} – Čačak`;
  await p.getByTestId("help-contact-subject").fill(subject);
  await p.getByTestId("help-contact-message").fill("Line one\nLine two: ćčžšđ <b>not bold</b>");
  await p.getByTestId("help-contact-send").click();
  const sent = await p.getByTestId("help-contact-sent").waitFor({ timeout: 10_000 }).then(() => true, () => false);
  t.ok(sent, "the form confirms it was sent");
  await qa.shot(p, "QA-S-045-sent");
  const mail = await qa.waitMail(address, new RegExp(qa.RUN), 60_000).catch(() => null);
  t.ok(mail, "the support address gets a copy", mail?.subject);
  t.ok(mail && mail.body.includes(member.email) && mail.body.includes(o.name), "the copy names the sender and the org", mail?.body.slice(0, 300));
  const empty = await qa.call(member, "POST", "/support/messages", { subject: "", body: "x" });
  t.ok(empty.status === 400, "an empty subject answers 400", empty.status);
  const long = await qa.call(member, "POST", "/support/messages", { subject: "x", body: "y".repeat(5001) });
  t.ok(long.status === 400, "a 5,001-character message answers 400", long.status);
  const otherOrg = await qa.call(member, "POST", "/support/messages", { subject: "x", body: "y", orgId: "01a20000-0000-7000-8000-000000000000" });
  t.ok(otherOrg.status === 404 || otherOrg.status === 400, "an org the sender isn't in is refused", otherOrg.status);
  // Five per hour (the refused attempts above count too): send until refused.
  let n = 0, refused;
  for (let i = 0; i < 6; i++) {
    const r = await qa.call(member, "POST", "/support/messages", { subject: `burst ${i}`, body: "z" });
    if (r.status === 201) n++; else { refused = r.status; break; }
  }
  t.ok(refused === 429, "the support form is limited per hour (429)", { sentMore: n, refused });
  // 4. The admin's support inbox: list, mark handled, reopen.
  const actx = await qa.signedInContext(browser, admin);
  const ap = await org.open(actx, "/admin/support");
  await ap.getByTestId("support-list").waitFor({ timeout: 15_000 });
  const row = ap.getByTestId("support-row").filter({ hasText: subject });
  t.ok(await row.count() === 1, "the inbox lists the message");
  await row.click();
  await ap.getByTestId("support-detail").waitFor();
  const detail = await ap.getByTestId("support-detail").innerText();
  t.ok(detail.includes(member.email) && detail.includes(o.name) && detail.includes("<b>not bold</b>"), "the detail shows sender, org and the text as typed (not rendered)", detail.replace(/\s+/g, " ").slice(0, 200));
  await ap.getByTestId("support-toggle").click();
  await ap.waitForTimeout(1000);
  const list = await qa.must(admin, "GET", "/admin/support-messages?status=handled");
  const mine = (list.items ?? list).find((m) => m.subject === subject);
  t.ok(mine?.handled === true || mine?.handledAt, "mark handled", mine && { handled: mine.handled, at: mine.handledAt });
  await qa.shot(ap, "QA-S-045-inbox");
  const reopen = await qa.call(admin, "PATCH", `/admin/support-messages/${mine?.id}`, { handled: false });
  t.ok(reopen.status === 200 && !reopen.body?.handled && !reopen.body?.handledAt, "reopen", { status: reopen.status, body: reopen.body });
  const memberInbox = await qa.call(member, "GET", "/admin/support-messages");
  t.ok(memberInbox.status === 403 || memberInbox.status === 404, "a member may not read the support inbox", memberInbox.status);
  t.ok(org.problems(ctx).length === 0 && org.problems(actx).length === 0, "no console errors", [...org.problems(ctx), ...org.problems(actx)]);
} finally {
  await qa.call(admin, "PUT", "/admin/settings", { supportEmail: original ?? "", reason: "QA-S-045 restore" });
  const back = (await qa.must(admin, "GET", "/admin/settings")).supportEmail ?? null;
  t.ok(back === original, "the support email is put back", { original, back });
  qa.sql(`UPDATE users SET platform_role = NULL WHERE id = ${qa.quote(admin.id)}`);
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
