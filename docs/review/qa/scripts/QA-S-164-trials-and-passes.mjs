// QA-S-164 · Trials and passes end by the hourly job (review D-16).
// The billing job (`SubscriptionTerms`, BOQLET_BILLING_POLL_MS, hourly locally: the stack can't be restarted with a
// shorter interval) is waited for: the script sets up four orgs, moves their stored `ends_at` (allowed by the
// scenario), then polls until the job has ended org C (up to 65 minutes), and checks notices, ends and audit.
// The default plan's trial is switched on for the two org creations only, then put back (global setting).
import * as qa from "./lib/qa.mjs";
import { invitationToken } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-164");
const q = qa.quote;
const ev = {};

// --- the default plan's trial, on for a moment
const plans = (await qa.adminCall("GET", "/admin/plans")).body;
const free = plans.plans.find((p) => p.defaultPlan);
t.ok(free?.id === "free", "the default plan is free", free?.id);
const before = { version: free.version, trialPlanId: free.trialPlanId ?? null, trialDays: free.trialDays ?? null };
const planInput = (p, extra) => ({
  name: p.name, description: p.description, public: p.public, defaultPlan: p.defaultPlan, position: p.position,
  ...(p.price ? { price: { amount: p.price.amount, period: p.price.period } } : {}),
  entitlements: p.entitlements, trialPlanId: p.trialPlanId ?? null, trialDays: p.trialDays ?? null, reason: "QA-S-164", ...extra,
});
const owner = await qa.person("qa-plan-trial-owner");
const ownerB = await qa.person("qa-plan-trial-ownerb");
const ownerC = await qa.person("qa-plan-trial-ownerc");
const ownerD = await qa.person("qa-plan-trial-ownerd");
const adminC = await qa.person("qa-plan-trial-adminc");
let orgA, orgB, orgC;
const on = await qa.adminCall("PUT", `/admin/plans/${free.id}`, planInput(free, { trialPlanId: "team", trialDays: 14 }));
try {
  t.ok(on.status === 200 && on.body.trialPlanId === "team" && on.body.trialDays === 14, "the admin sets the default plan's trial (Team, 14 days)", { status: on.status, body: on.body?.code });
  t.ok(on.body?.version === before.version, "switching the trial on publishes no new version of the plan", { before: before.version, after: on.body?.version });
  orgA = await qa.createOrg(owner, "QA Plan Trial A", "qa-plan-tr-a");
  orgB = await qa.createOrg(ownerB, "QA Plan Trial B", "qa-plan-tr-b");
  orgC = await qa.createOrg(ownerC, "QA Plan Trial C", "qa-plan-tr-c");
} finally {
  const cur = (await qa.adminCall("GET", "/admin/plans")).body.plans.find((p) => p.id === free.id);
  const off = await qa.adminCall("PUT", `/admin/plans/${free.id}`, planInput(cur, { trialPlanId: before.trialPlanId, trialDays: before.trialDays }));
  t.ok(off.status === 200 && (off.body.trialPlanId ?? null) === before.trialPlanId, "the default plan's trial is put back", { status: off.status, trial: off.body?.trialPlanId });
}
for (const [o, w] of [[orgA, owner], [orgB, ownerB], [orgC, ownerC]]) { await qa.cancelSampleParse(w, o.id); await qa.finishSetup(w, o.id); }

// 1. The new org's subscription
const subA = await qa.must(owner, "GET", `/orgs/${orgA.id}/billing`);
ev.subA = { planId: subA.planId, status: subA.status, endsAt: subA.endsAt, trialEndsAt: subA.trialEndsAt, fallbackPlanId: subA.fallbackPlanId };
const days = (Date.parse(subA.endsAt) - Date.now()) / 86_400_000;
t.ok(subA.planId === "team" && subA.status === "trialing" && subA.fallbackPlanId === "free", "1. the new org starts trialing on Team with fallback Free", ev.subA);
t.ok(days > 13.9 && days <= 14.01, "its endsAt is creation + 14 days", days.toFixed(3));
// A trial of Team still counts as the person's one Free org (ownedOrgsPerUser).
const second = await qa.call(owner, "POST", "/orgs", { name: "QA Plan Trial A2", slug: qa.tag("qa-plan-tr-a2").toLowerCase() });
t.ok(second.status === 402 && second.body?.code === "limit_reached" && second.body?.details?.limit === "ownedOrgsPerUser" || second.body?.limit === "ownedOrgsPerUser",
  "a trial of Team still counts as the owner's one Free org (402 ownedOrgsPerUser)", { status: second.status, body: second.body });

// Org C: an admin, two projects made on the trial (Team), the newer one more recently active.
const inv = await qa.must(ownerC, "POST", `/orgs/${orgC.id}/invitations`, { email: adminC.email, role: "admin" });
await qa.must(adminC, "POST", `/invitations/${invitationToken(inv.id)}/accept`);
const pOld = await qa.createProject(ownerC, orgC.id, "Trial project old");
const pNew = await qa.createProject(ownerC, orgC.id, "Trial project new");
qa.sql(`UPDATE projects SET updated_at = now() - interval '2 days' WHERE id = ${q(pOld.id)}`);

