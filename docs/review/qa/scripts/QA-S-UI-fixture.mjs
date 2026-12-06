// UI area fixture (QA-PLAN Area 13): the seeded `qa-ui` org every QA-S-189…198/215/216 script uses.
//   Org A "QA UI Firm" (Team): project "UI Duplex" with S05 and three BoQs (UI Sheet: finished run, a saved version
//   "A" and a share link to it; UI Review: in review; UI Confirmed: confirmed), project "UI Needs input" (S01, a run
//   that needs input), project "UI Archived" (archived), a dictionary preset; people owner, viewer, approver.
//   Org B "QA UI Empty" (Team): nothing but its archived sample project.
//   A platform admin of its own (so the shared admin's session isn't taken over).
// Self-contained: makes its own data, unless QA_UI_REUSE=1 is set, which reuses the fixture the last call wrote (in
// the OS temp folder, qa-ui-fixtures/; it holds session cookies) while its people can still sign in.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";

export { qa };
const DIR = path.join(os.tmpdir(), "qa-ui-fixtures");
const FILE = path.join(DIR, "QA-UI-fixture.json");

async function keep(p) {
  const me = await qa.call(p, "GET", "/me");
  return me.status === 200 ? p : { ...p, ...(await qa.signIn(p.email)) };
}

async function join(owner, orgId, who, orgRole, projects = []) {
  const r = await qa.call(owner, "POST", `/orgs/${orgId}/invitations`, { email: who.email, role: orgRole, projects });
  if (r.status !== 201) throw new Error(`invite ${who.email} answered ${r.status}: ${JSON.stringify(r.body)}`);
  let token = r.body?.token;
  if (!token) {
    const mail = await qa.waitMail(who.email, /invit/i, 400_000);
    const link = (mail.body.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []).find((u) => /invit/i.test(u));
    token = decodeURIComponent(link.split(/[/=]/).pop());
  }
  await qa.must(who, "POST", `/invitations/${token}/accept`);
}

async function runOn(who, revisionId) {
  const started = await qa.must(who, "POST", `/revisions/${revisionId}/runs`);
  return qa.waitRun(who, (started.run ?? started).id, 3_600_000);
}

