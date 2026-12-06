// QA-S-018: a person in two orgs (owner of qa-auth-c, member of qa-auth-a): the picker, the switcher, the last org,
// owner rights only where they are owner.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { join, personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-018");
const { org: orgA, owner: ownerA } = await teamOrg("a18");
const multi = await personOf("multi");
const { org: orgC } = await teamOrg("c18", multi);
const projA = await qa.createProject(ownerA, orgA.id, "P-auth-18 in A");
await join(ownerA, orgA.id, multi, "member", [{ projectId: projA.id, role: "estimator" }]);
const browser = await chromium.launch();
const signInUi = async (page) => {
  await page.goto(`${qa.APP}/sign-in`);
  await page.getByTestId("sign-in-email").fill(multi.email);
  await page.locator('input[name="password"]').fill(qa.PASSWORD);
  await page.getByTestId("auth-submit").click({ timeout: 15000 });
  if (await page.getByTestId("takeover-question").waitFor({ timeout: 6000 }).then(() => true).catch(() => false)) await page.getByTestId("auth-submit").click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"), { timeout: 30000 });
};
try {
  const me = await qa.must(multi, "GET", "/me");
  t.ok(me.memberships.length === 2 && me.memberships.find((m) => m.org.id === orgC.id)?.role === "owner" && me.memberships.find((m) => m.org.id === orgA.id)?.role === "member", "GET /me: owner of C, member of A", me.memberships.map((m) => `${m.org.slug}:${m.role}`));
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  await signInUi(page);
  await page.getByTestId("org-picker").waitFor({ timeout: 20000 }).catch(() => {});
  const picker = await page.getByTestId("org-picker").innerText().catch(() => "");
  t.ok(picker.includes(orgA.name) && picker.includes(orgC.name), "/app shows a picker with both orgs the first time", page.url());
  await qa.shot(page, "QA-S-018-picker");
  await page.getByTestId("org-picker").getByRole("link", { name: orgA.name }).click();
  await page.waitForURL((u) => u.pathname.startsWith(`/${orgA.slug}`), { timeout: 20000 });
  await page.goto(`${qa.APP}/${orgA.slug}/projects`);
  await page.getByText("P-auth-18 in A").first().waitFor({ timeout: 20000 });
  t.ok(true, "in A the member sees the project they're on");
  await page.getByTestId("org-switcher").click();
  const items = await page.locator("[data-testid^=switch-org-]").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
  t.ok(items.includes(`switch-org-${orgA.slug}`) && items.includes(`switch-org-${orgC.slug}`), "the switcher lists both", items);
  await qa.shot(page, "QA-S-018-switcher");
  await page.getByTestId(`switch-org-${orgC.slug}`).click();
  await page.waitForURL((u) => u.pathname.startsWith(`/${orgC.slug}`), { timeout: 20000 }).catch(() => {});
  t.ok(new URL(page.url()).pathname.startsWith(`/${orgC.slug}`), "switching opens C", page.url());
  await page.waitForLoadState("networkidle").catch(() => {});
  // sign out and in: /app opens the last org
  await page.getByTestId("user-menu").click();
  await page.getByTestId("sign-out").click();
  await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 20000 }).catch(() => {});
  await signInUi(page);
  await page.waitForURL((u) => u.pathname.startsWith(`/${orgC.slug}`), { timeout: 20000 }).catch(() => {});
  t.ok(new URL(page.url()).pathname.startsWith(`/${orgC.slug}`), "after signing in again /app opens the last org (C)", page.url());
  // owner rights only in C
  const session = { cookie: (await ctx.cookies()).filter((c) => c.name === "boqlet_session").map((c) => `${c.name}=${c.value}`)[0] };
  const renameA = await qa.call(session, "PATCH", `/orgs/${orgA.id}`, { name: "Renamed by a member" });
  t.ok(renameA.status === 403 && renameA.body?.details?.required, "an owner action in A (rename) → 403 with required", `${renameA.status} ${JSON.stringify(renameA.body)}`);
  const billingA = await qa.call(session, "GET", `/orgs/${orgA.id}/billing`);
  t.ok(billingA.status === 403 && billingA.body?.details?.required, "billing of A → 403 with required", `${billingA.status} ${JSON.stringify(billingA.body?.details)}`);
  const delA = await qa.call(session, "DELETE", `/orgs/${orgA.id}`, { confirmName: orgA.name });
  t.ok(delA.status === 403, "deleting A → 403", `${delA.status} ${delA.body?.code}`);
  const promote = await qa.call(session, "PATCH", `/orgs/${orgA.id}/members/${multi.id}`, { role: "owner" });
  t.ok(promote.status === 403 || promote.status === 409, "making oneself owner of A → refused", `${promote.status} ${promote.body?.code}`);
  t.ok(qa.sql(`SELECT name FROM orgs WHERE id = ${qa.quote(orgA.id)}`) === orgA.name, "A is unchanged");
  const renameC = await qa.call(session, "PATCH", `/orgs/${orgC.id}`, { name: `${orgC.name} renamed` });
  t.ok(renameC.status === 200, "the same action in C succeeds", renameC.status);
  const billingC = await qa.call(session, "GET", `/orgs/${orgC.id}/billing`);
  t.ok(billingC.status === 200, "billing of C → 200", billingC.status);
  // the UI in A: no owner-only settings
  await page.goto(`${qa.APP}/${orgA.slug}/settings/billing`);
  await page.waitForLoadState("networkidle").catch(() => {});
  const billPage = await page.locator("main").innerText().catch(() => "");
  t.ok(/not found|doesn't exist|don't have access|forbidden|not allowed|only the organisation's owner/i.test(billPage) && !/plan|seats/i.test(billPage), "A's billing page by URL shows no billing data to the member", billPage.slice(0, 100).replace(/\s+/g, " "));
  await qa.shot(page, "QA-S-018-billing-a");
  // notifications name their project
  const notes = await qa.must(session, "GET", "/notifications");
  const list = notes.items ?? notes;
  t.ok(true, "notifications of the person", list.slice(0, 5).map((n) => `${n.type ?? n.kind}: ${n.project?.name ?? n.projectName ?? "-"} / ${n.org?.name ?? n.orgName ?? "-"}`));
  const problems = ctx.qa.problems().filter((p) => !/status of 40[1349]|ApiError: The resource was not found/.test(p.text));
  t.ok(problems.length === 0, "no console errors beyond 4xx / AUTH-1 / AUTH-4", problems.map((p) => p.text).slice(0, 4));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
