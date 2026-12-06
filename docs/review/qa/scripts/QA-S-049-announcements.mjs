// QA-S-049 · Announcements reach everyone and can be dismissed (review D-57). Uses its own platform admin account for
// the admin console (the shared admin's session isn't taken over); deletes every announcement it makes.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-049");
const admin = await qa.person("qa-org-annadm", "QA Announcements Admin");
qa.sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${qa.quote(admin.id)}`);
const { owner, org: o } = await org.orgOn("qa-org-ann", "team");
const member = await org.member(owner, o.id, "qa-org-ann-m", "member");
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const made = [];
const browser = await chromium.launch();
try {
  // 1. From now to tomorrow; plus a second one to delete later.
  const textA = `QA-S-049 ${qa.RUN} – održavanje u ponoć`;
  const a = await qa.call(admin, "POST", "/admin/announcements", { text: textA, level: "warning", link: "/help", startsAt: iso(now - 60_000), endsAt: iso(now + 86_400_000) });
  t.ok(a.status === 201, "1. the admin creates an announcement from now to tomorrow", { status: a.status, code: a.body?.code });
  made.push(a.body.id);
  const b = await qa.call(admin, "POST", "/admin/announcements", { text: `QA-S-049 ${qa.RUN} second`, level: "info", link: null, startsAt: iso(now - 60_000), endsAt: iso(now + 86_400_000) });
  made.push(b.body.id);
  const bad = await qa.call(admin, "POST", "/admin/announcements", { text: "x", level: "info", startsAt: iso(now + 86_400_000), endsAt: iso(now) });
  t.ok(bad.status === 400, "an end before the start is refused", bad.status);
  const badLink = await qa.call(admin, "POST", "/admin/announcements", { text: "x", level: "info", link: "javascript:alert(1)", startsAt: iso(now), endsAt: iso(now + 1000_000) });
  t.ok(badLink.status === 400, "a javascript: link is refused", badLink.status);
  if (badLink.status === 201) made.push(badLink.body.id);
  const long = await qa.call(admin, "POST", "/admin/announcements", { text: "x".repeat(501), level: "info", startsAt: iso(now), endsAt: iso(now + 1000_000) });
  t.ok(long.status === 400, "a 501-character text is refused", long.status);
  if (long.status === 201) made.push(long.body.id);
  const byMember = await qa.call(member, "POST", "/admin/announcements", { text: "x", level: "info", startsAt: iso(now), endsAt: iso(now + 1000) });
  t.ok(byMember.status === 403 || byMember.status === 404, "a member may not create one", byMember.status);

  // 2. The member sees the banner on every page; dismisses it; another device.
  const ctx = await qa.signedInContext(browser, member);
  const routes = [`/${o.slug}`, `/${o.slug}/projects`, "/account", "/help", "/notifications"];
  for (const r of routes) {
    const p = await org.open(ctx, r);
    const banner = p.getByTestId("announcement").filter({ hasText: textA });
    const shown = await banner.waitFor({ timeout: 10_000 }).then(() => true, () => false);
    t.ok(shown, `the banner shows on ${r}`);
    if (r === `/${o.slug}`) await qa.shot(p, "QA-S-049-banner");
    await p.close();
  }
  const p = await org.open(ctx, `/${o.slug}`);
  const banner = p.getByTestId("announcement").filter({ hasText: textA });
  await banner.waitFor();
  t.ok((await banner.getAttribute("data-level")) === "warning" && (await banner.getByRole("link", { name: "More" }).getAttribute("href")) === "/help", "level and link shown");
  await banner.getByTestId("announcement-dismiss").click();
  await banner.waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
  t.ok(await p.getByTestId("announcement").filter({ hasText: textA }).count() === 0, "dismiss hides it");
  await p.reload({ waitUntil: "load" });
  await p.waitForTimeout(2000);
  t.ok(await p.getByTestId("announcement").filter({ hasText: textA }).count() === 0, "it stays hidden after a reload");
  t.ok(await p.getByTestId("announcement").filter({ hasText: `QA-S-049 ${qa.RUN} second` }).count() === 1, "the other announcement still shows");
  const device2 = await qa.signedInContext(browser, member);
  const d2 = await org.open(device2, `/${o.slug}`);
  await d2.waitForTimeout(2500);
  t.ok(await d2.getByTestId("announcement").filter({ hasText: textA }).count() === 0, "another device doesn't show it either (per person)");
  await device2.close();
  const ownerCtx = await qa.signedInContext(browser, owner);
  const op = await org.open(ownerCtx, `/${o.slug}`);
  t.ok(await op.getByTestId("announcement").filter({ hasText: textA }).waitFor({ timeout: 10_000 }).then(() => true, () => false), "someone else still sees it");

  // 3. The admin edits it: it doesn't come back to those who dismissed it.
  const textA2 = `${textA} (izmenjeno)`;
  const ed = await qa.call(admin, "PUT", `/admin/announcements/${a.body.id}`, { text: textA2, level: "critical", link: "/help", startsAt: iso(now - 60_000), endsAt: iso(now + 86_400_000) });
  t.ok(ed.status === 200, "the admin edits it", ed.status);
  const mine = await qa.must(member, "GET", "/announcements");
  t.ok(!mine.some((x) => x.id === a.body.id), "an edited announcement doesn't come back to those who dismissed it");
  await op.reload({ waitUntil: "load" });
  const crit = op.getByTestId("announcement").filter({ hasText: textA2 });
  t.ok(await crit.waitFor({ timeout: 10_000 }).then(() => true, () => false) && (await crit.getAttribute("role")) === "alert", "the owner sees the edit, critical as an alert");
  // The admin list counts the dismissal.
  const list = await qa.must(admin, "GET", "/admin/announcements");
  t.ok(list.find((x) => x.id === a.body.id)?.dismissals === 1, "the admin list counts 1 dismissal", list.find((x) => x.id === a.body.id)?.dismissals);
  const actx = await qa.signedInContext(browser, admin);
  const ap = await org.open(actx, "/admin/announcements");
  await ap.waitForTimeout(1500);
  t.ok((await ap.locator("main").innerText()).includes("1 person dismissed it"), "the admin page says 1 person dismissed it");
  await qa.shot(ap, "QA-S-049-admin");
  // End it now: gone for everyone; still in the admin list.
  const end = await qa.call(admin, "PUT", `/admin/announcements/${a.body.id}`, { text: textA2, level: "critical", link: "/help", startsAt: iso(now - 60_000), endsAt: iso(Date.now() - 1000) });
  t.ok(end.status === 200, "the admin ends it", { status: end.status, code: end.body?.code });
  t.ok(!(await qa.must(owner, "GET", "/announcements")).some((x) => x.id === a.body.id), "an ended announcement no longer reaches anyone");
  t.ok((await qa.must(admin, "GET", "/admin/announcements")).some((x) => x.id === a.body.id), "and stays in the admin list");
  // Delete the other.
  const del = await qa.call(admin, "DELETE", `/admin/announcements/${b.body.id}`);
  t.ok(del.status === 204, "the admin deletes another", del.status);
  t.ok(!(await qa.must(member, "GET", "/announcements")).some((x) => x.id === b.body.id), "a deleted one is gone");
  const dismissGone = await qa.call(member, "POST", `/announcements/${b.body.id}/dismiss`);
  t.ok(dismissGone.status === 404 || dismissGone.status === 204, "dismissing a deleted announcement answers 404 (or is harmless)", dismissGone.status);
  t.ok(org.problems(ctx).length === 0 && org.problems(ownerCtx).length === 0, "no console errors", [...org.problems(ctx), ...org.problems(ownerCtx)]);
} finally {
  for (const id of made) await qa.call(admin, "DELETE", `/admin/announcements/${id}`);
  const left = (await qa.must(admin, "GET", "/admin/announcements")).filter((x) => x.text.includes(qa.RUN));
  t.ok(left.length === 0, "every announcement this script made is removed", left.length);
  qa.sql(`UPDATE users SET platform_role = NULL WHERE id = ${qa.quote(admin.id)}`);
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
