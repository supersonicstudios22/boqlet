// Shared helpers for the QA run's scenario scripts (docs/review/QA-PLAN.md, docs/review/qa/README.md).
// Plain Node 22+ (global fetch), no build step. Every script makes its own people and orgs with a unique
// run tag, so scripts never share state and can be re-run on the same stack (nothing is cleaned up by the
// stack itself; scripts archive or delete what they make where the scenario allows).
//
//   import * as qa from "./lib/qa.mjs";
//   const admin = await qa.platformAdmin();
//   const owner = await qa.person("qa-auth-owner");            // account + signed-in session
//   const org = await qa.createOrg(owner, "QA Auth Firm");      // on Free unless you call qa.setPlan
//   await qa.setPlan(admin, org.id, "team");
//
// Environment: QA_API (default http://localhost:8080/api/v1), QA_APP (default http://localhost:3000),
// QA_MAIL (default http://localhost:8025).
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "..", "..", "..", "..", "..").replace(/^[a-z]:/, (d) => d.toUpperCase());
export const API = (process.env.QA_API ?? "http://localhost:8080/api/v1").replace(/\/$/, "");
export const APP = (process.env.QA_APP ?? "http://localhost:3000").replace(/\/$/, "");
export const MAIL = (process.env.QA_MAIL ?? "http://localhost:8025").replace(/\/$/, "");
export const SAMPLES = path.join(ROOT, "docs", "review", "_samples");
export const EDGE = path.join(SAMPLES, "edge");
export const SCREENSHOTS = path.join(ROOT, "docs", "review", "qa", "screenshots");
export const PASSWORD = process.env.QA_PASSWORD ?? "qa-run-password-2026-12-06";
const COMPOSE = path.join(ROOT, "ops", "local", "compose.yaml");

/** A short unique tag for this script run: addresses and slugs carry it so re-runs never collide. */
export const RUN = `${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
export const tag = (prefix) => `${prefix}-${RUN}`;
export const email = (prefix) => `qa+${prefix}-${RUN}@example.test`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const SAMPLE = {
  S01: "S01-wall-with-opening-and-window.ifc",
  S02: "S02-column-straight-rectangle-tessellation.ifc",
  S03: "S03-simple-scene-architecture-ifc2x3.ifc",
  S04: "S04-simple-scene-structural-ifc4x3.ifc",
  S05: "S05-duplex-architecture-ifc2x3.ifc",
  S06: "S06-duplex-mep-ifc2x3.ifc",
  S07: "S07-revit-arc-ifc4.ifc",
  S08: "S08-revit-str-ifc4.ifc",
  S09: "S09-samplehouse-ifc4.ifc",
  S10: "S10-schependomlaan-planning-ifc2x3-65mb.ifc",
  S11: "S11-ios-1948-wall-wrong-geometry.ifc",
  S12: "S12-ios-478-walls-missing-subtractions.ifc",
  S13: "S13-truncated-duplex.ifc",
  S14: "S14-not-an-ifc.ifc",
  S15: "S15-renga-arch-cyrillic-ifc4.ifc",
  S16: "S16-allplan-2017-unit-scale-error-ifc2x3.ifc",
  S17: "S17-revit-arc-ifc4-fireratingadded.ifc",
  S18: "S18-compare-by-guid-rev1-ifc2x3.ifc",
  S19: "S19-compare-by-guid-rev2-ifc2x3.ifc",
  S20: "S20-bsdd-references-example-ifc2x3-376mib.ifc",
};
/** The path of a sample by id (S01…S14) or of an edge file by its file name (E01-S01.ifczip…). */
export const samplePath = (id) => (SAMPLE[id] ? path.join(SAMPLES, SAMPLE[id]) : path.join(EDGE, id));

// ---------------------------------------------------------------------------------------------- database

export const quote = (s) => `'${String(s).replaceAll("'", "''")}'`;

/** One SQL script on the local stack's database; psql's unaligned output (rows on lines, fields by `|`). */
export function sql(query) {
  const res = spawnSync("docker", ["compose", "-f", COMPOSE, "exec", "-T", "db",
    "psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-U", "boqlet", "-d", "boqlet"], { input: query, encoding: "utf8", cwd: ROOT });
  if (res.error) throw new Error(`docker not found: ${res.error.message}`);
  if (res.status !== 0) throw new Error(`the database refused the query: ${res.stderr.trim()}`);
  return res.stdout.trim();
}

