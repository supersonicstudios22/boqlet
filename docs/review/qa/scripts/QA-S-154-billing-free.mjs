// QA-S-154 · Billing page on Free (S23): owner sees plan, limits with units and usage, public plan cards; no
// "Manage billing" with the stub; an org admin gets the owner-only state (O02).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { member, open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-154");
const owner = await qa.person("qa-plan-free-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Free ${qa.RUN}`, "qa-plan-free");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);

// API: billing, plans, entitlements
const billing = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
const plans = await qa.must(null, "GET", "/plans");
const ent = await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`);
t.ok(billing.planId === "free" && billing.status === "active" && billing.portal === false && billing.checkout === false,
  "getBilling: free, active, the stub has no portal and no checkout", { planId: billing.planId, status: billing.status, portal: billing.portal, checkout: billing.checkout, provider: billing.provider });
t.ok(JSON.stringify(billing.plans.map((p) => p.id)) === JSON.stringify(plans.map((p) => p.id)), "billing lists the public plans (listPlans)", billing.plans.map((p) => p.id));
t.ok(ent.limits?.seats === 1 && ent.limits?.activeProjects === 1 && ent.limits?.maxModelVersionMb === 50 && ent.usage?.seats === 1,
  "getEntitlements: Free's limits and the owner's seat", { limits: ent.limits, usage: ent.usage });
await qa.evidence("QA-S-154-api", { billing: { ...billing, plans: billing.plans.map((p) => ({ id: p.id, price: p.price, description: p.description })) }, entitlements: ent });

// UI as owner
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await open(ctx, `/${org.slug}/settings/billing`);
await page.getByTestId("billing-settings").waitFor({ timeout: 20_000 });
const heading = await page.locator("h2").first().innerText();
t.ok(/Free plan/.test(heading), "the plan reads Free", heading);
t.ok(/Active/i.test(await page.getByTestId("billing-settings").locator("section").first().innerText()), "the status reads Active");
for (const [key, want] of [["seats", /1 of 1 seats/], ["activeProjects", /0 of 1 projects/], ["processingMinutesPerMonth", /0 of 60 min/]]) {
  const txt = await page.getByTestId(`limit-${key}`).innerText();
  t.ok(want.test(txt), `usage bar ${key}`, txt.replace(/\s+/g, " "));
}
const cards = page.getByTestId("plan-card");
t.ok(await cards.count() === plans.length, "one card per public plan", await cards.count());
const freeCard = page.locator('[data-testid=plan-card][data-plan=free]');
const rowsText = {};
for (const key of ["seats", "activeProjects", "ownedOrgsPerUser", "maxModelVersionMb", "maxModelsPerBoq", "processingMinutesPerMonth", "libraryOrgPresets",
  "auditLogRetentionDays", "shareLinks", "approvalWorkflow", "exportWatermark", "viewerSeatsFree", "approverSeatsFree"]) {
  rowsText[key] = (await freeCard.getByTestId(`plan-limit-${key}`).innerText().catch(() => "(missing)")).replace(/\s+/g, " ");
}
t.ok(Object.values(rowsText).every((v) => v !== "(missing)"), "the Free card lists all 13 core keys", rowsText);
t.ok(/50 MB/.test(rowsText.maxModelVersionMb) && /2 models/.test(rowsText.maxModelsPerBoq) && /60 min/.test(rowsText.processingMinutesPerMonth)
  && /1 per kind/.test(rowsText.libraryOrgPresets) && /30 days/.test(rowsText.auditLogRetentionDays), "the numbers carry units", rowsText);
t.ok(/No$/.test(rowsText.viewerSeatsFree) && /No$/.test(rowsText.approverSeatsFree) && /No$/.test(rowsText.approvalWorkflow), "seat flags and features that are off read No, not No limit (G-008)", rowsText);
t.ok(/Yes$/.test(rowsText.exportWatermark) && /Yes$/.test(rowsText.shareLinks), "the watermark and share links read Yes", rowsText);
const entCard = page.locator('[data-testid=plan-card][data-plan=enterprise]');
const entSeats = (await entCard.getByTestId("plan-limit-seats").innerText()).replace(/\s+/g, " ");
const entViewer = (await entCard.getByTestId("plan-limit-viewerSeatsFree").innerText()).replace(/\s+/g, " ");
t.ok(/No limit/.test(entSeats) && /No$/.test(entViewer), "Enterprise: seats No limit, but its unset seat flag reads No", { entSeats, entViewer });
const prices = {};
for (const p of plans) prices[p.id] = await page.locator(`[data-testid=plan-card][data-plan=${p.id}] [data-testid=plan-price]`).innerText();
t.ok(prices.free === "Free" && Object.entries(prices).filter(([k]) => k !== "free").every(([, v]) => v.length > 0), "each card has a price line (Free; the others as the admin set them)", prices);
// The plan the firm is on has a label, not a disabled button (corrected with BUG-126: a state isn't an action).
const current = await freeCard.getByTestId("current-plan").innerText();
t.ok(/Current plan/i.test(current) && await freeCard.getByTestId("choose-plan").count() === 0, "Free's card reads Current plan, with nothing to choose", current);
const request = await page.locator('[data-testid=plan-card][data-plan=professional] [data-testid=choose-plan]').innerText();
t.ok(/Request this plan/.test(request), "other plans offer Request this plan (no checkout page)", request);
t.ok(await page.getByTestId("billing-portal").count() === 0 && await page.getByRole("button", { name: /manage billing/i }).count() === 0, "Manage billing is hidden (C-43, C-44)");
await qa.shot(page, "QA-S-154-owner-billing", { fullPage: true });
const nav = await page.locator("nav").allInnerTexts();
t.ok(/billing/i.test(nav.join(" ")), "the owner's settings navigation shows Billing");

// UI as admin, by URL
const admin = await member(owner, org.id, "qa-plan-free-admin", "admin").catch((e) => ({ error: String(e) }));
if (admin.error) {
  // Free has one seat: the owner can't invite an admin. Raise the seats by an override for the admin's check only.
  await qa.setOverrides(org.id, { seats: 2 });
  Object.assign(admin, await member(owner, org.id, "qa-plan-free-admin2", "admin"));
  await qa.setOverrides(org.id, { seats: null });
}
const actx = await qa.signedInContext(browser, admin);
const denied = [];
actx.on("response", (r) => { if (r.status() === 403) denied.push(r.url().replace(qa.APP, "")); });
const apage = await open(actx, `/${org.slug}/settings/billing`);
await apage.waitForTimeout(1500);
const atext = await apage.locator("main").innerText();
t.ok(/Only the organisation's owner manages billing/.test(atext), "the admin gets the owner-only state", atext.replace(/\s+/g, " ").slice(0, 200));
t.ok(await apage.getByTestId("plan-card").count() === 0, "no plan cards for the admin");
const anav = (await apage.locator("nav").allInnerTexts()).join(" ");
t.ok(!/\bbilling\b/i.test(anav), "the admin's settings navigation has no Billing entry", anav.replace(/\s+/g, " ").slice(0, 300));
await qa.shot(apage, "QA-S-154-admin-billing");
const aBilling = await qa.call(admin, "GET", `/orgs/${org.id}/billing`);
t.ok(aBilling.status === 403, "the admin's GET /billing answers 403", { status: aBilling.status, body: aBilling.body?.code });
const aCheckout = await qa.call(admin, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "professional", returnUrl: qa.APP });
t.ok(aCheckout.status === 403, "the admin's checkout answers 403", aCheckout.status);

t.ok(denied.length === 0, "the admin's billing page asks for nothing it may not read (no 403 in the console)", denied);
const probs = [...problems(ctx), ...problems(actx)];
t.ok(probs.length === 0, "no console errors or failed requests", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
