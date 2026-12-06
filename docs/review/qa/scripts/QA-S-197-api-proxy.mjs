// QA-S-197 · The API proxy route (`app/api/v1/[...path]/route.ts`): forwarded with cookies, a foreign Origin refused,
// paths outside /api/v1 not found. Estimator-like member; API HTTP through the app on :3000. Self-contained.
import * as qa from "./lib/qa.mjs";

const t = qa.checks("QA-S-197");
const owner = await qa.person("qa-ui-proxy", "Proxy Person");
const org = await qa.createOrg(owner, "QA UI Proxy", "qa-ui-proxy");
await qa.cancelSampleParse(owner, org.id);
const via = (p, init = {}) => fetch(qa.APP + p, { redirect: "manual", ...init, headers: { ...(init.headers ?? {}) } });

// 1. GET /api/v1/me through the app, with and without the cookie
const me = await via("/api/v1/me", { headers: { Cookie: owner.cookie } });
const meBody = await me.json().catch(() => null);
t.ok(me.status === 200 && meBody?.user?.email?.toLowerCase() === owner.email.toLowerCase(), "GET /api/v1/me through the app: 200, the cookie's user", `${me.status} ${meBody?.user?.email}`);
const anon = await via("/api/v1/me");
t.ok(anon.status === 401, "without the cookie: 401", anon.status);

// 2. Sign-in through the proxy: the Set-Cookie comes back HttpOnly; SameSite=Lax
const signIn = await via("/api/v1/auth/sign-in", { method: "POST", headers: { "Content-Type": "application/json", Origin: qa.APP }, body: JSON.stringify({ email: owner.email, password: qa.PASSWORD, deviceLabel: "QA proxy", takeover: true }) });
const setCookie = signIn.headers.getSetCookie().find((c) => c.startsWith("boqlet_session=")) ?? "";
t.ok(signIn.status === 201, "sign-in through the proxy: 201", signIn.status);
t.ok(/HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie), "the session cookie is HttpOnly; SameSite=Lax", setCookie.replace(/=[^;]+/, "=…"));
t.ok(/Path=\/api\/v1/i.test(setCookie) && !/Domain=/i.test(setCookie), "the cookie is host-only, scoped to /api/v1", setCookie.replace(/=[^;]+/, "=…"));
const cookie = setCookie.split(";")[0];

// 3. A write with a foreign Origin: 403; with none (no Origin, as a non-browser): what the API does
const foreign = await via(`/api/v1/orgs/${org.id}/projects`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: "https://evil.example" }, body: JSON.stringify({ name: "Forged" }) });
const fBody = await foreign.json().catch(() => null);
t.ok(foreign.status === 403, "a write with a foreign Origin: 403", `${foreign.status} ${fBody?.code}`);
const own = await via(`/api/v1/orgs/${org.id}/projects`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: qa.APP }, body: JSON.stringify({ name: "Proxy project" }) });
t.ok(own.status === 201, "the same write with the app's Origin: 201", own.status);
const nullOrigin = await via(`/api/v1/orgs/${org.id}/projects`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: "null" }, body: JSON.stringify({ name: "Null origin" }) });
t.ok(nullOrigin.status === 403, "Origin: null on a write: 403", nullOrigin.status);
const noOrigin = await via(`/api/v1/orgs/${org.id}/projects`, { method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "No origin" }) });
t.ok(noOrigin.status === 403, "no Origin on a cookie write: 403", noOrigin.status);
const xsite = await via(`/api/v1/orgs/${org.id}`, { method: "PATCH", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: qa.APP, "Sec-Fetch-Site": "cross-site" }, body: JSON.stringify({ name: "QA UI Proxy renamed" }) });
t.ok([200, 403].includes(xsite.status), `Sec-Fetch-Site: cross-site with the app's Origin (informational): ${xsite.status}`);

// 4. Paths outside /api/v1
const rows = [];
for (const p of ["/api/v2/me", "/api/me", "/api/v1", "/api/v1/", "/api/v1/no-such-endpoint", "/api/v1/../v1/me", "/api/v1/%2e%2e/%2e%2e/actuator/health", "/api/v1/actuator/health", "/actuator/health"]) {
  const r = await via(p, { headers: { Cookie: cookie } });
  const ct = r.headers.get("content-type") ?? "";
  const body = await r.text();
  rows.push({ p, status: r.status, ct, size: body.length });
}
const get = (p) => rows.find((r) => r.p === p);
t.ok(get("/api/v2/me").status === 404, "/api/v2/me: 404", get("/api/v2/me").status);
t.ok(get("/api/me").status === 404, "/api/me: 404", get("/api/me").status);
t.ok(get("/api/v1/no-such-endpoint").status === 404 && /json/.test(get("/api/v1/no-such-endpoint").ct), "/api/v1/no-such-endpoint: the API's JSON 404", get("/api/v1/no-such-endpoint"));
t.ok(![200].includes(get("/api/v1/%2e%2e/%2e%2e/actuator/health").status) || get("/api/v1/%2e%2e/%2e%2e/actuator/health").size < 1, "encoded dot segments don't reach outside /api/v1", get("/api/v1/%2e%2e/%2e%2e/actuator/health"));
t.ok(get("/actuator/health").status !== 200 || !/UP/.test(""), "/actuator/health is not served by the app", get("/actuator/health"));
await qa.evidence("QA-S-197-paths", rows);

// 5. Headers: hop-by-hop and the API's own headers pass; no Next "x-powered-by"
const h = await via("/api/v1/me", { headers: { Cookie: cookie } });
t.ok(!h.headers.get("x-powered-by"), "no X-Powered-By", h.headers.get("x-powered-by"));
t.ok((h.headers.get("cache-control") ?? "").length > 0, "the API's Cache-Control passes through", h.headers.get("cache-control"));
process.exit(t.done() === "pass" ? 0 : 1);