/** Rows of a query as arrays of strings. */
export const rows = (query) => sql(query).split("\n").filter(Boolean).map((l) => l.split("|"));

/**
 * Forgets the per-address sign-in counters only (every agent signs in from the same Docker address). Never the
 * per-account buckets, which QA-S-004 tests. Call it when a sign-in answers 429 for a reason that isn't your test.
 */
export const forgetAddressLimits = () => sql("DELETE FROM native_auth_limits WHERE bucket LIKE 'source%'");

// --------------------------------------------------------------------------------------------- HTTP / API

/**
 * One API call. `who` is a session from `signIn`/`person` (or null for anonymous). Answers
 * { status, body (parsed JSON or text), headers }. Never throws on an HTTP status; throws on network errors.
 */
export async function call(who, method, route, body, extra = {}) {
  const headers = { Origin: APP, ...(extra.headers ?? {}) };
  if (who?.cookie) headers.Cookie = who.cookie;
  let payload;
  if (body !== undefined && body !== null) {
    if (body instanceof Uint8Array || body instanceof Blob || typeof body === "string") payload = body;
    else { payload = JSON.stringify(body); headers["Content-Type"] = "application/json"; }
  }
  const url = route.startsWith("http") ? route : `${API}${route}`;
  const res = await fetch(url, { method, headers, body: payload, redirect: "manual", signal: AbortSignal.timeout(extra.timeoutMs ?? 120_000) });
  const text = await res.text();
  let parsed = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  return { status: res.status, body: parsed, headers: res.headers };
}

/** As `call`, but throws unless the status is one of `ok` (default any 2xx). Answers the body. */
export async function must(who, method, route, body, ok) {
  const r = await call(who, method, route, body);
  const good = ok ? [].concat(ok).includes(r.status) : r.status >= 200 && r.status < 300;
  if (!good) throw new Error(`${method} ${route} answered ${r.status}: ${typeof r.body === "string" ? r.body : JSON.stringify(r.body)}`);
  return r.body;
}

// ---------------------------------------------------------------------------------------- people, sessions

/** A one-hour setup link for `address`, as `npm run local:user` issues one; the raw token. */
export function setupToken(address) {
  const token = randomBytes(32).toString("base64url");
  const digest = createHash("sha256").update(token).digest("hex");
  sql(`INSERT INTO native_setup_links (email, token_hash, expires_at, purpose)
       VALUES (${quote(address)}, ${quote(digest)}, now() + interval '1 hour', 'setup')
       ON CONFLICT (email) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, purpose = excluded.purpose`);
  return token;
}

/** Makes an account (setup link + password, terms accepted); answers its user id. */
export async function createAccount(address, name = address.split("@")[0], password = PASSWORD) {
  for (let i = 0; i < 20; i++) {
    const r = await call(null, "POST", "/auth/set-password", { token: setupToken(address), password, name, acceptTerms: true });
    if (r.status === 204) return sql(`SELECT id FROM users WHERE lower(email) = ${quote(address.toLowerCase())} AND deleted_at IS NULL`);
    if (r.status === 429) { forgetAddressLimits(); await sleep(300); continue; }
    throw new Error(`set-password for ${address} answered ${r.status}: ${JSON.stringify(r.body)}`);
  }
  throw new Error(`set-password for ${address} kept answering 429`);
}

/**
 * Signs in natively; answers a session { email, cookie, sessionId, password }. With `takeover` (the default) it
 * replaces the person's other session (BR-54, one active session); QA-S-006/007 call /auth/sign-in themselves.
 */
