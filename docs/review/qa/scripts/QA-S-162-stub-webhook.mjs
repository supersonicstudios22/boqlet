// QA-S-162 · The signed stub webhook (review D-15): `Boqlet-Signature: t=<unix>,v1=<hex HMAC-SHA256(t + "." + body)>`
// with BOQLET_BILLING_STUB_SECRET (ops/local/compose.yaml). Signed events set the plan (provider `stub`), replays
// change nothing, refusals are audited and counted on the admin health page.
// With QA_WAIT_JOB=1 it also waits for the hourly billing job to see what happens to a webhook-paid org that had a trial.
import { createHmac } from "node:crypto";
import * as qa from "./lib/qa.mjs";

const SECRET = process.env.QA_BILLING_STUB_SECRET ?? "boqlet-local-billing-stub-secret-not-for-production";
const t = qa.checks("QA-S-162");
const q = qa.quote;
const sign = (body, ts = Math.floor(Date.now() / 1000)) => `t=${ts},v1=${createHmac("sha256", SECRET).update(`${ts}.${body}`).digest("hex")}`;
const post = async (provider, event, header) => {
  const body = typeof event === "string" ? event : JSON.stringify(event);
  const headers = { "Content-Type": "application/json" };
  if (header !== null) headers["Boqlet-Signature"] = header ?? sign(body);
  return qa.call(null, "POST", `/webhooks/billing/${provider}`, body, { headers });
};

const owner = await qa.person("qa-plan-hook-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Webhook ${qa.RUN}`, "qa-plan-free");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
await qa.must(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "professional", returnUrl: qa.APP });
const health0 = (await qa.adminCall("GET", "/admin/health")).body.billingWebhookFailures;
const since = qa.sql("SELECT now()");

// 1. A signed event: Professional.
const ev1 = { id: `qa-${qa.RUN}-1`, type: "subscription.activated", orgId: org.id, planId: "professional", currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString() };
const r1 = await post("stub", ev1);
t.ok(r1.status === 200, "a signed event is accepted", { status: r1.status, body: r1.body });
const sub = qa.rows(`SELECT plan_id, provider, status, current_period_end IS NOT NULL FROM subscriptions WHERE org_id = ${q(org.id)}`)[0];
t.ok(sub[0] === "professional" && sub[1] === "stub" && sub[2] === "active" && sub[3] === "t", "it sets the plan: professional, provider stub, active, period end", sub);
const bill = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
t.ok(!bill.request && bill.currentPeriodEnd, "the open plan request is handled; billing shows the renewal date", { request: bill.request, currentPeriodEnd: bill.currentPeriodEnd });
const applied = qa.rows(`SELECT actor_kind FROM audit_events WHERE org_id = ${q(org.id)} AND action = 'billing.webhook_applied'`);
t.ok(applied.length === 1 && applied[0][0] === "system", "audited billing.webhook_applied (system)", applied);
// Replay: same id → 200, no second effect.
qa.sql(`UPDATE subscriptions SET plan_id = 'team' WHERE org_id = ${q(org.id)}`);
const replay = await post("stub", ev1);
t.ok(replay.status === 200 && qa.sql(`SELECT plan_id FROM subscriptions WHERE org_id = ${q(org.id)}`) === "team", "a replayed event id is accepted without effect", replay.status);
qa.sql(`UPDATE subscriptions SET plan_id = 'professional' WHERE org_id = ${q(org.id)}`);

