// QA-S-039 step 3 · Audit retention (BR-51): a Free org keeps 30 days, Team 365. Back-dates audit events of two own
// orgs and waits for the hourly retention task (Maintenance.retain → pruneAudit, BOQLET_RETENTION_POLL_MS 3,600,000)
// up to QA_RETENTION_WAIT_MIN minutes (default 75).
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-039-retention");
const waitMin = Number(process.env.QA_RETENTION_WAIT_MIN ?? 75);

const free = await org.orgOn("qa-org-free", "free");
const team = await org.orgOn("qa-org-ret", "team");
// Activity: a rename makes an org.updated event in each.
for (const o of [free, team]) {
  await qa.must(o.owner, "PATCH", `/orgs/${o.org.id}`, { name: `${o.org.name} renamed` });
  await qa.must(o.owner, "PATCH", `/orgs/${o.org.id}`, { name: `${o.org.name} renamed twice` });
  await qa.must(o.owner, "PATCH", `/orgs/${o.org.id}`, { name: `${o.org.name} renamed thrice` });
}
const ids = (o) => qa.rows(`SELECT id FROM audit_events WHERE org_id = ${qa.quote(o.org.id)} ORDER BY created_at, id`).map((r) => r[0]);
const [f31, f29, f0] = ids(free).slice(-3);
const [t366, t31, t0] = ids(team).slice(-3);
qa.sql(`UPDATE audit_events SET created_at = now() - interval '31 days' WHERE id IN (${qa.quote(f31)}, ${qa.quote(t31)});
        UPDATE audit_events SET created_at = now() - interval '29 days' WHERE id = ${qa.quote(f29)};
        UPDATE audit_events SET created_at = now() - interval '366 days' WHERE id = ${qa.quote(t366)};`);
const present = (id) => qa.sql(`SELECT count(*) FROM audit_events WHERE id = ${qa.quote(id)}`) === "1";
t.ok([f31, f29, f0, t366, t31, t0].every(present), "six events in place before the task");
await qa.evidence("QA-S-039-retention-before", { free: free.org.id, team: team.org.id, f31, f29, f0, t366, t31, t0, at: new Date().toISOString() });
console.log(`waiting up to ${waitMin} min for the retention task`);

const until = Date.now() + waitMin * 60_000;
while (Date.now() < until && (present(f31) || present(t366))) await qa.sleep(30_000);
t.ok(!present(f31), "Free: the 31-day-old event is deleted (auditLogRetentionDays 30)");
t.ok(present(f29), "Free: the 29-day-old event is kept");
t.ok(present(f0), "Free: today's event is kept");
t.ok(!present(t366), "Team: the 366-day-old event is deleted (365)");
t.ok(present(t31), "Team: the 31-day-old event is kept");
t.ok(present(t0), "Team: today's event is kept");
process.exit(t.done() === "pass" ? 0 : 1);