export async function signIn(address, password = PASSWORD, deviceLabel = "QA run", takeover = true) {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`${API}/auth/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: APP },
      body: JSON.stringify({ email: address, password, deviceLabel, ...(takeover ? { takeover: true } : {}) }),
    });
    if (res.status === 429) { forgetAddressLimits(); await sleep(300); continue; }
    const text = await res.text();
    if (res.status !== 201) throw new Error(`sign-in ${address} answered ${res.status}: ${text}`);
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("boqlet_session="))?.split(";")[0];
    let body = null; try { body = JSON.parse(text); } catch { /* */ }
    return { email: address, password, cookie, sessionId: body?.session?.id ?? body?.id, signInBody: body };
  }
  throw new Error(`sign-in ${address} kept answering 429`);
}

/** A new person with an account and an open session: { email, id, cookie, ... }. */
export async function person(prefix, name) {
  const address = email(prefix);
  const id = await createAccount(address, name ?? prefix);
  const session = await signIn(address);
  return { ...session, id, name: name ?? prefix };
}

let adminSession;
/** The QA platform admin (one per stack, `qa-platform-admin@example.test`), signed in; made on first use. */
export async function platformAdmin() {
  if (adminSession) return adminSession;
  const address = "qa-platform-admin@example.test";
  const exists = sql(`SELECT id FROM users WHERE lower(email) = ${quote(address)} AND deleted_at IS NULL`);
  const id = exists || (await createAccount(address, "QA Platform Admin"));
  sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${quote(id)}`);
  // Signing in takes over the admin's other session: other agents' admin cookies then answer 401. Re-sign on 401.
  adminSession = { ...(await signIn(address, PASSWORD, `QA admin ${RUN}`)), id };
  return adminSession;
}

/** An admin call that re-signs once if another agent's sign-in took the admin session over. */
export async function adminCall(method, route, body) {
  let admin = await platformAdmin();
  let r = await call(admin, method, route, body);
  if (r.status === 401) { adminSession = undefined; admin = await platformAdmin(); r = await call(admin, method, route, body); }
  return r;
}

// ---------------------------------------------------------------------------------------- orgs and plans

export async function createOrg(owner, name, slugPrefix = "qa") {
  return must(owner, "POST", "/orgs", { name, slug: tag(slugPrefix).toLowerCase().slice(0, 40).replace(/-+$/, "") });
}

/**
 * Cancels the queued parse of the sample Duplex project every new org gets (OrgController.createOrg). The engine
 * runs one job at a time for every agent: call this right after `createOrg` unless the scenario uses the sample.
 */
export async function cancelSampleParse(owner, orgId) {
  const jobs = rows(`SELECT id FROM jobs WHERE org_id = ${quote(orgId)} AND type = 'parse' AND status = 'queued'`);
  for (const [id] of jobs) await call(owner, "POST", `/jobs/${id}/cancel`);
  return jobs.length;
}

/** Marks the org's setup wizard finished (as `npm run local:demo`), so its pages don't redirect to /{org}/setup. */
export const finishSetup = (owner, orgId) => must(owner, "PUT", `/orgs/${orgId}/setup`, { status: "done", step: "review" });

/** Puts an org on a plan (free, professional, team, enterprise) as the platform admin. */
export async function setPlan(orgId, planId) {
  const r = await adminCall("PUT", `/admin/orgs/${orgId}/subscription`, { planId, reason: "QA run" });
  if (r.status >= 300) throw new Error(`setPlan answered ${r.status}: ${JSON.stringify(r.body)}`);
}

/** Entitlement overrides (seats, activeProjects, …), merged with the org's current ones. */
export async function setOverrides(orgId, overrides) {
  const current = (await adminCall("GET", `/admin/orgs/${orgId}`)).body?.overrides ?? {};
  const r = await adminCall("PUT", `/admin/orgs/${orgId}/entitlement-overrides`, { overrides: { ...current, ...overrides }, reason: "QA run" });
  if (r.status >= 300) throw new Error(`setOverrides answered ${r.status}: ${JSON.stringify(r.body)}`);
}

/**
 * Adds an existing account to an org with a role, through an invitation accepted by that person
 * (the product's own path). `roles` e.g. { orgRole: "member", projects: [{ projectId, role: "estimator" }] }.
 * Falls back to nothing: if the invite body differs, read createInvitation in packages/api/openapi.yaml.
 */
export async function invite(inviter, orgId, address, body) {
  return call(inviter, "POST", `/orgs/${orgId}/invitations`, { email: address, ...body });
}

// --------------------------------------------------------------------------------- projects, models, runs

export const createProject = (who, orgId, name, extra = {}) => must(who, "POST", `/orgs/${orgId}/projects`, { name, ...extra });
export const createModel = (who, projectId, name, discipline = "architecture") =>
  must(who, "POST", `/projects/${projectId}/models`, { name, discipline });

