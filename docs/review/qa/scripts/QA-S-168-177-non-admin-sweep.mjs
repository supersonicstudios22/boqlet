// ADM area, all scenarios: a non-admin (an org owner, and a member) on every /admin/* API operation of openapi.yaml
// (with real ids of the owner's own org and bodies that would succeed for an admin) and every /admin route of the
// app: 404 (or the not-found page), never data, and nothing changes (BR-57).
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { admOrg, join, open } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-168-177-sweep");
const o = await admOrg("sweep", { plan: "team", withModel: false, people: { member: ["member", null] } });
const { org, owner, member } = o;
const yaml = await readFile(path.join(qa.ROOT, "packages", "api", "openapi.yaml"), "utf8");
// every /admin path and its methods (2-space path keys, 4-space method keys)
const ops = [];
let current = null;
for (const line of yaml.split("\n")) {
  const p = line.match(/^  (\/admin[^:]*):\s*$/);
  if (p) { current = p[1]; continue; }
  if (/^  \S/.test(line)) current = null;
  const m = current && line.match(/^    (get|post|put|patch|delete):/);
  if (m) ops.push([m[1].toUpperCase(), current]);
}
t.ok(ops.length >= 30, "openapi.yaml lists the admin operations", ops.length);
const ids = { orgId: org.id, planId: "team", userId: owner.id, requestId: "01a00000-0000-7000-8000-000000000001", messageId: "01a00000-0000-7000-8000-000000000002", announcementId: "01a00000-0000-7000-8000-000000000003", kind: "terms" };
const bodies = {
  "/admin/orgs/{orgId}": { status: "suspended", tags: ["x"], reason: "self" },
  "/admin/orgs/{orgId}/subscription": { planId: "enterprise", reason: "self-upgrade" },
  "/admin/orgs/{orgId}/entitlement-overrides": { overrides: { seats: 1000 }, reason: "self" },
  "/admin/orgs/{orgId}/notes": { text: "self note" },
  "/admin/plans": { id: `qa-adm-sweep-${qa.RUN}`, name: "x", public: true, defaultPlan: true, position: 1, entitlements: {}, reason: "x" },
  "/admin/plans/{planId}": { name: "Team hacked", public: true, defaultPlan: false, position: 1, entitlements: {}, reason: "x" },
  "/admin/plans/{planId}/impact": { entitlements: { seats: 1 } },
  "/admin/settings": { publicSignUp: true, reason: "x" },
  "/admin/legal/{kind}": { body: "# hacked", reason: "x" },
  "/admin/plan-requests/{requestId}/close": { reason: "x" },
  "/admin/support-messages/{messageId}": { handled: true },
  "/admin/announcements": { text: "hacked", level: "critical", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() },
  "/admin/announcements/{announcementId}": { text: "hacked", level: "critical", startsAt: new Date().toISOString(), endsAt: new Date(Date.now() + 3600_000).toISOString() },
};
const before = qa.sql(`SELECT o.status || '|' || coalesce(array_to_string(o.tags, ','), '') || '|' || s.plan_id || '|' || s.overrides::text FROM orgs o JOIN subscriptions s ON s.org_id = o.id WHERE o.id = ${qa.quote(org.id)}`)
  + qa.sql("SELECT public_sign_up::text FROM platform_settings") + qa.sql("SELECT name FROM plans WHERE id = 'team'");
const sweep = [];
for (const who of [["owner", owner], ["member", member]]) {
  for (const [method, route] of ops) {
    const url = route.replace(/\{(\w+)\}/g, (_, k) => ids[k]);
    const r = await qa.call(who[1], method, url, method === "GET" || method === "DELETE" ? (route === "/admin/plans/{planId}" && method === "DELETE" ? { reason: "x" } : undefined) : bodies[route] ?? {});
    const ok = r.status === 404 && r.body?.code === "not_found";
    sweep.push({ who: who[0], method, route, status: r.status, code: r.body?.code });
    if (!ok) t.ok(false, `${who[0]} ${method} ${route} → 404`, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  }
}
t.ok(sweep.every((s) => s.status === 404 && s.code === "not_found"), `every admin operation answers 404 not_found to the owner and the member (${sweep.length} calls)`);
const after = qa.sql(`SELECT o.status || '|' || coalesce(array_to_string(o.tags, ','), '') || '|' || s.plan_id || '|' || s.overrides::text FROM orgs o JOIN subscriptions s ON s.org_id = o.id WHERE o.id = ${qa.quote(org.id)}`)
  + qa.sql("SELECT public_sign_up::text FROM platform_settings") + qa.sql("SELECT name FROM plans WHERE id = 'team'");
t.ok(before === after, "nothing changed: the org's status, tags, plan, overrides, the settings and the Team plan", { before, after });
t.ok(qa.sql(`SELECT count(*) FROM plans WHERE id = ${qa.quote(`qa-adm-sweep-${qa.RUN}`)}`) === "0" && qa.sql("SELECT count(*) FROM announcements WHERE text = 'hacked'") === "0" && qa.sql(`SELECT count(*) FROM admin_notes WHERE org_id = ${qa.quote(org.id)}`) === "0", "no plan, announcement or note was made");
// a forged admin path spelling
for (const p of ["/admin/orgs/", "/ADMIN/orgs", "/admin/orgs.csv?x=1", "/admin//orgs"]) {
  const r = await qa.call(owner, "GET", p);
  t.ok(r.status === 404 || r.status === 400, `owner GET ${p} → 404/400, no data`, r.status);
}
// the app's routes
const routes = ["/admin", "/admin/funnel", "/admin/orgs", `/admin/orgs/${org.id}`, "/admin/users", "/admin/health", "/admin/plans", "/admin/plans/new", "/admin/plans/team", "/admin/settings", "/admin/support", "/admin/announcements", "/admin/vendors"];
const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, owner);
  const page = await ctx.newPage();
  const adminCalls = [];
  page.on("response", (r) => { if (/\/api\/v1\/admin\//.test(r.url())) adminCalls.push(r.status()); });
  for (const r of routes) {
    const text = await open(page, r);
    await page.waitForTimeout(300);
    const shown = await page.locator("body").innerText();
    t.ok(/not found|404/i.test(shown) && !/Revenue per month|Organisations by plan|Activation funnel|Platform settings|Support inbox|Ops dashboards/i.test(shown) && !shown.includes(owner.email), `owner at ${r.replace(org.id, "{id}")}: the not-found page, no console data`, shown.slice(0, 80).replace(/\s+/g, " "));
  }
  t.ok(adminCalls.every((s) => s === 404), "every /admin API call the pages made answered 404", adminCalls);
  await qa.shot(page, "QA-S-168-177-owner-admin-route");
  await ctx.close();
} finally {
  await browser.close();
}
await qa.evidence("QA-S-168-177-non-admin-sweep", { operations: ops.length, calls: sweep.length, statuses: [...new Set(sweep.map((s) => `${s.status} ${s.code}`))] });
process.exit(t.done() === "pass" ? 0 : 1);
