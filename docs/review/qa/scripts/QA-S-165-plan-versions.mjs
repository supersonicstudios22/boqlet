// QA-S-165 · Plan versions: now, at renewal, never; the impact preview (review D-18). On a hidden plan of its own
// (`qa-plan-ver-…`), never on the seeded plans; the plan is deleted at the end.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-165");
const q = qa.quote;
const planId = `qa-plan-ver-${qa.RUN}`.toLowerCase();
const base = { seats: 5, activeProjects: 10, maxModelVersionMb: 300, maxModelsPerBoq: 6, processingMinutesPerMonth: 1000, approvalWorkflow: true, shareLinks: true, exportWatermark: false };
const input = (extra = {}) => ({ name: "QA Versions", description: "QA-S-165 plan", public: false, defaultPlan: false, position: 900, entitlements: base, reason: "QA-S-165", ...extra });
const created = await qa.adminCall("POST", "/admin/plans", { id: planId, ...input() });
t.ok(created.status === 201 && created.body.version === 1, "a hidden plan of our own (version 1)", { status: created.status, version: created.body?.version });
const sub = (orgId) => qa.rows(`SELECT plan_id, plan_version, coalesce(next_plan_version::text,'') FROM subscriptions WHERE org_id = ${q(orgId)}`)[0];
const active = (orgId) => Number(qa.sql(`SELECT count(*) FROM projects WHERE org_id = ${q(orgId)} AND status = 'active' AND NOT sample`));
let X, Y, ownerX, ownerY;
try {
  ownerX = await qa.person("qa-plan-ver-x");
  ownerY = await qa.person("qa-plan-ver-y");
  X = await qa.createOrg(ownerX, `QA Plan Ver X ${qa.RUN}`, "qa-plan-ver-x");
  Y = await qa.createOrg(ownerY, `QA Plan Ver Y ${qa.RUN}`, "qa-plan-ver-y");
  for (const [o, w] of [[X, ownerX], [Y, ownerY]]) { await qa.cancelSampleParse(w, o.id); await qa.finishSetup(w, o.id); await qa.setPlan(o.id, planId); }
  for (let i = 1; i <= 4; i++) await qa.createProject(ownerX, X.id, `X project ${i}`);
  await qa.createProject(ownerY, Y.id, "Y project");

  // 1. Impact preview of activeProjects 3: counts X, changes nothing.
  const impact = await qa.adminCall("POST", `/admin/plans/${planId}/impact`, { entitlements: { ...base, activeProjects: 3 } });
  t.ok(impact.status === 200 && impact.body.orgs === 2 && impact.body.affected?.activeProjects === 1, "1. the impact preview: 2 orgs on the plan, 1 over 3 active projects", impact.body);
  const featureImpact = await qa.adminCall("POST", `/admin/plans/${planId}/impact`, { entitlements: { ...base, approvalWorkflow: false } });
  t.ok(featureImpact.body?.affected?.approvalWorkflow === 2, "turning a feature off: both orgs lose it", featureImpact.body);
  t.ok(sub(X.id)[1] === "1" && active(X.id) === 4, "the preview changed nothing", { sub: sub(X.id), active: active(X.id) });
  // UI: the editor's impact line
  const browser = await chromium.launch();
  const admin = await qa.platformAdmin();
  const actx = await qa.signedInContext(browser, admin);
  const page = await open(actx, `/admin/plans/${planId}`);
  const ready = await page.getByTestId("plan-limit-activeProjects").waitFor({ timeout: 15_000 }).then(() => true).catch(() => false);
  if (!ready) console.log("editor:", page.url(), (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 800), await page.locator("[data-testid^=plan-]").evaluateAll((els) => els.map((e) => e.dataset.testid).slice(0, 40)));
  await page.getByTestId("plan-limit-activeProjects").fill("3");
  const line = page.locator("[data-testid=plan-impact-line][data-key=activeProjects]");
  const shown = await line.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
  const lineText = shown ? (await line.innerText()).replace(/\s+/g, " ") : (await page.getByTestId("plan-impact").innerText().catch(() => "(no impact section)")).replace(/\s+/g, " ");
  t.ok(shown && /1/.test(lineText), "the plan editor shows the impact before saving", lineText);
  await qa.shot(page, "QA-S-165-impact", { fullPage: true });
  const apply = await page.getByTestId("plan-apply").locator("option").allInnerTexts().catch(() => []);
  t.ok(apply.length === 3, "the editor offers now, at renewal, never", apply);
  t.ok(problems(actx).length === 0, "no console errors on the plan editor", problems(actx));
  await browser.close();

  // 2. Save "never": both keep version 1; X keeps its 4 projects and can still make a fifth (old terms).
  const never = await qa.adminCall("PUT", `/admin/plans/${planId}`, input({ entitlements: { ...base, activeProjects: 3 }, apply: "never" }));
  t.ok(never.status === 200 && never.body.version === 2, "2. saved with never: version 2", { status: never.status, version: never.body?.version });
  t.ok(sub(X.id)[1] === "1" && sub(Y.id)[1] === "1" && active(X.id) === 4, "never: both orgs keep version 1, nothing locked", { X: sub(X.id), Y: sub(Y.id), active: active(X.id) });
  const fifth = await qa.call(ownerX, "POST", `/orgs/${X.id}/projects`, { name: "X project 5" });
  t.ok(fifth.status === 201, "X still has version 1's 10 projects", fifth.status);
  const billX = await qa.must(ownerX, "GET", `/orgs/${X.id}/billing`);
  const cardX = billX.plans.find((p) => p.id === planId);
  t.ok(cardX?.entitlements?.activeProjects === 10 && billX.planVersion === 1, "X's billing shows its version's limits (10), the hidden plan listed for its owner", { card: cardX?.entitlements?.activeProjects, planVersion: billX.planVersion });
  // A new org on the plan gets the current version.
  const ownerZ = await qa.person("qa-plan-ver-z");
  const Z = await qa.createOrg(ownerZ, `QA Plan Ver Z ${qa.RUN}`, "qa-plan-ver-z");
  await qa.cancelSampleParse(ownerZ, Z.id);
  await qa.setPlan(Z.id, planId);
  t.ok(sub(Z.id)[1] === "2", "an org newly put on the plan gets the current version", sub(Z.id));
  // Name and description reach every org at once.
  await qa.adminCall("PUT", `/admin/plans/${planId}`, input({ name: "QA Versions Renamed", description: "new words", entitlements: { ...base, activeProjects: 3 }, apply: "never" }));
  const billX2 = await qa.must(ownerX, "GET", `/orgs/${X.id}/billing`);
  const plansNow = (await qa.adminCall("GET", "/admin/plans")).body.plans.find((p) => p.id === planId);
  t.ok(billX2.plans.find((p) => p.id === planId)?.name === "QA Versions Renamed" && plansNow.version === 2 && sub(X.id)[1] === "1", "a name or description change reaches every org at once, no new version", { name: billX2.plans.find((p) => p.id === planId)?.name, version: plansNow.version });

  // 4. Move Y to the current version from its page.
  const since = qa.sql("SELECT now()");
  const moveY = await qa.adminCall("PUT", `/admin/orgs/${Y.id}/subscription`, { planId, reason: "QA-S-165 move to current" });
  const ya = qa.rows(`SELECT action, actor_kind, data::text FROM audit_events WHERE org_id = ${q(Y.id)} AND action = 'org.plan_version_changed' AND created_at >= ${q(since)}`);
  t.ok(moveY.status === 200 && sub(Y.id)[1] === "2" && ya.length === 1, "4. Y moved to version 2 from its page, audited org.plan_version_changed", { sub: sub(Y.id), audit: ya });

  // Renewal: version 3 at renewal; X gets a period end, Y has none (manual billing keeps its version).
  qa.sql(`UPDATE subscriptions SET current_period_end = now() + interval '10 days' WHERE org_id = ${q(X.id)}`);
  const ren = await qa.adminCall("PUT", `/admin/plans/${planId}`, input({ name: "QA Versions Renamed", entitlements: { ...base, activeProjects: 3, seats: 6 }, apply: "renewal" }));
  t.ok(ren.status === 200 && ren.body.version === 3, "saved at renewal: version 3", ren.body?.version);
  t.ok(sub(X.id)[2] === "3" && sub(X.id)[1] === "1", "X (with a period end) has version 3 pending at its renewal", sub(X.id));
  const billX3 = await qa.must(ownerX, "GET", `/orgs/${X.id}/billing`);
  t.ok(billX3.nextPlanVersion === 3, "X's billing says new terms apply from the next renewal", billX3.nextPlanVersion);
  t.ok(sub(Y.id)[1] === "2", "Y (no period end) keeps its version", sub(Y.id));

  // 3. Save "now": every org on the plan gets version 4 at once, downgrade rules applied to X (5 → 3 active).
  const sinceNow = qa.sql("SELECT now()");
  const now = await qa.adminCall("PUT", `/admin/plans/${planId}`, input({ name: "QA Versions Renamed", entitlements: { ...base, activeProjects: 3, seats: 7 }, apply: "now" }));
  t.ok(now.status === 200 && now.body.version === 4, "3. saved now: version 4", now.body?.version);
  t.ok([X, Y, Z].every((o) => sub(o.id)[1] === "4" && sub(o.id)[2] === ""), "now: every org on the plan is on version 4 (pending renewal cleared)", [X, Y, Z].map((o) => sub(o.id)));
  const locked = Number(qa.sql(`SELECT count(*) FROM projects WHERE org_id = ${q(X.id)} AND plan_locked_at IS NOT NULL`));
  t.ok(active(X.id) === 3 && locked === 2, "the downgrade rules ran: X has 3 active, 2 archived by the plan", { active: active(X.id), locked });
  const planAudit = qa.rows(`SELECT data->>'apply', data->>'version' FROM audit_events WHERE action = 'plan.updated' AND entity_id IS NULL AND data::text LIKE ${q(`%${planId}%`)} AND created_at >= ${q(sinceNow)}`);
  const planAudit2 = qa.rows(`SELECT count(*) FROM audit_events WHERE action = 'plan.updated' AND data::text LIKE ${q(`%${planId}%`)}`);
  t.ok(Number(planAudit2[0][0]) >= 4, "each plan change is audited plan.updated", { rows: planAudit2[0][0], last: planAudit });
  const versions = (await qa.adminCall("GET", "/admin/plans")).body.plans.find((p) => p.id === planId).versions;
  t.ok(versions?.length === 4 && versions[0].orgCount === 3, "the plan lists its 4 versions with the orgs on each", versions?.map((v) => ({ v: v.version, orgs: v.orgCount, apply: v.apply })));
} finally {
  for (const o of [X, Y].filter(Boolean)) await qa.setPlan(o.id, "free").catch(() => {});
  const zOrg = qa.sql(`SELECT org_id FROM subscriptions WHERE plan_id = ${q(planId)}`);
  for (const id of zOrg.split("\n").filter(Boolean)) await qa.setPlan(id, "free").catch(() => {});
  const del = await qa.adminCall("DELETE", `/admin/plans/${planId}`, { reason: "QA-S-165 done" });
  t.ok(del.status === 204, "the QA plan is deleted at the end", del.status);
}
process.exit(t.done() === "pass" ? 0 : 1);
