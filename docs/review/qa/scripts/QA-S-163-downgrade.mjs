// QA-S-163 · Downgrade (review D-17): projects archived by the plan, the banner, writes refused, the swap, seats,
// and the upgrade that restores them (most recent first; a person's archive stays).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { invitationToken, open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-163");
const q = qa.quote;
const owner = await qa.person("qa-plan-down-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Team Down ${qa.RUN}`, "qa-plan-team");
await qa.cancelSampleParse(owner, org.id);
await qa.setPlan(org.id, "team");
await qa.finishSetup(owner, org.id);
const P = [];
for (const name of ["Oldest", "Middle", "Newest"]) P.push(await qa.createProject(owner, org.id, `Down ${name}`));
const joinAs = async (prefix, role, projects) => {
  const p = await qa.person(prefix, prefix);
  const inv = await qa.must(owner, "POST", `/orgs/${org.id}/invitations`, { email: p.email, role, ...(projects ? { projects } : {}) });
  await qa.must(p, "POST", `/invitations/${invitationToken(inv.id)}/accept`);
  return p;
};
const admin = await joinAs("qa-plan-down-admin", "admin");
const lead = await joinAs("qa-plan-down-lead", "member", P.map((p) => ({ projectId: p.id, role: "lead" })));
const est = await joinAs("qa-plan-down-est", "member", [{ projectId: P[0].id, role: "estimator" }]);
// Last activity known: Oldest 3 days ago, Middle 2, Newest 1 (activity = latest audit row of the project, else updated_at).
P.forEach((p, i) => qa.sql(`UPDATE audit_events SET created_at = now() - interval '${3 - i} days' WHERE project_id = ${q(p.id)};
  UPDATE projects SET updated_at = now() - interval '${3 - i} days' WHERE id = ${q(p.id)}`));
const since = qa.sql("SELECT now()");

// 1. The admin moves the org to Free.
await qa.setPlan(org.id, "free");
const st = () => Object.fromEntries(qa.rows(`SELECT name, status || CASE WHEN plan_locked_at IS NOT NULL THEN '+locked' ELSE '' END FROM projects WHERE org_id = ${q(org.id)} AND NOT sample`));
const s1 = st();
t.ok(s1["Down Newest"] === "active" && s1["Down Middle"] === "archived+locked" && s1["Down Oldest"] === "archived+locked", "1. the two least recently active are archived by the plan, the newest stays active", s1);
// 2. Projects, banner, notifications, audit
const list = await qa.must(owner, "GET", `/orgs/${org.id}/projects`);
const listed = (list.items ?? list).filter((p) => !p.sample).map((p) => ({ name: p.name, status: p.status, lockedByPlan: p.lockedByPlan }));
t.ok(listed.filter((p) => p.lockedByPlan).length === 2, "the project list marks them lockedByPlan", listed);
const locks = qa.rows(`SELECT actor_kind FROM audit_events WHERE org_id = ${q(org.id)} AND action = 'project.locked' AND created_at >= ${q(since)}`);
t.ok(locks.length === 2 && locks.every(([k]) => k === "system"), "project.locked audited twice (system)", locks);
for (const [who, label, expect] of [[owner, "owner", true], [admin, "admin", true], [lead, "lead", false]]) {
  const ns = (await qa.must(who, "GET", "/notifications?limit=50")).items.filter((n) => (n.kind ?? n.type) === "plan.projects_locked");
  t.ok(expect ? ns.length === 1 : ns.length === 0, `${label} ${expect ? "gets" : "doesn't get"} plan.projects_locked`, ns.map((n) => n.params));
}
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, lead);
const pages = {};
for (const route of [`/${org.slug}/projects`, `/${org.slug}`, `/${org.slug}/projects/${P[2].id}`, `/${org.slug}/library`]) {
  const pg = await open(ctx, route);
  pages[route] = (await pg.getByTestId("plan-banner").innerText().catch(() => "")).replace(/\s+/g, " ");
  if (route.endsWith("/projects")) await qa.shot(pg, "QA-S-163-banner-projects");
  await pg.close();
}
t.ok(Object.values(pages).every((b) => /read-only/i.test(b) || /2/.test(b)), "a banner on every page of the org (projects read-only, seats over)", pages);
t.ok(Object.values(pages).every((b) => /seat/i.test(b)), "the banner also says the org uses more seats than its plan (4 of 1)", Object.values(pages)[0]);
const lockedPage = await open(ctx, `/${org.slug}/projects/${P[1].id}`);
const lockedText = (await lockedPage.locator("main").innerText()).replace(/\s+/g, " ");
t.ok(/read-only: the organisation has more active projects than its plan allows/.test(lockedText), "a locked project says why it is read-only", lockedText.slice(0, 300));
await qa.shot(lockedPage, "QA-S-163-locked-project");

