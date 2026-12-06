// QA-S-164 (last step) · What the maintenance task expires (Maintenance.java: sessions, invitations) is audited with
// actor kind `system` (permissions.md "System actions"). Moves stored time on its own rows, waits for the task
// (BOQLET_MAINTENANCE_POLL_MS, 15 minutes locally).
import * as qa from "./lib/qa.mjs";

const t = qa.checks("QA-S-164-maintenance");
const q = qa.quote;
const owner = await qa.person("qa-plan-maint-owner");
const org = await qa.createOrg(owner, `QA Plan Maintenance ${qa.RUN}`, "qa-plan-maint");
await qa.cancelSampleParse(owner, org.id);
await qa.setPlan(org.id, "team");
const inv = await qa.must(owner, "POST", `/orgs/${org.id}/invitations`, { email: qa.email("qa-plan-maint-inv"), role: "member" });
const idle = await qa.person("qa-plan-maint-idle");
const since = qa.sql("SELECT now()");
qa.sql(`UPDATE org_invitations SET expires_at = now() - interval '1 minute' WHERE id = ${q(inv.id)};
        UPDATE sessions SET last_seen_at = now() - interval '30 days' WHERE user_id = ${q(idle.id)} AND status = 'active';`);
const t0 = Date.now();
let invStatus, sesStatus;
while (Date.now() - t0 < 17 * 60_000) {
  invStatus = qa.sql(`SELECT status FROM org_invitations WHERE id = ${q(inv.id)}`);
  sesStatus = qa.sql(`SELECT string_agg(status, ',') FROM sessions WHERE user_id = ${q(idle.id)}`);
  if (invStatus === "expired" && !/active/.test(sesStatus)) break;
  await qa.sleep(15_000);
}
const waited = Math.round((Date.now() - t0) / 1000);
t.ok(invStatus === "expired", "the maintenance task expired the invitation", { invStatus, waited });
t.ok(!/active/.test(sesStatus), "the maintenance task expired the idle session", { sesStatus, waited });
const invAudit = qa.rows(`SELECT action, actor_kind FROM audit_events WHERE org_id = ${q(org.id)} AND created_at >= ${q(since)} AND action ILIKE '%invitation%'`);
t.ok(invAudit.some(([a, k]) => /expire/.test(a) && k === "system"), "the invitation's expiry is audited with actor kind system", invAudit);
const sesAudit = qa.rows(`SELECT action, actor_kind FROM audit_events WHERE created_at >= ${q(since)} AND (entity_id = ${q(idle.id)} OR actor_id = ${q(idle.id)} OR data::text LIKE ${q(`%${idle.id}%`)})`);
t.ok(sesAudit.some(([a, k]) => /session/.test(a) && k === "system"), "the session's expiry is audited with actor kind system", sesAudit);
await qa.evidence("QA-S-164-maintenance", { waited, invStatus, sesStatus, invAudit, sesAudit });
process.exit(t.done() === "pass" ? 0 : 1);