// 2. Refusals: unsigned, bad signature, too old, unknown provider, unknown type, unknown org.
const refusals = {
  unsigned: await post("stub", { ...ev1, id: `qa-${qa.RUN}-2`, planId: "free" }, null),
  badSignature: await post("stub", { ...ev1, id: `qa-${qa.RUN}-3`, planId: "free" }, `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`),
  tooOld: await post("stub", { ...ev1, id: `qa-${qa.RUN}-4`, planId: "free" }, sign(JSON.stringify({ ...ev1, id: `qa-${qa.RUN}-4`, planId: "free" }), Math.floor(Date.now() / 1000) - 600)),
  otherProvider: await post("paddle", { ...ev1, id: `qa-${qa.RUN}-5`, planId: "free" }),
  unknownType: await post("stub", { ...ev1, id: `qa-${qa.RUN}-6`, type: "subscription.exploded" }),
  unknownOrg: await post("stub", { ...ev1, id: `qa-${qa.RUN}-7`, orgId: "00000000-0000-7000-8000-000000000000" }),
  unknownPlan: await post("stub", { ...ev1, id: `qa-${qa.RUN}-8`, planId: "no-such-plan" }),
};
const summary = Object.fromEntries(Object.entries(refusals).map(([k, r]) => [k, { status: r.status, code: r.body?.code }]));
t.ok(Object.values(refusals).every((r) => r.status === 400), "every refusal answers 400", summary);
t.ok(refusals.unsigned.body?.code === "invalid_signature" && refusals.badSignature.body?.code === "invalid_signature" && refusals.tooOld.body?.code === "invalid_signature", "unsigned, bad and too-old signatures: invalid_signature", summary);
t.ok(refusals.otherProvider.body?.code === "unsupported_provider", "another provider: unsupported_provider", summary.otherProvider);
t.ok(qa.sql(`SELECT plan_id FROM subscriptions WHERE org_id = ${q(org.id)}`) === "professional", "no refused event changed the plan");
const rejected = Number(qa.sql(`SELECT count(*) FROM audit_events WHERE action = 'billing.webhook_rejected' AND created_at >= ${q(since)}`));
t.ok(rejected >= 7, "each refusal is audited (billing.webhook_rejected, system)", rejected);
const health1 = (await qa.adminCall("GET", "/admin/health")).body.billingWebhookFailures;
t.ok(health1 - health0 >= 7, "the admin health page counts them (billingWebhookFailures)", { before: health0, after: health1 });

// 3. Cancelled: back to the default plan; past_due marks the status.
const pd = await post("stub", { id: `qa-${qa.RUN}-9`, type: "subscription.past_due", orgId: org.id });
t.ok(pd.status === 200 && qa.sql(`SELECT status FROM subscriptions WHERE org_id = ${q(org.id)}`) === "past_due", "past_due marks the subscription", pd.status);
const pdBill = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
t.ok(pdBill.status === "past_due", "billing reads past_due", pdBill.status);
const cx = await post("stub", { id: `qa-${qa.RUN}-10`, type: "subscription.cancelled", orgId: org.id });
const afterCancel = qa.rows(`SELECT plan_id, status, provider FROM subscriptions WHERE org_id = ${q(org.id)}`)[0];
t.ok(cx.status === 200 && afterCancel[0] === "free" && afterCancel[1] === "active", "cancelled: back on the default plan", afterCancel);

// 4. An org on a pass (Team until a date, then Free) starts paying through the provider: the pass must not end it.
const owner2 = await qa.person("qa-plan-hook-owner2");
const org2 = await qa.createOrg(owner2, `QA Plan Webhook Pass ${qa.RUN}`, "qa-plan-pass");
await qa.cancelSampleParse(owner2, org2.id);
await qa.adminCall("PUT", `/admin/orgs/${org2.id}/subscription`, { planId: "team", endsAt: new Date(Date.now() + 10 * 86_400_000).toISOString(), fallbackPlanId: "free", reason: "QA-S-162 pass" });
const paid = await post("stub", { id: `qa-${qa.RUN}-11`, type: "subscription.activated", orgId: org2.id, planId: "professional", currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString() });
const s2 = qa.rows(`SELECT plan_id, provider, ends_at IS NOT NULL, fallback_plan_id FROM subscriptions WHERE org_id = ${q(org2.id)}`)[0];
t.ok(paid.status === 200 && s2[0] === "professional" && s2[2] === "f", "a paid plan through the provider clears a running pass's end (no drop to the fallback later)", { plan: s2[0], provider: s2[1], endsAtSet: s2[2], fallback: s2[3] });
await qa.evidence("QA-S-162", { refusals: summary, health: { before: health0, after: health1 }, paidDuringPass: s2 });
if (process.env.QA_WAIT_JOB && s2[2] === "t") {
  qa.sql(`UPDATE subscriptions SET ends_at = now() - interval '1 minute' WHERE org_id = ${q(org2.id)}`);
  const t0 = Date.now();
  while (Date.now() - t0 < 65 * 60_000 && qa.sql(`SELECT ends_at IS NULL FROM subscriptions WHERE org_id = ${q(org2.id)}`) !== "t") await qa.sleep(15_000);
  const s3 = qa.rows(`SELECT plan_id, provider FROM subscriptions WHERE org_id = ${q(org2.id)}`)[0];
  t.ok(s3[0] === "professional", "after the pass's end the paying org stays on Professional", s3);
}
process.exit(t.done() === "pass" ? 0 : 1);
