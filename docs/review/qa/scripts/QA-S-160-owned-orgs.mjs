// QA-S-160 · Owned orgs per person (`ownedOrgsPerUser` 1 on Free, P57, review D-14): creating a second org,
// accepting an owner invitation and being made owner each answer 402; an override doesn't lift it; moving the
// org to another plan does.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { invitationToken, open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-160");
const owner = await qa.person("qa-plan-own-owner", "QA Plan Owner");
// Exactly at the limit: the first Free org.
const first = await qa.call(owner, "POST", "/orgs", { name: `QA Plan Own One ${qa.RUN}`, slug: qa.tag("qa-plan-own-1").toLowerCase() });
t.ok(first.status === 201, "at the limit: the person's first Free org is created", first.status);
await qa.cancelSampleParse(owner, first.body.id);
await qa.finishSetup(owner, first.body.id);

// 1. A second org
const second = await qa.call(owner, "POST", "/orgs", { name: `QA Plan Own Two ${qa.RUN}`, slug: qa.tag("qa-plan-own-2").toLowerCase() });
const own402 = (r) => r.status === 402 && r.body?.code === "limit_reached" && r.body?.details?.limit === "ownedOrgsPerUser" && r.body?.details?.max === 1;
t.ok(own402(second), "1. a second org: 402 ownedOrgsPerUser (1 of 1)", second.body);

// An override on the person's org doesn't lift it.
await qa.setOverrides(first.body.id, { ownedOrgsPerUser: 5 });
const withOverride = await qa.call(owner, "POST", "/orgs", { name: `QA Plan Own Ovr ${qa.RUN}`, slug: qa.tag("qa-plan-own-o").toLowerCase() });
t.ok(own402(withOverride), "an override of ownedOrgsPerUser on the person's org doesn't lift it", { status: withOverride.status, details: withOverride.body?.details });
await qa.setOverrides(first.body.id, { ownedOrgsPerUser: null });

// 2. Another Free org invites them as owner.
const other = await qa.person("qa-plan-own-other", "QA Plan Other Owner");
const otherOrg = await qa.createOrg(other, `QA Plan Own Other ${qa.RUN}`, "qa-plan-own-x");
await qa.cancelSampleParse(other, otherOrg.id);
await qa.finishSetup(other, otherOrg.id);
await qa.setOverrides(otherOrg.id, { seats: 3 });
const invOwner = await qa.call(other, "POST", `/orgs/${otherOrg.id}/invitations`, { email: owner.email, role: "owner" });
t.ok(invOwner.status === 201 || own402(invOwner), "the owner invitation is sent (or refused at once)", { status: invOwner.status, code: invOwner.body?.code });
let acc = { status: "no invitation" };
if (invOwner.status === 201) acc = await qa.call(owner, "POST", `/invitations/${invitationToken(invOwner.body.id)}/accept`);
t.ok(own402(acc), "2. accepting the owner invitation: 402 ownedOrgsPerUser", { status: acc.status, body: acc.body });
t.ok(qa.sql(`SELECT count(*) FROM memberships WHERE org_id = ${qa.quote(otherOrg.id)} AND user_id = ${qa.quote(owner.id)}`) === "0", "they did not join as owner");
if (invOwner.status === 201) await qa.call(other, "DELETE", `/orgs/${otherOrg.id}/invitations/${invOwner.body.id}`);

// 3. Joined as a member, then made owner by the org's owner.
const invMember = await qa.must(other, "POST", `/orgs/${otherOrg.id}/invitations`, { email: owner.email, role: "member" });
await qa.must(owner, "POST", `/invitations/${invitationToken(invMember.id)}/accept`);
const promote = await qa.call(other, "PATCH", `/orgs/${otherOrg.id}/members/${owner.id}`, { role: "owner" });
t.ok(own402(promote) && promote.body?.details?.userId === owner.id, "3. being made owner of a third Free org: 402 ownedOrgsPerUser, naming the person", promote.body);
// The org override on the target org doesn't lift it either.
await qa.setOverrides(otherOrg.id, { ownedOrgsPerUser: 5 });
const promote2 = await qa.call(other, "PATCH", `/orgs/${otherOrg.id}/members/${owner.id}`, { role: "owner" });
t.ok(own402(promote2), "an override on the target org doesn't lift it", { status: promote2.status, details: promote2.body?.details });
await qa.setOverrides(otherOrg.id, { ownedOrgsPerUser: null });
// Being an admin there is fine (membership doesn't count).
const toAdmin = await qa.call(other, "PATCH", `/orgs/${otherOrg.id}/members/${owner.id}`, { role: "admin" });
t.ok(toAdmin.status === 200, "being a member or admin of others' Free orgs doesn't count", toAdmin.status);

// UI: making them owner shows the limit dialog with the "this person" text.
const browser = await chromium.launch();
const octx = await qa.signedInContext(browser, other);
const mpage = await open(octx, `/${otherOrg.slug}/settings/members`);
const row = mpage.getByTestId(`member-${owner.email}`);
await row.waitFor({ timeout: 15_000 });
await row.locator("select").first().selectOption("owner");
await mpage.waitForTimeout(500);
// a confirm dialog may come first
const confirm = mpage.getByRole("dialog").getByRole("button", { name: /make owner|confirm|change/i });
if (await confirm.count()) await confirm.first().click();
const dlg = mpage.getByTestId("limit-dialog");
const dshown = await dlg.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
const dtext = dshown ? (await dlg.innerText()).replace(/\s+/g, " ") : "";
t.ok(/This person already owns an organisation on this organisation's plan/.test(dtext), "UI: the limit dialog says this person already owns an org on this plan", dtext || "(no dialog)");
await qa.shot(mpage, "QA-S-160-make-owner");

// UI: the owner tries to create an org on the onboarding page.
const ctx = await qa.signedInContext(browser, owner);
const page = await open(ctx, `/onboarding`);
await page.getByTestId("org-name").waitFor({ timeout: 15_000 });
await page.getByTestId("org-name").fill(`QA Plan Own UI ${qa.RUN}`);
await page.getByTestId("create-org").click();
const d2 = page.getByTestId("limit-dialog");
const shown2 = await d2.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
const t2 = shown2 ? (await d2.innerText()).replace(/\s+/g, " ") : (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300);
t.ok(shown2 && /You already own an organisation on the plan new organisations start on/.test(t2), "UI: creating a second org shows the owned-orgs limit dialog", t2);
await qa.shot(page, "QA-S-160-create-org");

// Moving the person's org to another plan lifts it.
await qa.setPlan(first.body.id, "professional");
const after = await qa.call(owner, "POST", "/orgs", { name: `QA Plan Own Three ${qa.RUN}`, slug: qa.tag("qa-plan-own-3").toLowerCase() });
t.ok(after.status === 201, "once the first org is on Professional, a new Free org is allowed", { status: after.status, code: after.body?.code });
if (after.status === 201) await qa.cancelSampleParse(owner, after.body.id);
await qa.setOverrides(otherOrg.id, { seats: null });

const probs = [...problems(ctx), ...problems(octx)].filter((p) => !/402/.test(p));
t.ok(probs.length === 0, "no console errors other than the deliberate 402s", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