async function boqWith(owner, projectId, name, model, version) {
  const boq = await qa.createBoq(owner, projectId, name, { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
  const run = await runOn(owner, boq.currentRevision.id);
  return { boq: await qa.must(owner, "GET", `/boqs/${boq.id}`), run };
}

export async function uiFixture(opts = {}) {
  const reuse = opts.reuse ?? process.env.QA_UI_REUSE === "1";
  if (reuse) {
    try {
      const f = JSON.parse(await readFile(FILE, "utf8"));
      for (const k of ["owner", "viewer", "approver", "admin", "emptyOwner"]) f[k] = await keep(f[k]);
      await writeFile(FILE, JSON.stringify(f));
      return f;
    } catch (e) { console.log(`(fixture reuse failed: ${e.message}; making a new one)`); }
  }
  const owner = await qa.person("qa-ui-owner", "Una Owner");
  const viewer = await qa.person("qa-ui-viewer", "Vera Viewer");
  const approver = await qa.person("qa-ui-approver", "Ana Approver");
  const admin = await qa.person("qa-ui-admin", "Uros Admin");
  qa.sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${qa.quote(admin.id)}`);
  const org = await qa.createOrg(owner, "QA UI Firm", "qa-ui");
  await qa.cancelSampleParse(owner, org.id);
  await qa.finishSetup(owner, org.id);
  await qa.setPlan(org.id, "team");
  const project = await qa.createProject(owner, org.id, `UI Duplex ${qa.RUN}`);
  await Promise.all([
    join(owner, org.id, viewer, "member", [{ projectId: project.id, role: "viewer" }]),
    join(owner, org.id, approver, "member", [{ projectId: project.id, role: "approver" }]),
  ]);
  const { model, version } = await qa.modelWith(owner, project.id, "S05", "Duplex architecture");
  if (version.status !== "ready") throw new Error(`S05 ended ${version.status}`);

  const sheet = await boqWith(owner, project.id, "UI Sheet", model, version);
  const saved = await qa.must(owner, "POST", `/revisions/${sheet.boq.currentRevision.id}/issue`, { label: "A", notModelledConfirmed: true, note: "First issue" });
  const share = await qa.must(owner, "POST", `/boqs/${sheet.boq.id}/share-links`, { mode: "pinned", revisionId: saved.id ?? sheet.boq.currentRevision.id, include: { lineDetail: true, viewer: true, excel: true }, label: "UI share" });
  sheet.boq = await qa.must(owner, "GET", `/boqs/${sheet.boq.id}`);
  // The working version after the save carries no run of its own: generate it so the sheet has lines.
  const working = sheet.boq.currentRevision;
  if (!working.currentRun || !["complete", "needs_input"].includes(working.currentRun.status)) await runOn(owner, working.id);
  sheet.boq = await qa.must(owner, "GET", `/boqs/${sheet.boq.id}`);
  const savedRevisionId = saved.id ?? (await qa.must(owner, "GET", `/boqs/${sheet.boq.id}/revisions`)).find((r) => r.status === "issued")?.id;

  const confirmed = await boqWith(owner, project.id, "UI Confirmed", model, version);
  await qa.must(owner, "POST", `/boqs/${confirmed.boq.id}/confirm`, { notModelledConfirmed: true, label: "Final" });
  confirmed.boq = await qa.must(owner, "GET", `/boqs/${confirmed.boq.id}`);

  // A review needs the approval workflow: on after the saves above (which it would refuse).
  const current = await qa.must(owner, "GET", `/orgs/${org.id}`);
  await qa.must(owner, "PATCH", `/orgs/${org.id}`, { settings: { ...(current.settings ?? {}), approvalRequired: true } });
  const review = await boqWith(owner, project.id, "UI Review", model, version);
  await qa.must(owner, "POST", `/revisions/${review.boq.currentRevision.id}/submit`, { reviewerIds: [approver.id], notModelledConfirmed: true, message: "Please check" });
  review.boq = await qa.must(owner, "GET", `/boqs/${review.boq.id}`);

  const niProject = await qa.createProject(owner, org.id, `UI Needs input ${qa.RUN}`);
  const ni = await qa.modelWith(owner, niProject.id, "S01", "Wall S01");
  const needs = await boqWith(owner, niProject.id, "UI Needs input", ni.model, ni.version);

  const archived = await qa.createProject(owner, org.id, `UI Archived ${qa.RUN}`);
  await qa.must(owner, "POST", `/projects/${archived.id}/archive`);

  const preset = await qa.must(owner, "POST", `/orgs/${org.id}/presets`, { kind: "dictionary", name: `UI terms ${qa.RUN}`, start: { mode: "empty" } });

  const emptyOwner = await qa.person("qa-ui-empty", "Emil Empty");
  const emptyOrg = await qa.createOrg(emptyOwner, "QA UI Empty", "qa-ui-empty");
  await qa.cancelSampleParse(emptyOwner, emptyOrg.id);
  await qa.finishSetup(emptyOwner, emptyOrg.id);
  await qa.setPlan(emptyOrg.id, "team");
  for (const p of await qa.must(emptyOwner, "GET", `/orgs/${emptyOrg.id}/projects`).then((x) => x.items ?? x)) {
    await qa.call(emptyOwner, "POST", `/projects/${p.id}/archive`);
  }

  const f = {
    owner, viewer, approver, admin, emptyOwner, org, emptyOrg, project, model, version,
    sheet: { boq: sheet.boq, run: sheet.run, savedRevisionId, share },
    review: { boq: review.boq }, confirmed: { boq: confirmed.boq },
    needs: { project: niProject, model: ni.model, version: ni.version, boq: needs.boq, run: needs.run },
    archived, preset,
  };
  await mkdir(DIR, { recursive: true });
  await writeFile(FILE, JSON.stringify(f));
  return f;
}

/** Every screen of Appendix A.1 that has a page, with the fixture's ids: { name, url, who, family }. */
export function screens(f) {
  const o = `/${f.org.slug}`;
  const p = `${o}/projects/${f.project.id}`;
  const b = `${p}/boqs/${f.sheet.boq.id}`;
  const share = new URL(f.sheet.share.url).pathname;
  const S = (name, url, who = "owner", family = "app") => ({ name, url, who, family });
  return [
    S("landing", "/", null, "public"),
    S("sign-in", "/sign-in", null, "public"),
    S("sign-up", "/sign-up", null, "public"),
    S("reset-password", "/reset-password", null, "public"),
    S("terms", "/terms", null, "public"),
    S("privacy", "/privacy", null, "public"),
    S("share", share, null, "public"),
    S("invite-bad", "/invite/not-a-token", null, "public"),
    S("session-conflict", "/session-conflict", null, "public"),
    S("app", "/app"),
    S("onboarding", "/onboarding"),
    S("dashboard", o),
    S("team", `${o}/team`),
    S("projects", `${o}/projects`),
    S("project-new", `${o}/projects/new`),
    S("project-overview", p),
    S("project-activity", `${p}/activity`),
    S("models", `${p}/models`),
    S("model", `${p}/models/${f.model.id}`),
    S("model-version", `${p}/models/${f.model.id}/versions/${f.version.id}`),
    S("boqs", `${p}/boqs`),
    S("boq-sheet", b, "owner", "boq"),
    ...["questions", "viewer", "changes", "log", "setup", "exports", "versions"].map((t) => S(`boq-${t}`, `${b}?tab=${t}`, "owner", "boq")),
    S("boq-saved-version", `${b}?version=${f.sheet.savedRevisionId}`, "owner", "boq"),
    S("boq-review", `${p}/boqs/${f.review.boq.id}?tab=review`, "owner", "boq"),
    S("boq-confirmed", `${p}/boqs/${f.confirmed.boq.id}`, "owner", "boq"),
    S("boq-needs-input", `${o}/projects/${f.needs.project.id}/boqs/${f.needs.boq.id}`, "owner", "boq"),
    S("boq-needs-input-questions", `${o}/projects/${f.needs.project.id}/boqs/${f.needs.boq.id}?tab=questions`, "owner", "boq"),
    S("decisions", `${p}/decisions`),
    S("project-library", `${p}/library`),
    S("project-settings", `${p}/settings`),
    S("archived-project", `${o}/projects/${f.archived.id}`),
    S("library", `${o}/library`),
    S("library-preset", `${o}/library/dictionary/${f.preset.id ?? f.preset.preset?.id}`),
    S("library-new", `${o}/library/rule_set/new`),
    S("library-answers", `${o}/library/answers`),
    S("settings", `${o}/settings`),
    ...["general", "members", "billing", "usage", "audit", "shares", "sso"].map((s) => S(`settings-${s}`, `${o}/settings/${s}`)),
    S("setup", `${o}/setup`),
    S("account", "/account"),
    S("notifications", "/notifications"),
    S("help", "/help"),
    S("help-contact", "/help/contact"),
    S("help-measuring", "/help/measuring"),
    S("not-found", `${o}/projects/00000000-0000-0000-0000-000000000000`, "owner", "error"),
    S("unknown-route", "/no-such-page", "owner", "error"),
    S("viewer-boq-sheet", b, "viewer", "boq"),
    S("viewer-project", p, "viewer"),
    S("admin", "/admin", "admin", "admin"),
    ...["orgs", "users", "plans", "plans/new", "settings", "announcements", "support", "health", "funnel"].map((s) => S(`admin-${s.replace("/", "-")}`, `/admin/${s}`, "admin", "admin")),
    S("admin-org", `/admin/orgs/${f.org.id}`, "admin", "admin"),
    S("admin-plan", "/admin/plans/team", "admin", "admin"),
  ];
}

/** Opens a screen and waits until it has settled (heading or main visible, no busy region, fonts loaded). */
export async function openScreen(page, url, { timeout = 60_000 } = {}) {
  const res = await page.goto(qa.APP + url, { waitUntil: "domcontentloaded", timeout: 90_000 });
  await page.locator("h1, main, [role=main]").first().waitFor({ state: "visible", timeout }).catch(() => {});
  await page.waitForFunction(() => document.querySelectorAll('[aria-busy="true"]').length === 0, null, { timeout: 30_000 }).catch(() => {});
  await page.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
  await page.waitForTimeout(400);
  return res;
}

/** A Playwright context for a fixture role (null = visitor). */
export async function contextFor(browser, f, who, options = {}) {
  return qa.signedInContext(browser, who ? f[who] : null, options);
}