// 3. Org D: a pass (Professional until a date, then Free).
const orgD = await qa.createOrg(ownerD, "QA Plan Pass D", "qa-plan-tr-d");
await qa.cancelSampleParse(ownerD, orgD.id);
await qa.finishSetup(ownerD, orgD.id);
const passEnd = new Date(Date.now() + 30 * 86_400_000).toISOString();
const pass = await qa.adminCall("PUT", `/admin/orgs/${orgD.id}/subscription`, { planId: "professional", endsAt: passEnd, fallbackPlanId: "free", reason: "QA-S-164 pass" });
t.ok(pass.status === 200, "3. the admin gives org D a pass (Professional until a date)", pass.status);
const subD = await qa.must(ownerD, "GET", `/orgs/${orgD.id}/billing`);
t.ok(subD.planId === "professional" && subD.status === "active" && subD.fallbackPlanId === "free" && subD.endsAt, "the pass: Professional, active (not trialing), ends, falls back to Free",
  { planId: subD.planId, status: subD.status, endsAt: subD.endsAt, fallback: subD.fallbackPlanId });

// 2. Move stored time: A ends in 6 days (7-day notice), B in 12 hours (1-day notice only), C and D ended a minute ago.
qa.sql(`UPDATE subscriptions SET ends_at = now() + interval '6 days', trial_ends_at = now() + interval '6 days' WHERE org_id = ${q(orgA.id)};
        UPDATE subscriptions SET ends_at = now() + interval '12 hours', trial_ends_at = now() + interval '12 hours' WHERE org_id = ${q(orgB.id)};
        UPDATE subscriptions SET ends_at = now() - interval '1 minute', trial_ends_at = now() - interval '1 minute' WHERE org_id = ${q(orgC.id)};
        UPDATE subscriptions SET ends_at = now() - interval '1 minute' WHERE org_id = ${q(orgD.id)};`);
const movedAt = new Date().toISOString();
console.log(`moved stored time at ${movedAt}; waiting for the billing job (hourly)`);

// Wait for the job.
const t0 = Date.now();
let ended = false;
while (Date.now() - t0 < 65 * 60_000) {
  if (qa.sql(`SELECT plan_id FROM subscriptions WHERE org_id = ${q(orgC.id)}`) === "free") { ended = true; break; }
  await qa.sleep(15_000);
}
const waited = Math.round((Date.now() - t0) / 1000);
ev.waitedSeconds = waited;
t.ok(ended, "the hourly job ended org C's trial", `${waited}s after the time was moved`);
await qa.sleep(5000);

// Notices for A (7 d) and B (1 d only)
const kindsFor = async (who, orgId) => (await qa.must(who, "GET", "/notifications?limit=100")).items.filter((n) => JSON.stringify(n).includes(orgId) || n.orgId === orgId);
const nA = await kindsFor(owner, orgA.id);
const nB = await kindsFor(ownerB, orgB.id);
ev.noticesA = nA.map((n) => ({ kind: n.kind ?? n.type, title: n.title, params: n.params }));
ev.noticesB = nB.map((n) => ({ kind: n.kind ?? n.type, title: n.title, params: n.params }));
const ending = (list) => list.filter((n) => (n.kind ?? n.type) === "plan.ending");
t.ok(ending(nA).length === 1, "A (6 days left) gets one plan.ending notice in the app", ev.noticesA);
t.ok(ending(nB).length === 1, "B (12 hours left) gets one plan.ending notice (the 1-day one; the 7-day one skipped)", ev.noticesB);
t.ok(qa.sql(`SELECT string_agg(notice, ',' ORDER BY notice) FROM subscription_notices WHERE org_id = ${q(orgA.id)}`) === "7d", "A's notice recorded as 7d");
t.ok(qa.sql(`SELECT string_agg(notice, ',' ORDER BY notice) FROM subscription_notices WHERE org_id = ${q(orgB.id)}`) === "1d,7d", "B's notices recorded as 1d (and 7d skipped)",
  qa.sql(`SELECT string_agg(notice, ',' ORDER BY notice) FROM subscription_notices WHERE org_id = ${q(orgB.id)}`));
const mailA = await qa.waitMail(owner.email, /trial|plan|ends/i, 60_000).catch(() => null);
t.ok(mailA, "A's owner is emailed the plan.ending notice", mailA?.subject);
ev.mailA = mailA && { subject: mailA.subject, body: mailA.body.replace(/\s+/g, " ").slice(0, 400) };
const mailB = await qa.waitMail(ownerB.email, /trial|plan|ends/i, 30_000).catch(() => null);
t.ok(mailB, "B's owner is emailed the plan.ending notice", mailB?.subject);