/** Registers a version, PUTs the bytes to the signed URL, completes it. Answers { version, complete } bodies. */
export async function uploadVersion(who, modelId, filePath, fileName = path.basename(filePath)) {
  const bytes = new Uint8Array(await readFile(filePath));
  const created = await call(who, "POST", `/models/${modelId}/versions`, { fileName, sizeBytes: bytes.byteLength });
  if (created.status !== 201) return { created };
  const { version, upload } = created.body;
  const put = await fetch(upload.url, { method: upload.method, headers: upload.headers, body: new Blob([bytes]) });
  if (!put.ok) return { created, put: put.status };
  const complete = await call(who, "POST", `/model-versions/${version.id}/complete`, {});
  return { created, version, complete };
}

/** Polls a version until it leaves awaiting_upload/queued/processing. Answers the version body. */
export async function waitVersion(who, versionId, timeoutMs = 600_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = (await call(who, "GET", `/model-versions/${versionId}`)).body;
    if (v && !["queued", "processing", "awaiting_upload"].includes(v.status)) return v;
    if (Date.now() > until) throw new Error(`version ${versionId} still ${v?.status}`);
    await sleep(1000);
  }
}

/** A model with one ready version of `sample` (S01…, or an edge file name). Answers { model, version }. */
export async function modelWith(who, projectId, sample, name = sample, discipline = "architecture") {
  const model = await createModel(who, projectId, name, discipline);
  const up = await uploadVersion(who, model.id, samplePath(sample), SAMPLE[sample] ?? sample);
  if (!up.version) throw new Error(`upload of ${sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  const version = await waitVersion(who, up.version.id);
  return { model, version };
}

/** The org's latest published version id of a shipped or custom preset by slug and kind. */
export async function presetVersion(who, orgId, kind, slug) {
  const list = await must(who, "GET", `/orgs/${orgId}/presets?kind=${kind}`);
  const p = (list.items ?? list).find((x) => x.slug === slug);
  return p?.latestPublishedVersion?.id;
}

export const createBoq = (who, projectId, name, inputs = {}) => must(who, "POST", `/projects/${projectId}/boqs`, { name, inputs });

/** Starts a run on a revision; answers the start body ({ run, … }). */
export const generateRun = (who, revisionId) => must(who, "POST", `/revisions/${revisionId}/runs`);

/** Polls a run until it leaves queued/running. */
export async function waitRun(who, runId, timeoutMs = 900_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const r = (await call(who, "GET", `/runs/${runId}`)).body;
    if (r && !["queued", "running"].includes(r.status)) return r;
    if (Date.now() > until) throw new Error(`run ${runId} still ${r?.status}`);
    await sleep(1000);
  }
}

/** Every line of a run (follows the page cursor). */
export async function allLines(who, runId) {
  const out = [];
  let cursor;
  for (;;) {
    const page = await must(who, "GET", `/runs/${runId}/lines${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
    out.push(...(page.items ?? []));
    cursor = page.nextCursor;
    if (!cursor) return out;
  }
}

// ------------------------------------------------------------------------------------------------- email

/** MailHog messages to an address, newest first: [{ subject, body (decoded text), html, raw }]. */
export async function mailsTo(address) {
  const res = await fetch(`${MAIL}/api/v2/search?kind=to&query=${encodeURIComponent(address)}&limit=50`);
  const data = await res.json();
  return (data.items ?? []).map((m) => {
    const header = (k) => (m.Content.Headers[k] ?? [""])[0];
    const parts = m.MIME?.Parts ?? [{ Body: m.Content.Body, Headers: m.Content.Headers }];
    const decode = (p) => {
      const enc = (p.Headers?.["Content-Transfer-Encoding"] ?? [""])[0].toLowerCase();
      if (enc === "base64") return Buffer.from(p.Body.replace(/\s+/g, ""), "base64").toString("utf8");
      if (enc === "quoted-printable") return Buffer.from(p.Body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), "latin1").toString("utf8");
      return p.Body;
    };
    const text = parts.map(decode).join("\n");
    return { subject: header("Subject"), to: header("To"), body: text, raw: m };
  });
}

