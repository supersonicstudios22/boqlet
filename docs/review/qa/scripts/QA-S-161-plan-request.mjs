// QA-S-161 · Request a plan; the operator closes or applies it (stub provider, manual billing, review D-19, E-25).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-161");
const owner = await qa.person("qa-plan-req-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Request ${qa.RUN}`, "qa-plan-free");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
const support = (await qa.adminCall("GET", "/admin/settings")).body.supportEmail;
const ret = `${qa.APP}/${org.slug}/settings/billing`;

// API edges first
const tooLong = await qa.call(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "professional", returnUrl: ret, message: "x".repeat(2001) });
t.ok(tooLong.status === 400, "a message of 2,001 characters: 400", { status: tooLong.status, code: tooLong.body?.code });
const current = await qa.call(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "free", returnUrl: ret });
t.ok(current.status === 409 && current.body?.code === "plan_current", "asking for the current plan: 409 plan_current", current.body);
const unknown = await qa.call(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "no-such-plan", returnUrl: ret });
t.ok(unknown.status === 404, "an unknown plan: 404", unknown.status);
const offsite = await qa.call(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "team", returnUrl: "https://evil.example/x" });
t.ok(offsite.status === 400 || offsite.status === 200, "an off-site returnUrl is refused or ignored (the stub redirects nowhere)", { status: offsite.status, code: offsite.body?.code });
if (offsite.status === 200) t.ok(!offsite.body?.url, "no redirect URL is answered for it", offsite.body);

// 1. UI: Request this plan (Professional) with a 2,000-character message.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await open(ctx, `/${org.slug}/settings/billing`);
const card = page.locator("[data-testid=plan-card][data-plan=professional]");
await card.getByTestId("choose-plan").click();
const dialog = page.getByTestId("request-plan-dialog");
await dialog.waitFor({ timeout: 10_000 });
const msg = `Need it for 4 people. ${"ž".repeat(1978)}`;
await dialog.getByTestId("request-plan-message").fill(msg + "EXTRA");
const typed = await dialog.getByTestId("request-plan-message").inputValue();
t.ok(typed.length === 2000, "the message box takes at most 2,000 characters", typed.length);
await qa.shot(page, "QA-S-161-request-dialog");
const since = new Date().toISOString();
await dialog.getByTestId("request-plan-submit").click();
await page.locator("[data-testid=plan-requested][data-plan=professional]").waitFor({ timeout: 15_000 }).catch(() => {});
const reqText = (await page.getByTestId("plan-requested").innerText()).replace(/\s+/g, " ");
t.ok(/You asked for the Professional plan on/.test(reqText), "billing says You asked for the Professional plan on …", reqText);
t.ok(/Requested/.test(await card.getByTestId("choose-plan").innerText()) && await card.getByTestId("choose-plan").isDisabled(), "the card's button reads Requested, disabled");
await qa.shot(page, "QA-S-161-requested", { fullPage: true });
const billing = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
t.ok(billing.request?.planId === "professional" && billing.planId === "free", "getBilling: the open request, the plan unchanged", billing.request);

// 2. MailHog and the admin overview / org page
const operator = support ?? "qa-platform-admin@example.test";
const mail = await qa.waitMail(operator, new RegExp(`${qa.RUN} asks for Professional`), 60_000).catch(() => null);
t.ok(mail, `the operator (${support ? "support address" : "every platform admin; checked on qa-platform-admin"}) is emailed`, mail?.subject);
t.ok(mail && /Professional/.test(mail.body) && /Need it for 4 people/.test(mail.body), "the mail names the plan and carries the message", mail?.body.replace(/\s+/g, " ").slice(0, 300));
const list = (await qa.adminCall("GET", "/admin/plan-requests")).body;
const mine = list.find((r) => r.orgId === org.id);
t.ok(mine && mine.planId === "professional" && mine.message?.length === 2000 && mine.requestedBy?.id === owner.id, "the request is on the admin list with message and requester", mine && { ...mine, message: mine.message?.length });
const adminOrg = (await qa.adminCall("GET", `/admin/orgs/${org.id}`)).body;
t.ok((adminOrg.planRequests ?? []).some((r) => r.id === mine?.id), "and on the org's admin page", (adminOrg.planRequests ?? []).length);
// The overview page lists open requests from /admin/plan-requests (overview.tsx): check the page itself.
const admin = await qa.platformAdmin();
const actx = await qa.signedInContext(browser, admin);
const apage = await open(actx, "/admin");
await apage.getByTestId("admin-plan-requests").waitFor({ timeout: 15_000 }).catch(() => {});
const overviewText = await apage.getByTestId("admin-plan-requests").innerText().catch(() => "");
t.ok(overviewText.includes(org.name), "the admin overview page lists the request", overviewText.replace(/\s+/g, " ").slice(0, 200));
await qa.shot(apage, "QA-S-161-admin-overview");
await actx.close();

