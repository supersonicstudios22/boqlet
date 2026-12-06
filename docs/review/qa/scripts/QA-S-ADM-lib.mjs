// Fixture for the ADM area's scripts (QA-S-168…177): an own platform admin account (so the shared
// `qa-platform-admin` session is never taken over) and the orgs qa-adm-1 / qa-adm-2 with a project, a model
// (S01), a BoQ and, on request, a finished run. Names carry a "SECRET" marker so a script can search every admin
// answer for project content (BR-57). Not a scenario itself.
import * as qa from "./lib/qa.mjs";

/** A new person with platform_role = 'admin' (own account, own session). Call `dropAdmin(admin)` at the end. */
export async function ownAdmin(name = "admin") {
  const admin = await qa.person(`adm-${name}`, `QA ADM ${name}`);
  qa.sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${qa.quote(admin.id)}`);
  return admin;
}
export const dropAdmin = (admin) => admin && qa.sql(`UPDATE users SET platform_role = NULL WHERE id = ${qa.quote(admin.id)}`);

/** Adds an existing account to an org through the product's invitation (mail → accept). */
export async function join(inviter, orgId, who, role, projects = []) {
  const inv = await qa.invite(inviter, orgId, who.email, { role, projects });
  if (inv.status !== 201) throw new Error(`invite ${who.email} answered ${inv.status}: ${JSON.stringify(inv.body)}`);
  const mail = await qa.waitMail(who.email, /invite\//);
  const token = qa.linkIn(mail).split("/invite/")[1].split(/[?#]/)[0];
  return qa.must(who, "POST", `/invitations/${token}/accept`, {});
}

/** Content names an admin must never see (BR-57); every one carries the run tag. */
export const secret = (what) => `ADM-SECRET-${what}-${qa.RUN}`;

/**
 * An org named `qa-adm-<n>` (slug prefix), wizard done, sample parse cancelled, on `plan`; a project, a model with
 * S01 (file name secret), a BoQ; `withRun` adds a finished run. `people`: extra members { key: [orgRole, projectRole] }.
 */
export async function admOrg(n, { plan = "free", withModel = true, withRun = false, people = {} } = {}) {
  const owner = await qa.person(`adm-${n}-owner`, `QA ADM ${n} owner`);
  const org = await qa.createOrg(owner, `QA ADM ${n}`, `qa-adm-${n}`);
  await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  if (plan !== "free") await qa.setPlan(org.id, plan);
  const project = await qa.createProject(owner, org.id, secret(`project-${n}`));
  const out = { org, owner, project };
  for (const [key, [orgRole, projectRole]] of Object.entries(people)) {
    const who = await qa.person(`adm-${n}-${key}`, `QA ADM ${n} ${key}`);
    await join(owner, org.id, who, orgRole, projectRole ? [{ projectId: project.id, role: projectRole }] : []);
    out[key] = who;
  }
  if (withModel) {
    const model = await qa.createModel(owner, project.id, secret(`model-${n}`));
    const up = await qa.uploadVersion(owner, model.id, qa.samplePath("S01"), `${secret(`file-${n}`)}.ifc`);
    if (!up.version) throw new Error(`upload failed: ${JSON.stringify(up.created?.body ?? up.put)}`);
    const version = await qa.waitVersion(owner, up.version.id);
    const boq = await qa.createBoq(owner, project.id, secret(`boq-${n}`), { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
    Object.assign(out, { model, version, boq, rev: boq.currentRevision });
    if (withRun) {
      const start = await qa.generateRun(owner, boq.currentRevision.id);
      out.run = await qa.waitRun(owner, start.run.id);
      out.lines = await qa.allLines(owner, out.run.id);
    }
  }
  return out;
}

/** Strings from the org's content that must not appear in an admin answer. */
export function contentNeedles(o) {
  const needles = ["ADM-SECRET"];
  for (const l of (o.lines ?? []).slice(0, 40)) {
    for (const s of [l.description, l.itemText, l.text, l.name]) if (typeof s === "string" && s.length >= 8) needles.push(s);
  }
  return [...new Set(needles)];
}

/** The needles found in a value (JSON or text). */
export function leaks(value, needles) {
  const s = typeof value === "string" ? value : JSON.stringify(value ?? "");
  return needles.filter((n) => s.includes(n));
}

/** Audit rows (action list) written since `since` (ISO) with an org or a subject id. */
export function auditSince(since, where = "true") {
  return qa.rows(`SELECT action, coalesce(org_id::text,''), coalesce(actor_kind,''), coalesce(data::text,'') FROM audit_events WHERE created_at >= ${qa.quote(since)} AND ${where} ORDER BY created_at`);
}

/** Opens `url` in `page`, waits for the network to settle, answers the body text. */
export async function open(page, url) {
  await page.goto(url.startsWith("http") ? url : `${qa.APP}${url}`);
  // pages with live events never go network-idle: wait at most 8 s
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  return page.locator("body").innerText();
}

/** Console problems that are not 4xx answers the scenario provokes on purpose. */
export const realProblems = (ctx) => ctx.qa.problems().filter((p) => !/the server responded with a status of 4\d\d/.test(p.text));