// C ended: Free, plan_ended audited by the system, plan.ended to owner and admin, downgrade applied.
const subC = await qa.must(ownerC, "GET", `/orgs/${orgC.id}/billing`);
ev.subC = { planId: subC.planId, status: subC.status, endsAt: subC.endsAt, fallbackPlanId: subC.fallbackPlanId, provider: subC.provider };
t.ok(subC.planId === "free" && subC.status === "active" && !subC.endsAt && !subC.trialEndsAt, "C drops to Free, active, no end left", ev.subC);
const audC = (await qa.must(ownerC, "GET", `/orgs/${orgC.id}/audit?action=org.plan_ended`)).items ?? [];
ev.auditC = audC.slice(0, 2);
t.ok(audC.length === 1 && /system/i.test(JSON.stringify(audC[0].actor ?? audC[0].actorKind ?? audC[0])), "org.plan_ended audited once, actor kind system", audC[0]);
t.ok(/"kind":"trial"/.test(JSON.stringify(audC[0] ?? {})) && /"from":"team"/.test(JSON.stringify(audC[0] ?? {})), "its data: from team, to free, kind trial");
for (const [who, label] of [[ownerC, "owner"], [adminC, "admin"]]) {
  const ns = await kindsFor(who, orgC.id);
  t.ok(ns.some((n) => (n.kind ?? n.type) === "plan.ended"), `C's ${label} gets plan.ended in the app`, ns.map((n) => n.kind ?? n.type));
  const m = await qa.waitMail(who.email, /ended|has ended|now on/i, 30_000).catch(() => null);
  t.ok(m, `C's ${label} is emailed plan.ended`, m?.subject);
}
const projC = qa.rows(`SELECT name, status, (plan_locked_at IS NOT NULL) FROM projects WHERE org_id = ${q(orgC.id)} AND NOT sample ORDER BY name`);
ev.projectsC = projC;
const old = projC.find((r) => r[0] === "Trial project old");
const nu = projC.find((r) => r[0] === "Trial project new");
t.ok(old?.[1] === "archived" && old?.[2] === "t" && nu?.[1] === "active", "downgrade rules applied: the least recently active project archived by the plan, the other active", projC);
t.ok(Number(qa.sql(`SELECT count(*) FROM audit_events WHERE org_id = ${q(orgC.id)} AND action = 'project.locked'`)) === 1, "project.locked audited once");

// D: the pass ended too
const subD2 = await qa.must(ownerD, "GET", `/orgs/${orgD.id}/billing`);
const audD = (await qa.must(ownerD, "GET", `/orgs/${orgD.id}/audit?action=org.plan_ended`)).items ?? [];
t.ok(subD2.planId === "free" && !subD2.endsAt, "D's pass ended: Free", { planId: subD2.planId, endsAt: subD2.endsAt });
t.ok(/"kind":"pass"/.test(JSON.stringify(audD[0] ?? {})), "D's org.plan_ended says kind pass", audD[0]);
const nD = await kindsFor(ownerD, orgD.id);
t.ok(nD.some((n) => (n.kind ?? n.type) === "plan.ended"), "D's owner gets plan.ended", nD.map((n) => n.kind ?? n.type));

// An admin pass whose end is already past (org E): what the API answers.
const ownerE = await qa.person("qa-plan-trial-ownere");
const orgE = await qa.createOrg(ownerE, "QA Plan Pass E", "qa-plan-tr-e");
await qa.cancelSampleParse(ownerE, orgE.id);
const pastPass = await qa.adminCall("PUT", `/admin/orgs/${orgE.id}/subscription`, { planId: "professional", endsAt: new Date(Date.now() - 3600_000).toISOString(), fallbackPlanId: "free", reason: "QA-S-164 past" });
const subE = await qa.must(ownerE, "GET", `/orgs/${orgE.id}/billing`);
ev.passInPast = { status: pastPass.status, code: pastPass.body?.code, sub: { planId: subE.planId, endsAt: subE.endsAt, fallback: subE.fallbackPlanId } };
t.ok(pastPass.status === 400 || (subE.endsAt && subE.fallbackPlanId === "free"), "a pass whose end is already past is refused (400) or kept with its end and fallback, not silently made permanent", ev.passInPast);

// System actor on what the maintenance task expires (Maintenance.java): an invitation and a session.
const invE = await qa.must(ownerD, "POST", `/orgs/${orgD.id}/invitations`, { email: qa.email("qa-plan-trial-expiring"), role: "member" }).catch((e) => ({ error: String(e) }));
ev.maintenanceInvite = invE.error ?? "made";

await qa.evidence("QA-S-164-trials", ev);
console.log(JSON.stringify({ orgA: orgA.id, orgB: orgB.id, orgC: orgC.id, orgD: orgD.id, movedAt }));
process.exit(t.done() === "pass" ? 0 : 1);
