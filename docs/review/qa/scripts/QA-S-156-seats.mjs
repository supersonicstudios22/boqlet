// QA-S-156 · Seats: invitations on a one-seat plan (Free: 1 seat, used by the owner; a pending invitation counts).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { invitationToken, open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-156");
const owner = await qa.person("qa-plan-seat-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Free Seats ${qa.RUN}`, "qa-plan-free");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);

// UI: the quota and the disabled invite
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await open(ctx, `/${org.slug}/settings/members`);
const quota = page.getByTestId("invite-quota");
await quota.waitFor({ timeout: 15_000 });
const qtext = await quota.innerText();
t.ok((await quota.getAttribute("data-full")) === "true" && /seats of your plan are in use/.test(qtext), "Members shows the seat quota as full", qtext);
await page.getByTestId("invite-email").fill(qa.email("qa-plan-seat-x"));
t.ok(await page.getByTestId("invite-submit").isDisabled(), "the invite button is disabled with the reason beside it");
t.ok(!/All 1 seats/.test(qtext), "the full-seat sentence reads naturally for one seat (not \"All 1 seats\")", qtext);
await qa.shot(page, "QA-S-156-members-full");

// API: one above
const a1 = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: qa.email("qa-plan-seat-a"), role: "member" });
t.ok(a1.status === 402 && a1.body?.code === "limit_reached" && a1.body?.details?.limit === "seats" && a1.body?.details?.current === 1 && a1.body?.details?.max === 1,
  "the API answers 402 limit_reached seats (1 of 1)", a1.body);
t.ok(qa.sql(`SELECT count(*) FROM org_invitations WHERE org_id = ${qa.quote(org.id)}`) === "0", "no invitation row was made");

// Exactly at the limit with 2 seats (override): the first invitation fits, the pending one counts, the next is refused.
await qa.setOverrides(org.id, { seats: 2 });
const bPerson = await qa.person("qa-plan-seat-b");
const b = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: bPerson.email, role: "member" });
t.ok(b.status === 201, "seats 2: the first invitation fits (2 of 2 with the pending one)", b.status);
const c = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: qa.email("qa-plan-seat-c"), role: "admin" });
t.ok(c.status === 402 && c.body?.details?.current === 2 && c.body?.details?.max === 2, "a pending invitation counts a seat: the next is 402 (2 of 2)", c.body);
const members = await qa.must(owner, "GET", `/orgs/${org.id}/members`);
const seatSql = qa.sql(`SELECT org_seats(${qa.quote(org.id)})`);
t.ok(seatSql === "2", "org_seats counts the owner and the pending invitation", seatSql);
// Revoke: the seat is free again
await qa.must(owner, "DELETE", `/orgs/${org.id}/invitations/${b.body.id}`);
const c2 = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: bPerson.email, role: "member" });
t.ok(c2.status === 201, "withdrawing the invitation frees its seat", c2.status);
// Acceptance re-checks: lower the seats to 1 while the invitation is pending, then accept.
await qa.setOverrides(org.id, { seats: 1 });
const acc = await qa.call(bPerson, "POST", `/invitations/${invitationToken(c2.body.id)}/accept`);
t.ok(acc.status === 402 && acc.body?.details?.limit === "seats", "acceptance over the seats is refused 402 seats", { status: acc.status, body: acc.body });
const inOrg = qa.sql(`SELECT count(*) FROM memberships WHERE org_id = ${qa.quote(org.id)} AND user_id = ${qa.quote(bPerson.id)}`);
t.ok(inOrg === "0", "the person did not join", inOrg);
// Back to 2: accept works; members keep access when the seats drop again
await qa.setOverrides(org.id, { seats: 2 });
const acc2 = await qa.call(bPerson, "POST", `/invitations/${invitationToken(c2.body.id)}/accept`);
t.ok(acc2.status >= 200 && acc2.status < 300, "with room the acceptance works", acc2.status);
await qa.setOverrides(org.id, { seats: null });
const stillIn = await qa.call(bPerson, "GET", `/orgs/${org.id}/projects`);
t.ok(stillIn.status === 200, "back on 1 seat with 2 members: the member keeps access", stillIn.status);
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(1500);
const banner = await page.getByTestId("plan-banner-seats").innerText().catch(() => "");
t.ok(/2 of its 1 seat/.test(banner), "the banner says the org uses more seats than its plan", banner);
const q2 = await page.getByTestId("invite-quota").innerText();
t.ok(/2/.test(q2) && /1/.test(q2), "the quota reads 2 of 1", q2);
await qa.shot(page, "QA-S-156-over-seats");
const probs = problems(ctx);
t.ok(probs.length === 0, "no console errors", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