// 3. Writes to a read-only project
const w1 = await qa.call(lead, "POST", `/projects/${P[1].id}/models`, { name: "New model", discipline: "architecture" });
const w2 = await qa.call(lead, "PATCH", `/projects/${P[1].id}`, { name: "Renamed" });
const w3 = await qa.call(lead, "POST", `/projects/${P[1].id}/boqs`, { name: "BoQ", inputs: {} });
t.ok([w1, w2, w3].every((w) => w.status === 409 && w.body?.code === "project_archived"), "writes to a plan-archived project: 409 project_archived", [w1, w2, w3].map((w) => `${w.status} ${w.body?.code}`));
const r1 = await qa.call(est, "GET", `/projects/${P[0].id}`);
t.ok(r1.status === 200, "a member still reads a read-only project", r1.status);

// 4. The swap: a lead can't unarchive while full; archives the writable one, then unarchives a read-only one.
const full = await qa.call(lead, "POST", `/projects/${P[1].id}/unarchive`);
t.ok(full.status === 402 && full.body?.details?.limit === "activeProjects", "unarchive without room: 402", full.body);
await qa.must(lead, "POST", `/projects/${P[2].id}/archive`);
const swap = await qa.call(lead, "POST", `/projects/${P[0].id}/unarchive`);
const s4 = st();
t.ok(swap.status === 200 && s4["Down Oldest"] === "active" && s4["Down Newest"] === "archived", "the swap: Newest archived by the lead (a person's archive), Oldest writable", { status: swap.status, s4 });
const w4 = await qa.call(lead, "POST", `/projects/${P[0].id}/models`, { name: "After swap", discipline: "architecture" });
t.ok(w4.status === 201, "the unlocked project takes writes", w4.status);

// 5. Invite someone while over seats (4 of 1)
const inv = await qa.call(owner, "POST", `/orgs/${org.id}/invitations`, { email: qa.email("qa-plan-down-new"), role: "member" });
t.ok(inv.status === 402 && inv.body?.details?.limit === "seats", "an invitation is refused while over seats", inv.body);
const estRead = await qa.call(est, "GET", `/orgs/${org.id}/projects`);
t.ok(estRead.status === 200, "members keep access", estRead.status);

// 6. Back to Team: the plan-archived one returns, the person's archive stays.
const since2 = qa.sql("SELECT now()");
await qa.setPlan(org.id, "team");
const s6 = st();
t.ok(s6["Down Middle"] === "active" && s6["Down Newest"] === "archived" && s6["Down Oldest"] === "active", "back on Team: the plan-archived project is writable again; the lead's archive stays", s6);
const unl = qa.rows(`SELECT p.name FROM audit_events a JOIN projects p ON p.id = a.entity_id WHERE a.org_id = ${q(org.id)} AND a.action = 'project.unlocked' AND a.created_at >= ${q(since2)} ORDER BY a.created_at`);
t.ok(unl.length === 1 && unl[0][0] === "Down Middle", "project.unlocked audited for it", unl);
const after = await open(ctx, `/${org.slug}/projects`);
const bannerAfter = await after.getByTestId("plan-banner").count();
t.ok(bannerAfter === 0, "no banner once back on Team", bannerAfter);

// Most recent first when room is partial: Free again (2 locked), then an override of 2 → only the more recent returns.
await qa.must(owner, "POST", `/projects/${P[2].id}/unarchive`);
P.forEach((p, i) => qa.sql(`UPDATE audit_events SET created_at = now() - interval '${3 - i} days' WHERE project_id = ${q(p.id)}`));
await qa.setPlan(org.id, "free");
const s7 = st();
await qa.setOverrides(org.id, { activeProjects: 2 });
const s8 = st();
t.ok(s7["Down Newest"] === "active" && s8["Down Middle"] === "active" && s8["Down Oldest"] === "archived+locked", "a raised limit with room for one more returns the most recently active first", { s7, s8 });
await qa.setOverrides(org.id, { activeProjects: null });

const probs = problems(ctx);
t.ok(probs.length === 0, "no console errors", probs);
await browser.close();
await qa.setPlan(org.id, "team");
process.exit(t.done() === "pass" ? 0 : 1);
