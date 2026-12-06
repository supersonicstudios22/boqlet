// Helpers of the ORG area's scripts (QA-S-028…QA-S-049, QA-S-217). Not a scenario itself.
import { createHmac } from "node:crypto";
import * as qa from "./lib/qa.mjs";

// The local stack's invitation signing secret (ops/local/compose.yaml, BOQLET_INVITATION_SECRET). Lets a fixture
// join people without a MailHog round trip; the scenarios that test invitations read the link from MailHog.
const SECRET = process.env.QA_INVITATION_SECRET ?? "boqlet-local-signing-secret-not-for-production";

/** The raw invitation token of a pending invitation (as the email carries it). */
export function invitationToken(invitationId) {
  const nonce = qa.sql(`SELECT delivery_nonce FROM org_invitations WHERE id = ${qa.quote(invitationId)}`);
  return createHmac("sha256", SECRET).update(`${invitationId}:${nonce}`).digest("base64url");
}

/** A new person who joins `orgId` with `role` (and project roles) through an accepted invitation. */
export async function member(inviter, orgId, prefix, role = "member", projects) {
  const p = await qa.person(prefix, prefix);
  const inv = await qa.must(inviter, "POST", `/orgs/${orgId}/invitations`, { email: p.email, role, ...(projects ? { projects } : {}) });
  await qa.must(p, "POST", `/invitations/${invitationToken(inv.id)}/accept`);
  return p;
}

/** An existing person joins `orgId` with `role`. */
export async function join(inviter, orgId, p, role = "member", projects) {
  const inv = await qa.must(inviter, "POST", `/orgs/${orgId}/invitations`, { email: p.email, role, ...(projects ? { projects } : {}) });
  await qa.must(p, "POST", `/invitations/${invitationToken(inv.id)}/accept`);
  return p;
}

/** An org on `plan` with its setup finished; answers { owner, org }. */
export async function orgOn(prefix, plan = "team", name) {
  const owner = await qa.person(`${prefix}-owner`, `${prefix} owner`);
  const org = await qa.createOrg(owner, name ?? `QA ${prefix} ${qa.RUN}`, prefix);
  if (plan !== "free") await qa.setPlan(org.id, plan);
  await qa.finishSetup(owner, org.id);
  return { owner, org };
}

/** Audit actions of an org (newest first) since a time. */
export const auditActions = (orgId, since = "1970-01-01") =>
  qa.rows(`SELECT action FROM audit_events WHERE org_id = ${qa.quote(orgId)} AND created_at >= ${qa.quote(since)} ORDER BY created_at DESC`).map((r) => r[0]);

/** Opens a page in a signed-in context and waits for the network to settle. */
export async function open(ctx, route) {
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}${route}`, { waitUntil: "load" });
  await page.waitForTimeout(1500);
  return page;
}

/** Problems a signed-in context collected, as short strings. */
export const problems = (ctx) => ctx.qa.problems().map((p) => `${p.kind} ${p.url.replace(qa.APP, "")} ${p.text.slice(0, 160)}`);

/** As qa.modelWith, with a longer wait (the shared engine queue can hold 100+ parses during the QA run). */
export async function modelWith(who, projectId, sample, name = sample, timeoutMs = 2_700_000) {
  const model = await qa.createModel(who, projectId, name, "architecture");
  const up = await qa.uploadVersion(who, model.id, qa.samplePath(sample), qa.SAMPLE[sample] ?? sample);
  if (!up.version) throw new Error(`upload of ${sample} failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
  return { model, version: await qa.waitVersion(who, up.version.id, timeoutMs) };
}

/** Starts a run on a revision and waits for it (long wait, as above). */
export async function runOn(who, revisionId, timeoutMs = 2_700_000) {
  const started = await qa.must(who, "POST", `/revisions/${revisionId}/runs`);
  return qa.waitRun(who, started.run.id, timeoutMs);
}

/** An RFC 2047 encoded header (=?UTF-8?Q?…?= / =?UTF-8?B?…?=) as text (qa.mailsTo leaves the subject encoded). */
export function decodeHeader(h = "") {
  return h.replace(/\?=\s+=\?/g, "?==?").replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=/g, (_, cs, enc, text) => {
    if (enc.toUpperCase() === "B") return Buffer.from(text, "base64").toString("utf8");
    return Buffer.from(text.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_m, x) => String.fromCharCode(parseInt(x, 16))), "latin1").toString("utf8");
  });
}

/** qa.mailsTo with decoded subjects. */
export const mails = async (address) => (await qa.mailsTo(address)).map((m) => ({ ...m, subject: decodeHeader(m.subject) }));
