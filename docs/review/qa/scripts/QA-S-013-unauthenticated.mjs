// QA-S-013: an unauthenticated visitor on every operation of packages/api/openapi.yaml (the list is generated from
// the yaml) and on every route of apps/app/app (the list is generated from the page files).
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";

const t = qa.checks("QA-S-013");
const yaml = createRequire(import.meta.url)("js-yaml");
const spec = yaml.load(readFileSync(path.join(qa.ROOT, "packages/api/openapi.yaml"), "utf8"));
// public by the plan: /auth/* sign-in, sign-up, reset, setup, SSO; /public/shares/*; /legal/*; /support read;
// /invitations/{token} preview; /webhooks/billing/*; /scim/v2/* (its own token); /plans.
const isPublic = (method, p, op) => (op.security && op.security.length === 0)
  || p.startsWith("/public/") || p.startsWith("/legal/") || p.startsWith("/webhooks/") || p.startsWith("/scim/")
  || (method === "get" && ["/support", "/plans", "/invitations/{token}", "/auth/sign-up"].includes(p));
const fill = (p) => p.replace(/\{([^}]+)\}/g, (_, name) => ({
  token: "qa-unknown-token-0000000000000000", domain: "example.test", kind: "terms", provider: "stub",
  guid: "3ZYW59sxj8lei475l7EhLU", section: "general", model: randomUUID(),
}[name] ?? randomUUID()));
const ops = [];
for (const [p, item] of Object.entries(spec.paths)) for (const [m, op] of Object.entries(item)) {
  if (!["get", "post", "put", "patch", "delete"].includes(m)) continue;
  ops.push({ method: m.toUpperCase(), path: p, id: op.operationId, public: isPublic(m, p, op) });
}
const guarded = ops.filter((o) => !o.public);
t.ok(ops.length >= 263, `${ops.length} operations in openapi.yaml, ${guarded.length} need a session`);
const wrong = [];
const results = [];
for (const o of guarded) {
  const url = fill(o.path);
  const body = ["POST", "PUT", "PATCH"].includes(o.method) ? {} : undefined;
  const r = await qa.call(null, o.method, url, body, { timeoutMs: 15000 }).catch((e) => ({ status: `error ${e.name}`, body: null }));
  results.push({ op: o.id, method: o.method, path: o.path, status: r.status, code: r.body?.code });
  if (r.status !== 401 || r.body?.code !== "unauthenticated") wrong.push(`${o.id} ${o.method} ${o.path} → ${r.status} ${r.body?.code ?? ""}`);
}
t.ok(wrong.length === 0, `every guarded operation answers 401 unauthenticated (${guarded.length - wrong.length}/${guarded.length})`, wrong);
const admin = results.filter((r) => r.path.startsWith("/admin/"));
t.ok(admin.length > 20 && admin.every((r) => r.status === 401), `/admin/* answers 401 without a session (${admin.length} ops)`);
// the same writes without the app's Origin: refused before the session check
const noOrigin = await fetch(`${qa.API}/orgs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
t.ok([401, 403].includes(noOrigin.status), "a write without Origin and without a session is refused", noOrigin.status);
// a forged cookie and the encoded admin path (TF-011)
const forged = await qa.call({ cookie: "boqlet_session=forged-value-1234567890" }, "GET", "/me");
t.ok(forged.status === 401, "a forged session cookie → 401", forged.status);
const encoded = await qa.call(null, "GET", "/%61dmin/orgs");
t.ok(encoded.status === 401, "GET /api/v1/%61dmin/orgs → 401", encoded.status);
// SCIM without its token
const scim = await qa.call(null, "GET", "/scim/v2/Users");
t.ok(scim.status === 401, "SCIM without a token → 401", `${scim.status} ${JSON.stringify(scim.body).slice(0, 80)}`);
// the public reads still work signed out
for (const p of ["/plans", "/support", "/legal/terms", "/legal/privacy", "/auth/sign-up"]) {
  const r = await qa.call(null, "GET", p);
  t.ok(r.status === 200, `public GET ${p} → 200`, r.status);
}
const share = await qa.call(null, "GET", "/public/shares/qa-unknown-token-0000000000000000");
t.ok(share.status === 404, "an unknown share token → 404", share.status);
const inv = await qa.call(null, "GET", "/invitations/qa-unknown-token-0000000000000000");
t.ok(share.status === 404 && [404, 410].includes(inv.status), "an unknown invitation token → 404", inv.status);
await qa.evidence("QA-S-013-api-sweep", { operations: ops.length, guarded: guarded.length, wrong, byStatus: results.reduce((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {}) });

// ---------------------------------------------------------------------------------------------------- routes
const appDir = path.join(qa.ROOT, "apps/app/app");
const pages = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const full = path.join(dir, f);
    if (statSync(full).isDirectory()) walk(full);
    else if (f === "page.tsx") pages.push(path.relative(appDir, dir).replaceAll("\\", "/"));
  }
})(appDir);
const routeOf = (rel) => "/" + rel.split("/").filter((s) => !/^\(.*\)$/.test(s)).map((s) => ({
  "[org]": "qa-auth-nobody", "[kind]": "rule_set", "[section]": "general", "[area]": "vendor", "[[...segments]]": "", "[[...rest]]": "",
  "[token]": "qa-unknown-token-0000000000000000",
}[s] ?? (/^\[.*\]$/.test(s) ? randomUUID() : s))).filter(Boolean).join("/");
const PUBLIC = [/^\/$/, /^\/terms$/, /^\/privacy$/, /^\/s\//, /^\/sign-in/, /^\/sign-up/, /^\/reset-password/, /^\/invite\//, /^\/sso\/callback/, /^\/session-conflict/];
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, null);
const page = await ctx.newPage();
const routeWrong = [];
const routes = [...new Set(pages.map(routeOf))];
t.ok(pages.length >= 59 && routes.length >= 55, `${pages.length} page files, ${routes.length} distinct URLs (filled segments can coincide)`);
for (const r of routes) {
  await page.goto(`${qa.APP}${r}`, { waitUntil: "domcontentloaded" }).catch(() => {});
  const pub = PUBLIC.some((re) => re.test(r));
  if (pub) {
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    const u = new URL(page.url());
    // /session-conflict sends a signed-out visitor to sign in, which is right for it
    const ok = r === "/session-conflict" ? true : (u.pathname === r || (r === "/" && u.pathname === "/"));
    if (!ok) routeWrong.push(`public ${r} → ${u.pathname}${u.search}`);
  } else {
    await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 15000 }).catch(() => {});
    const u = new URL(page.url());
    const returnTo = u.searchParams.get("returnTo");
    if (!u.pathname.startsWith("/sign-in") || returnTo !== r) routeWrong.push(`${r} → ${u.pathname}?returnTo=${returnTo}`);
    const body = await page.locator("body").innerText().catch(() => "");
    if (/qa-auth-nobody/.test(body)) routeWrong.push(`${r} shows the requested org slug before signing in`);
  }
}
t.ok(routeWrong.length === 0, "every app and admin route sends to /sign-in with returnTo; public routes open", routeWrong);
await page.goto(`${qa.APP}/qa-auth-nobody/projects`);
await page.waitForURL((u) => u.pathname.startsWith("/sign-in"), { timeout: 15000 }).catch(() => {});
await qa.shot(page, "QA-S-013-redirect");
const problems = ctx.qa.problems().filter((p) => !/status of 40[134]/.test(p.text));
t.ok(problems.length === 0, "no console errors other than 401/403/404 answers, no 5xx", problems.slice(0, 5));
await qa.evidence("QA-S-013-routes", { routes, wrong: routeWrong });
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
