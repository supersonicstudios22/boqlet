// QA-S-166 · A hidden plan and seats by role (G-048, review D-20). Own plan `qa-plan-custom-…`, deleted at the end.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { invitationToken, open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-166");
const q = qa.quote;
const planId = `qa-plan-custom-${qa.RUN}`.toLowerCase();
const body = { id: planId, name: "Custom QA", description: "A custom deal for QA", public: false, defaultPlan: false, position: 950,
  price: { amount: 123, period: "month" }, entitlements: { seats: 2, activeProjects: 5, viewerSeatsFree: true, shareLinks: true, approvalWorkflow: true, exportWatermark: false }, reason: "QA-S-166" };
const browser = await chromium.launch();
let org, owner;
try {
  // 1. Create (UI page renders; the API creates), and a duplicate id.
  const admin = await qa.platformAdmin();
  const actx = await qa.signedInContext(browser, admin);
  const np = await open(actx, "/admin/plans/new");
  const form = await np.getByTestId("plan-id").waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
  t.ok(form, "/admin/plans/new shows the plan form");
  const created = await qa.adminCall("POST", "/admin/plans", body);
  t.ok(created.status === 201 && created.body.public === false, "1. the hidden plan Custom QA (2 seats, viewers free) is created", { status: created.status, code: created.body?.code });
  const dup = await qa.adminCall("POST", "/admin/plans", { ...body, name: "Again" });
  t.ok(dup.status === 409 && dup.body?.code === "plan_exists", "a duplicate id: 409 plan_exists", dup.body);
  const badId = await qa.adminCall("POST", "/admin/plans", { ...body, id: "Bad Id!" });
  t.ok(badId.status === 400, "an id with capitals and spaces: 400", badId.status);
  const badKey = await qa.adminCall("POST", "/admin/plans", { ...body, id: `${planId}-x`, entitlements: { seats: -1 } });
  t.ok(badKey.status === 400, "a negative limit: 400", badKey.status);
  const unknownKey = await qa.adminCall("POST", "/admin/plans", { ...body, id: `${planId}-y`, entitlements: { unicorns: 3 } });
  t.ok(unknownKey.status === 400, "an unknown entitlement key: 400", unknownKey.status);
  await actx.close();
  t.ok(!(await qa.must(null, "GET", "/plans")).some((p) => p.id === planId), "the hidden plan is not in GET /plans");

  // 2. qa-plan-custom on it
  owner = await qa.person("qa-plan-custom-owner", "QA Custom Owner");
  org = await qa.createOrg(owner, `QA Plan Custom ${qa.RUN}`, "qa-plan-custom");
  await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  await qa.setPlan(org.id, planId);
  const project = await qa.createProject(owner, org.id, "Custom project");

  // 3. The owner's billing: the hidden plan's card with its terms; another org's owner doesn't see it, nor choose it.
  const bill = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
  const card = bill.plans.find((p) => p.id === planId);
  t.ok(card && card.entitlements.seats === 2 && card.entitlements.viewerSeatsFree === true && card.price?.amount === 123, "the owner's billing lists the hidden plan with its terms", card);
  const otherOwner = await qa.person("qa-plan-custom-other");
  const other = await qa.createOrg(otherOwner, `QA Plan Custom Other ${qa.RUN}`, "qa-plan-cust-o");
  await qa.cancelSampleParse(otherOwner, other.id);
  const otherBill = await qa.must(otherOwner, "GET", `/orgs/${other.id}/billing`);
  t.ok(!otherBill.plans.some((p) => p.id === planId), "another org's owner doesn't see it", otherBill.plans.map((p) => p.id));
  const steal = await qa.call(otherOwner, "POST", `/orgs/${other.id}/billing/checkout`, { planId, returnUrl: qa.APP });
  t.ok(steal.status === 404, "nor can request it (404)", steal.status);
  const ctx = await qa.signedInContext(browser, owner);
  const page = await open(ctx, `/${org.slug}/settings/billing`);
  await page.getByTestId("billing-settings").waitFor({ timeout: 15_000 });
  const h = await page.locator("h2").first().innerText();
  const customCard = page.locator(`[data-testid=plan-card][data-plan=${planId}]`);
  const cardText = (await customCard.innerText().catch(() => "")).replace(/\s+/g, " ");
  const freeSeats = await page.getByTestId("free-seat-roles").innerText().catch(() => "");
  t.ok(/Custom QA plan/.test(h) && /Custom QA/.test(cardText) && /123/.test(cardText) && /A custom deal for QA/.test(cardText), "UI: Custom QA plan, its card with price and description", { h, cardText: cardText.slice(0, 200) });
  t.ok(/Viewer uses no seat/.test(freeSeats), "UI: says a viewer-only member uses no seat", freeSeats);
  await qa.shot(page, "QA-S-166-billing", { fullPage: true });

  // 4. Two members who are only project viewers use no seat; an admin uses one.
  const people = [];
  for (const i of [1, 2]) {
    const p = await qa.person(`qa-plan-custom-viewer${i}`);
    const inv = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: p.email, role: "member", projects: [{ projectId: project.id, role: "viewer" }] });
    t.ok(inv.status === 201, `viewer ${i}: the member invitation needs no seat`, { status: inv.status, code: inv.body?.code });
    if (inv.status === 201) await qa.must(p, "POST", `/invitations/${invitationToken(inv.body.id)}/accept`);
    people.push(p);
  }
  const seats1 = qa.sql(`SELECT org_seats(${q(org.id)})`);
  t.ok(seats1 === "1", "owner + two viewer-only members = 1 seat", seats1);
  const adm = await qa.person("qa-plan-custom-admin");
  const invA = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: adm.email, role: "admin" });
  t.ok(invA.status === 201, "the admin invitation fits (2 of 2)", invA.status);
  await qa.must(adm, "POST", `/invitations/${invitationToken(invA.body.id)}/accept`);
  const seats2 = qa.sql(`SELECT org_seats(${q(org.id)})`);
  t.ok(seats2 === "2", "an admin uses a seat: 2", seats2);
  // Full: a viewer made estimator would add a seat → 402; another admin → 402; another viewer member → fine.
  const promote = await qa.call(owner, "PATCH", `/projects/${project.id}/members/${people[0].id}`, { role: "estimator" });
  t.ok(promote.status === 402 && promote.body?.details?.limit === "seats", "a viewer made estimator would add a seat: 402", { status: promote.status, body: promote.body });
  const invB = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: qa.email("qa-plan-custom-admin2"), role: "admin" });
  t.ok(invB.status === 402, "another admin: 402", invB.status);
  const invV = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: qa.email("qa-plan-custom-viewer3"), role: "member" });
  t.ok(invV.status === 201, "another member invitation (no project role yet) needs no seat", invV.status);
  // 5. billing and members pages match org_seats
  const ent = await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`);
  t.ok(String(ent.usage.seats) === qa.sql(`SELECT org_seats(${q(org.id)})`), "entitlements' seats equal org_seats", { api: ent.usage.seats, sql: qa.sql(`SELECT org_seats(${q(org.id)})`) });
  await page.reload({ waitUntil: "load" });
  await page.getByTestId("limit-seats").waitFor({ timeout: 15_000 });
  const billSeats = (await page.getByTestId("limit-seats").innerText()).replace(/\s+/g, " ");
  const mp = await open(ctx, `/${org.slug}/settings/members`);
  const memSeats = (await mp.getByTestId("invite-quota").innerText().catch(() => "")).replace(/\s+/g, " ");
  t.ok(/2 of 2 seats/.test(billSeats) && /2/.test(memSeats), "billing and members pages show 2 of 2", { billSeats, memSeats });
  await qa.shot(mp, "QA-S-166-members");
  const adminDetail = (await qa.adminCall("GET", `/admin/orgs/${org.id}`)).body;
  t.ok(JSON.stringify(adminDetail.seats ?? adminDetail.usage ?? "").includes("2"), "the admin console shows the same seats", adminDetail.seats ?? adminDetail.usage);
  t.ok(problems(ctx).length === 0, "no console errors", problems(ctx));

  // 6. Delete the plan while the org is on it; delete the default plan.
  const inUse = await qa.adminCall("DELETE", `/admin/plans/${planId}`, { reason: "QA-S-166 in use" });
  t.ok(inUse.status === 409 && inUse.body?.code === "plan_in_use", "deleting a plan in use: 409 plan_in_use", inUse.body);
  // Deleting the default plan (409 default_plan_required) is not sent: on the shared stack a regression would delete
  // the seeded default plan every other agent depends on. The refusal is code-checked only (PlanAdministration.java:386).
} finally {
  if (org) await qa.setPlan(org.id, "free").catch(() => {});
  const del = await qa.adminCall("DELETE", `/admin/plans/${planId}`, { reason: "QA-S-166 done" });
  t.ok(del.status === 204, "the QA plan is deleted at the end", del.status);
  for (const extra of [`${planId}-x`, `${planId}-y`]) await qa.adminCall("DELETE", `/admin/plans/${extra}`, { reason: "QA-S-166 cleanup" });
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
