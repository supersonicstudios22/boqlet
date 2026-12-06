// Fixture for the AUTH area's scripts (QA-S-001…027): the org `qa-auth-a` with one person per org and project
// role, project P-auth and, on request, a model with S01, a BoQ and a finished run. Not a scenario itself.
import * as qa from "./lib/qa.mjs";

/** Adds an existing account (`who`, a session) to an org through the product's invitation (mail → accept). */
export async function join(inviter, orgId, who, role, projects = []) {
  const inv = await qa.invite(inviter, orgId, who.email, { role, projects });
  if (inv.status !== 201) throw new Error(`invite ${who.email} answered ${inv.status}: ${JSON.stringify(inv.body)}`);
  const mail = await qa.waitMail(who.email, /invite\//);
  const token = qa.linkIn(mail).split("/invite/")[1].split(/[?#]/)[0];
  return qa.must(who, "POST", `/invitations/${token}/accept`, {});
}

/** A new person (account + session) with prefix `auth-<name>`. */
export const personOf = (name) => qa.person(`auth-${name}`, `QA auth ${name}`);

/** An org on the Team plan with its wizard done, owned by `owner` (made if missing). */
export async function teamOrg(name, owner) {
  owner ??= await personOf(`${name}-owner`);
  const org = await qa.createOrg(owner, `QA Auth ${name}`, `qa-auth-${name}`);
  await qa.setPlan(org.id, "team");
  await qa.finishSetup(owner, org.id);
  return { org, owner };
}

/**
 * qa-auth-a: owner, admin, libed (library_editor), member (no project role), lead, est, appr, viewer (members with
 * those project roles on P-auth). `withRun`: a model with S01, BoQ "B-auth" and its first run.
 */
export async function orgA({ withRun = false, people = ["admin", "libed", "member", "lead", "est", "appr", "viewer"], approval = false } = {}) {
  const { org, owner } = await teamOrg("a");
  const project = await qa.createProject(owner, org.id, "P-auth");
  if (approval) await qa.must(owner, "PATCH", `/orgs/${org.id}`, { settings: { approvalRequired: true } });
  const orgRole = { admin: "admin", libed: "library_editor" };
  const projRole = { lead: "lead", est: "estimator", appr: "approver", viewer: "viewer" };
  const out = { org, owner, project };
  await Promise.all(people.map(async (p) => {
    const who = await personOf(p);
    await join(owner, org.id, who, orgRole[p] ?? "member", projRole[p] ? [{ projectId: project.id, role: projRole[p] }] : []);
    out[p] = who;
  }));
  if (withRun) Object.assign(out, await boqWithRun(owner, project.id));
  return out;
}

/** A model with S01, a BoQ and its first finished run, made by `who` in `projectId`. */
export async function boqWithRun(who, projectId, name = "B-auth") {
  const { model, version } = await qa.modelWith(who, projectId, "S01");
  const boq = await qa.createBoq(who, projectId, name, { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
  const rev = boq.currentRevision;
  const start = await qa.generateRun(who, rev.id);
  const run = await qa.waitRun(who, start.run.id);
  const lines = await qa.allLines(who, run.id);
  return { model, version, boq, rev, run, lines };
}

/** TOTP (RFC 6238, HMAC-SHA1, 30 s, 6 digits) from a base32 secret, at `t` ms (default now). */
import { createHmac } from "node:crypto";
export function totp(secret, t = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secret.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(t / 1000 / 30)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}

/** Audit rows of an org (or account, org null) since `since` (ISO), as objects. */
export function audit(where, since) {
  return qa.rows(`SELECT action, coalesce(actor_id::text,''), entity_type, coalesce(entity_id::text,''), data::text, coalesce(org_id::text,''), coalesce(project_id::text,'')
    FROM audit_events WHERE ${where} ${since ? `AND created_at >= ${qa.quote(since)}` : ""} ORDER BY created_at`)
    .map(([action, actor, entityType, entityId, data, org, project]) => ({ action, actor, entityType, entityId, data: JSON.parse(data), org, project }));
}

/** Raw sign-in (no takeover by default) as the browser would send it; answers { status, body, cookie }. */
export async function rawSignIn(email, password = qa.PASSWORD, options = {}, headers = {}) {
  const { noRetry, ...extra } = options;
  for (let i = 0; i < 10; i++) {
    const res = await fetch(`${qa.API}/auth/sign-in`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: qa.APP, ...headers },
      body: JSON.stringify({ email, password, deviceLabel: "QA auth", ...extra }),
    });
    const text = await res.text();
    let body = text; try { body = JSON.parse(text); } catch { /* */ }
    if (res.status === 429 && body?.code === "auth_throttled" && !noRetry) {
      // only retry when the per-address bucket is the cause; the caller tests per-account throttles with noRetry
      qa.forgetAddressLimits(); await qa.sleep(300); continue;
    }
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("boqlet_session="))?.split(";")[0];
    return { status: res.status, body, cookie, headers: res.headers };
  }
  throw new Error("sign-in kept answering 429");
}

// ------------------------------------------------------------------------------------------------ shared fixture
// The engine queue runs parses last (priority 5, behind runs and exports), so under the QA run's load a parse can
// wait 20+ minutes. The scripts that need a finished run share one fixture: qa-auth-a with every role, P-auth with
// a parsed S01 version, BoQ B-auth and its run; qa-auth-b with its own BoQ, run, share link and export. It is cached
// in the OS temp folder and checked against the database; without the cache (e.g. for /fix-qa) it is built afresh.
import os from "node:os";
import path from "node:path";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const CACHE = process.env.QA_AUTH_CACHE ?? path.join(os.tmpdir(), "boqlet-qa-auth-shared.json");

async function waitParsed(who, versionId, timeoutMs = 60 * 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = (await qa.call(who, "GET", `/model-versions/${versionId}`)).body;
    if (v && !["queued", "processing", "awaiting_upload"].includes(v.status)) return v;
    if (Date.now() > until) throw new Error(`version ${versionId} still ${v?.status}`);
    await qa.sleep(5000);
  }
}
async function runOn(who, projectId, name, model, version) {
  const boq = await qa.createBoq(who, projectId, name, { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
  const start = await qa.generateRun(who, boq.currentRevision.id);
  const run = await qa.waitRun(who, start.run.id, 60 * 60_000);
  return { boq, rev: boq.currentRevision, run };
}
async function parsedModel(who, projectId) {
  const model = await qa.createModel(who, projectId, "S01 wall", "architecture");
  const up = await qa.uploadVersion(who, model.id, qa.samplePath("S01"), qa.SAMPLE.S01);
  if (!up.version) throw new Error(`upload failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  const version = await waitParsed(who, up.version.id);
  return { model, version };
}

async function buildShared() {
  const [a, b] = await Promise.all([
    (async () => {
      const a = await orgA({ people: ["admin", "libed", "member", "lead", "est", "appr", "viewer"] });
      const { model, version } = await parsedModel(a.owner, a.project.id);
      return { ...a, model, version, ...(await runOn(a.owner, a.project.id, "B-auth", model, version)) };
    })(),
    (async () => {
      const { org, owner } = await teamOrg("b");
      const project = await qa.createProject(owner, org.id, "P-auth-b");
      const { model, version } = await parsedModel(owner, project.id);
      return { org, owner, project, model, version, ...(await runOn(owner, project.id, "B-auth-b", model, version)) };
    })(),
  ]);
  const people = (x, names) => Object.fromEntries(names.filter((n) => x[n]).map((n) => [n, { email: x[n].email, id: x[n].id }]));
  const data = {
    a: { org: a.org, project: a.project, model: a.model, version: a.version, boq: a.boq, rev: a.rev, run: a.run,
      people: people(a, ["owner", "admin", "libed", "member", "lead", "est", "appr", "viewer"]) },
    b: { org: b.org, project: b.project, model: b.model, version: b.version, boq: b.boq, rev: b.rev, run: b.run,
      people: people(b, ["owner"]) },
  };
  writeFileSync(CACHE, JSON.stringify(data));
  return data;
}

/** The shared fixture (see above), every person signed in afresh (takeover). Answers { a, b } with sessions. */
export async function shared() {
  let data = null;
  if (existsSync(CACHE)) {
    try {
      data = JSON.parse(readFileSync(CACHE, "utf8"));
      const alive = qa.sql(`SELECT count(*) FROM runs WHERE id IN (${qa.quote(data.a.run.id)}, ${qa.quote(data.b.run.id)})`);
      if (alive !== "2") data = null;
    } catch { data = null; }
  }
  data ??= await buildShared();
  for (const side of [data.a, data.b]) {
    for (const [name, p] of Object.entries(side.people)) side[name] = { ...(await qa.signIn(p.email)), id: p.id };
  }
  return data;
}