/** Waits for a mail to `address` whose subject or body matches `re`; answers it. */
export async function waitMail(address, re = /./, timeoutMs = 90_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const hit = (await mailsTo(address)).find((m) => re.test(m.subject) || re.test(m.body));
    if (hit) return hit;
    if (Date.now() > until) throw new Error(`no mail to ${address} matching ${re}`);
    await sleep(1000);
  }
}

/** The first app link in a mail body (invitation, reset, sign-up). */
export const linkIn = (mail) => (mail.body.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []).find((u) => u.includes("token") || u.includes("/invite") || u.includes("/sign-")) ?? null;

// ------------------------------------------------------------------------------------------- browser (UI)

/**
 * A Playwright browser context signed in as `who` (its session cookie on localhost), with collectors for
 * console errors, page errors and failed requests: `ctx.qa.problems()` lists them.
 *   import { chromium } from "playwright";  (resolve from the repository root's node_modules)
 */
export async function signedInContext(browser, who, options = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  if (who?.cookie) {
    const [name, value] = who.cookie.split("=");
    await ctx.addCookies([{ name, value: who.cookie.slice(name.length + 1), domain: "localhost", path: "/", httpOnly: true, sameSite: "Lax" }]);
    // The hint a sign-in in the browser leaves: without it the pages for signed-out visitors (/, sign-in, an
    // invitation) don't ask for the session (QA BUG-053, P62).
    await ctx.addCookies([{ name: "boqlet-signed-in", value: "1", domain: "localhost", path: "/", sameSite: "Lax" }]);
  }
  const problems = [];
  ctx.on("page", (page) => watch(page, problems));
  ctx.qa = { problems: () => problems.slice(), clear: () => problems.splice(0) };
  return ctx;
}

function watch(page, problems) {
  page.on("console", (m) => { if (m.type() === "error") problems.push({ kind: "console", url: page.url(), text: m.text() }); });
  page.on("pageerror", (e) => problems.push({ kind: "pageerror", url: page.url(), text: String(e) }));
  page.on("requestfailed", (r) => { const f = r.failure()?.errorText ?? ""; if (!/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i.test(f)) problems.push({ kind: "requestfailed", url: r.url(), text: f }); });
  page.on("response", (r) => { if (r.status() >= 500) problems.push({ kind: `http ${r.status()}`, url: r.url(), text: r.statusText() }); });
}

/** Saves a screenshot under docs/review/qa/screenshots/<name>.png; answers the repo-relative path. */
export async function shot(page, name, options = {}) {
  await mkdir(SCREENSHOTS, { recursive: true });
  const file = path.join(SCREENSHOTS, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false, ...options });
  return path.relative(ROOT, file).replaceAll("\\", "/");
}

/** Writes a JSON evidence file under docs/review/qa/evidence/<name>.json (committed; keep it small). */
export async function evidence(name, data) {
  const dir = path.join(ROOT, "docs", "review", "qa", "evidence");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${name}.json`);
  await writeFile(file, JSON.stringify(data, null, 2));
  return path.relative(ROOT, file).replaceAll("\\", "/");
}

/** Lines of the API (or engine) container log since `since` (ISO time or e.g. "10m"). */
export function containerLog(service = "api", since = "30m") {
  const res = spawnSync("docker", ["compose", "-f", COMPOSE, "logs", "--no-color", "--since", since, service], { encoding: "utf8", cwd: ROOT, maxBuffer: 256 * 1024 * 1024 });
  return (res.stdout ?? "") + (res.stderr ?? "");
}

/** A tiny assertion recorder: `const t = qa.checks("QA-S-001"); t.ok(cond, "what"); t.done()` prints and answers pass/fail. */
export function checks(id) {
  const results = [];
  return {
    ok(cond, what, detail) { results.push({ pass: !!cond, what, detail }); console.log(`${cond ? "PASS" : "FAIL"} ${id} · ${what}${detail !== undefined ? ` · ${typeof detail === "string" ? detail : JSON.stringify(detail)}` : ""}`); return !!cond; },
    results,
    done() { const failed = results.filter((r) => !r.pass); console.log(`${id}: ${failed.length ? "FAIL" : "PASS"} (${results.length - failed.length}/${results.length})`); return failed.length ? "fail" : "pass"; },
  };
}