// Asking again for the same plan changes nothing; another plan replaces it.
const again = await qa.must(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "professional", returnUrl: ret });
const openCount = (await qa.adminCall("GET", "/admin/plan-requests")).body.filter((r) => r.orgId === org.id).length;
t.ok(again.outcome === "requested" && openCount === 1, "asking again for the same plan: still one open request", { again, openCount });

// 3. The admin closes it with a reason.
const reason = "We set Professional up after a call: please book one at your convenience.";
const close = await qa.adminCall("POST", `/admin/plan-requests/${mine.id}/close`, { reason });
t.ok(close.status === 200 || close.status === 204, "the admin closes it with a reason", close.status);
const closeAgain = await qa.adminCall("POST", `/admin/plan-requests/${mine.id}/close`, { reason: "again" });
t.ok(closeAgain.status === 409 && closeAgain.body?.code === "request_not_open", "closing it again: 409 request_not_open", closeAgain.body);
const closedEmpty = await qa.adminCall("POST", `/admin/plan-requests/${mine.id}/close`, { reason: "" });
t.ok(closedEmpty.status === 400 || closedEmpty.status === 409, "an empty reason is refused", closedEmpty.status);
await page.reload({ waitUntil: "load" });
await page.getByTestId("plan-request-closed").waitFor({ timeout: 15_000 }).catch(() => {});
const closedText = (await page.getByTestId("plan-request-closed").innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(/closed your request for the Professional plan/.test(closedText) && closedText.includes(reason), "billing shows the closed request and its reason", closedText);
t.ok(await page.getByTestId("plan-requested").count() === 0, "no open request is shown any more");
await qa.shot(page, "QA-S-161-closed", { fullPage: true });
const audit = qa.rows(`SELECT action FROM audit_events WHERE org_id = ${qa.quote(org.id)} AND action LIKE 'org.plan%'`).map((r) => r[0]);
t.ok(audit.includes("org.plan_request_closed"), "the close is audited on the org", audit);
// Closed reason for 30 days: move the close back 31 days, it disappears.
qa.sql(`UPDATE plan_requests SET handled_at = handled_at - interval '31 days' WHERE id = ${qa.quote(mine.id)}`);
const aged = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
t.ok(!aged.closedRequest, "after 30 days the closed reason is no longer shown", aged.closedRequest);
qa.sql(`UPDATE plan_requests SET handled_at = handled_at + interval '31 days' WHERE id = ${qa.quote(mine.id)}`);

// 4. The owner asks again (Team): the closed reason gives way; the admin sets the plan.
const ask2 = await qa.must(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "team", returnUrl: ret, message: "" });
const b2 = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
t.ok(ask2.outcome === "requested" && b2.request?.planId === "team" && !b2.closedRequest, "asking again replaces the closed reason with the new request", { request: b2.request, closed: b2.closedRequest });
await qa.setPlan(org.id, "team");
const b3 = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
const ent = await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`);
t.ok(b3.planId === "team" && !b3.request && b3.provider === "manual", "the admin sets Team: the request is gone, provider manual", { planId: b3.planId, request: b3.request, provider: b3.provider });
t.ok(ent.limits.seats === 25 && ent.limits.activeProjects === 50, "the entitlements follow at once", ent.limits);
const handled = (await qa.adminCall("GET", "/admin/plan-requests?open=false")).body.filter((r) => r.orgId === org.id);
t.ok(handled.every((r) => r.handledAt), "every request of the org is handled", handled.map((r) => ({ plan: r.planId, handledAt: !!r.handledAt, closed: r.closedReason })));
await page.reload({ waitUntil: "load" });
await page.getByTestId("billing-settings").waitFor({ timeout: 15_000 });
t.ok(/Team plan/.test(await page.locator("h2").first().innerText()), "the billing page reads Team plan", await page.locator("h2").first().innerText());

// 5. Manage billing by API
const portal = await qa.call(owner, "POST", `/orgs/${org.id}/billing/portal`, { returnUrl: ret });
t.ok(portal.status === 409 && portal.body?.code === "portal_unavailable", "the portal: 409 portal_unavailable", portal.body);

const probs = problems(ctx);
t.ok(probs.length === 0, "no console errors", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
