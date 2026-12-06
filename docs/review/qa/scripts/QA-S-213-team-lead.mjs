// QA-S-213 · Persona: the team lead (owner, Team plan). Through the UI: onboarding, the setup wizard "Make it ours"
// (publishes the firm's three presets), two projects with S05, five colleagues invited with org and project roles
// (MailHog links accepted in the browser), seats counted, a team staffing both projects, approval and four-eyes on,
// two estimators answering the same question differently in the two projects (each sees the other's answer), a
// proposal accepted as the firm's answer and offered in the other project, a version submitted and approved (four
// eyes enforced), the team view, the audit log and the usage CSV.
//
// PER_STATE=<file.json> keeps the made org between development runs (skips the done phases); unset = a fresh run.
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import * as per from "./QA-S-PER-lib.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-213");
const time = per.timer();
const STATE = process.env.PER_STATE;
let st = STATE && existsSync(STATE) ? JSON.parse(await readFile(STATE, "utf8")) : {};
const save = async () => { if (STATE) await writeFile(STATE, JSON.stringify(st, null, 2)); };
const stop = (phase) => { if (process.env.PER_STOP === phase) { console.log(`stopped after ${phase}`); process.exit(0); } };
const browser = await chromium.launch();
const contexts = [];
async function as(who) {
  const c = await qa.signedInContext(browser, who);
  contexts.push(c);
  const p = await c.newPage();
  return p;
}

// ------------------------------------------------------------------ 0. the lead signs in and names the firm
if (!st.org) {
  const lead = await qa.person("per-lead", "Lena Lead");
  st.lead = { email: lead.email, id: lead.id };
  const ctx = await qa.signedInContext(browser, lead);
  // the platform admin moves the new org to Team as it is made (the plan request is answered by hand, F14)
  await ctx.route(/\/api\/v1\/orgs\/[^/]+\/entitlements$/, async (route) => {
    const id = route.request().url().split("/orgs/")[1].split("/")[0];
    if (!st.planned) { st.planned = true; await qa.setPlan(id, "team"); }
    await route.continue();
  });
  const page = await ctx.newPage();
  await time.step("onboarding: name the firm (Team)", async () => {
    await page.goto(`${qa.APP}/app`);
    await page.getByTestId("org-name").waitFor({ timeout: 30_000 });
    const slug = `qa-per-lead-${qa.RUN.toLowerCase()}`;
    await page.getByTestId("org-name").fill(`Lead & Partners ${qa.RUN}`);
    await page.getByTestId("org-slug-change").click();
    await page.getByTestId("org-slug").fill(slug);
    await page.getByTestId("create-org").click();
    const step = await page.getByTestId("invite-step").waitFor({ timeout: 30_000 }).then(() => true, () => false);
    t.ok(step, "on Team the onboarding offers the invite step");
    if (step) await page.getByTestId("invite-step-skip").click(); // invites go out from Settings › Members below
    await page.waitForURL(/\/setup/, { timeout: 30_000 });
    const me = await (await page.request.get(`${qa.APP}/api/v1/me`)).json();
    st.org = me.memberships.find((m) => m.org.slug === slug)?.org;
  });
  await ctx.close();
  await save();
}
const lead = { ...st.lead, ...(await qa.signIn(st.lead.email)) };
const { org } = st;
const O = `${qa.APP}/${org.slug}`;
stop("org");

// ------------------------------------------------------------------ 1. the setup wizard: "Make it ours"
if (!st.wizard) {
  const page = await as(lead);
  await time.step("setup wizard: Make it ours → publish all", async () => {
    await page.goto(`${O}/setup`);
    await page.getByTestId("setup-make-ours").click();
    await page.getByTestId("setup-start-go").waitFor({ timeout: 30_000 });
    await qa.sleep(1500);
    await page.getByTestId("setup-start-go").click();
    await page.getByTestId("measure-step").waitFor({ timeout: 60_000 });
    // step 1: the firm measures blinding under footings (one answer that differs from As modelled), the rest as suggested
    const blinding = page.locator("[data-testid=setup-switch][data-slot=blinding] input");
    await blinding.waitFor({ timeout: 30_000 });
    if (!(await blinding.isChecked())) await blinding.click();
    await qa.sleep(1500);
    for (let i = 0; i < 40; i++) {
      if (await page.getByTestId("setup-items").isVisible().catch(() => false)) break;
      await page.getByTestId("setup-next").click();
      await qa.sleep(500);
    }
    await page.getByTestId("setup-items").waitFor({ timeout: 60_000 });
    await qa.shot(page, "QA-S-213-wizard-items");
    await page.getByTestId("setup-next").click();
    await page.getByTestId("setup-names").waitFor({ timeout: 60_000 });
    await page.locator("[data-testid=preview-panel][data-state=done]").waitFor({ timeout: 1_800_000 }).catch(() => {});
    await qa.sleep(1500);
    const cands = await page.getByTestId("setup-name-candidate").count();
    st.nameCandidates = cands;
    if (cands) { await page.getByTestId("setup-name-candidate").first().click(); await qa.sleep(1500); }
    await qa.shot(page, "QA-S-213-wizard-names");
    await page.getByTestId("setup-next").click();
    await page.getByTestId("setup-review").waitFor({ timeout: 60_000 });
    await qa.shot(page, "QA-S-213-wizard-review");
    await page.getByTestId("setup-publish-all").click();
    await page.waitForURL((u) => u.pathname.replace(/\/$/, "") === `/${org.slug}`, { timeout: 120_000 });
  });
  const own = await qa.must(lead, "GET", `/orgs/${org.id}/presets?layer=org`);
  st.presets = own.map((p) => ({ id: p.id, kind: p.kind, name: p.name, v: p.latestPublishedVersion?.id }));
  const published = st.presets.filter((p) => p.v);
  t.ok(published.some((p) => p.kind === "rule_set") && (st.nameCandidates ? published.some((p) => p.kind === "dictionary") : true), "Publish all publishes the changed presets (rules; names when one was taught); the empty item list stays a draft", st.presets.map((p) => `${p.kind}:${p.v ? "published" : "draft"}`));
  const defaults = JSON.stringify(await qa.must(lead, "GET", `/orgs/${org.id}/project-defaults`));
  t.ok(published.length && published.every((p) => defaults.includes(p.v)), "new projects default to the firm's published presets", defaults.slice(0, 200));
  st.wizard = true;
  await save();
}
stop("wizard");

// ------------------------------------------------------------------ 2. two projects with the firm's presets, S05 in each
const PROJECTS = ["North block", "South block"];
if (!st.projects) {
  const page = await as(lead);
  st.projects = {};
  for (const name of PROJECTS) {
    await time.step(`new project "${name}" and S05 in it`, async () => {
      await page.goto(`${O}/projects/new`);
      await page.getByTestId("project-name").waitFor({ timeout: 30_000 });
      const presets = (await page.getByTestId("new-project-presets").innerText().catch(() => "")).replace(/\s+/g, " ");
      t.ok(new RegExp(`${org.name.split(" ")[0]}.*rules`, "i").test(presets) || /rules/.test(presets), `the new-project form shows the firm's rules as the default (${name})`, presets.slice(0, 160));
      await page.getByTestId("project-name").fill(name);
      await page.getByTestId("create-project").click();
      await page.waitForURL(/\/projects\/[0-9a-f-]{36}/, { timeout: 30_000 });
      const id = page.url().match(/projects\/([0-9a-f-]{36})/)[1];
      await page.goto(`${O}/projects/${id}/models`);
      await page.getByTestId("model-drop-zone").waitFor({ timeout: 30_000 });
      const chooser = page.waitForEvent("filechooser");
      await page.getByTestId("model-drop-choose").click();
      await (await chooser).setFiles(qa.samplePath("S05"));
      const v = await per.until(async () => {
        const ms = await qa.must(lead, "GET", `/projects/${id}/models`);
        if (!ms[0]) return null;
        const vs = await qa.must(lead, "GET", `/models/${ms[0].id}/versions`);
        return vs[0] && ["ready", "failed"].includes(vs[0].status) ? vs[0] : null;
      }, 1_800_000, 2000, "S05 ready");
      t.ok(v.status === "ready", `S05 is ready in ${name}`, v.status);
      const p = await qa.must(lead, "GET", `/projects/${id}`);
      st.projects[name] = { id, ruleSet: p.defaults?.ruleSetVersionId ?? p.ruleSetVersionId ?? JSON.stringify(p).match(/"ruleSetVersionId":"([^"]+)"/)?.[1] };
    });
  }
  const rs = st.presets.find((p) => p.kind === "rule_set")?.v;
  t.ok(PROJECTS.every((n) => st.projects[n].ruleSet === rs), "both projects start with the firm's published rule set (shared library preset)", PROJECTS.map((n) => st.projects[n].ruleSet));
  await save();
}
stop("projects");

// ------------------------------------------------------------------ 3. five colleagues invited with roles; seats counted
const PEOPLE = [
  { key: "est1", name: "Erik Estimator", role: "member", projects: { "North block": "estimator" } },
  { key: "est2", name: "Ema Estimator", role: "member", projects: { "South block": "estimator" } },
  { key: "appr", name: "Ari Approver", role: "member", projects: { "North block": "approver", "South block": "approver" } },
  { key: "view", name: "Vera Viewer", role: "member", projects: { "North block": "viewer" } },
  { key: "libed", name: "Lio Librarian", role: "library_editor", projects: {} },
];
const seatsUsed = async () => { const e = await qa.must(lead, "GET", `/orgs/${org.id}/entitlements`); return e.usage?.seats ?? e.used?.seats ?? JSON.stringify(e).match(/"seats":\{[^}]*"used":(\d+)/)?.[1]; };
if (!st.people) {
  const page = await as(lead);
  st.people = {};
  st.seats = [await seatsUsed()];
  await page.goto(`${O}/settings/members`);
  await page.getByTestId("invite-form").waitFor({ timeout: 30_000 });
  await per.dump(page, "members");
  for (const p of PEOPLE) {
    await time.step(`invite ${p.key}`, async () => {
      const address = qa.email(`per-lead-${p.key}`);
      await page.getByTestId("invite-email").fill(address);
      await page.getByTestId("invite-role").selectOption(p.role);
      if (Object.keys(p.projects).length) {
        const det = page.getByTestId("invite-projects");
        if (!(await det.getAttribute("open").then((v) => v !== null))) await det.locator("summary").click();
        for (const [proj, role] of Object.entries(p.projects)) {
          await page.getByTestId(`invite-project-${proj}`).check();
          await page.getByTestId(`invite-project-role-${proj}`).selectOption(role);
        }
      }
      await page.getByTestId("invite-submit").click();
      await page.getByTestId("invitations-table").getByText(address).waitFor({ timeout: 20_000 });
      st.people[p.key] = { email: address, name: p.name };
      st.seats.push(await seatsUsed());
    });
  }
  await qa.shot(page, "QA-S-213-invited", { fullPage: true });
  st.quotaText = (await page.getByTestId("invite-quota").innerText().catch(() => "")).replace(/\s+/g, " ");
  t.ok(st.seats.every((n, i) => i === 0 || Number(n) === Number(st.seats[i - 1]) + 1), "each invitation sent takes a seat at once", st.seats);
  await save();
}
stop("invites");

// ------------------------------------------------------------------ 4. each colleague accepts from the email; a team; approval
if (!st.accepted) {
  for (const p of PEOPLE) {
    const who = st.people[p.key];
    if (who.id) continue;
    await time.step(`${p.key} accepts the invitation from the email`, async () => {
      const mail = await qa.waitMail(who.email, /invit/i, 120_000);
      const link = (mail.body.match(/https?:\/\/[^\s"'<>)\]]+/g) ?? []).find((u) => /invit/i.test(u));
      const c = await qa.signedInContext(browser, null);
      const pg = await c.newPage();
      await pg.goto(link);
      await pg.getByTestId("join-form").waitFor({ timeout: 30_000 });
      await pg.getByTestId("join-name").fill(p.name);
      await pg.getByTestId("join-password").fill(qa.PASSWORD);
      const terms = pg.locator('input[name="acceptTerms"]');
      if (await terms.count()) await terms.check();
      await pg.getByTestId("join-submit").click();
      await pg.waitForURL((u) => !/\/invite\//.test(u.pathname), { timeout: 30_000 });
      who.landed = new URL(pg.url()).pathname;
      t.ok(per.problems(c).length === 0, `${p.key}: no console errors while joining`, per.problems(c).slice(0, 2));
      await c.close();
      who.id = qa.sql(`SELECT id FROM users WHERE lower(email) = ${qa.quote(who.email.toLowerCase())}`);
      await save();
    });
  }
  const members = await qa.must(lead, "GET", `/orgs/${org.id}/members`);
  const list = members.items ?? members;
  t.ok(PEOPLE.every((p) => list.some((m) => (m.user?.email ?? m.email) === st.people[p.key].email && m.role === p.role)), "all five are members with the org role they were invited with", list.map((m) => `${m.user?.name ?? m.name}:${m.role}`));
  const north = await qa.must(lead, "GET", `/projects/${st.projects["North block"].id}/members`);
  t.ok(JSON.stringify(north).includes(st.people.appr.email) && JSON.stringify(north).includes(st.people.view.email), "the project roles of the invitation are applied (North: estimator, approver, viewer)", (north.items ?? north).map((m) => `${m.user?.name}:${m.role}`));
  st.seatsAfter = await seatsUsed();
  t.ok(Number(st.seatsAfter) === 6, "accepting doesn't count a seat twice (6 = lead + 5)", st.seatsAfter);
  st.accepted = true;
  await save();
}
stop("accepted");
if (!st.team) {
  const page = await as(lead);
  await time.step("a team of the two estimators staffs both projects", async () => {
    await page.goto(`${O}/settings/members`);
    await page.getByTestId("new-team").click();
    await page.getByTestId("team-dialog").waitFor({ timeout: 15_000 });
    await page.getByTestId("team-name").fill("Estimating");
    await page.getByTestId("team-role").selectOption("estimator");
    await page.getByTestId(`team-member-${st.people.est1.email}`).check();
    await page.getByTestId(`team-member-${st.people.est2.email}`).check();
    await page.getByTestId("team-save").click();
    await page.getByTestId("team-dialog").waitFor({ state: "hidden", timeout: 15_000 });
    for (const name of PROJECTS) {
      await page.goto(`${O}/projects/${st.projects[name].id}/settings`);
      const sel = page.getByTestId("project-add-team");
      await sel.waitFor({ timeout: 30_000 });
      const label = (await sel.locator("option").allInnerTexts()).find((o) => /Estimating/.test(o));
      await sel.selectOption({ label });
      await page.getByTestId("project-add-team-submit").click();
      await qa.sleep(2000);
    }
    await qa.shot(page, "QA-S-213-staffed");
  });
  for (const name of PROJECTS) {
    const m = JSON.stringify(await qa.must(lead, "GET", `/projects/${st.projects[name].id}/members`));
    t.ok(m.includes(st.people.est1.email) && m.includes(st.people.est2.email), `the team staffs ${name} with both estimators`);
  }
  await time.step("Settings › General: approval required and four-eyes on", async () => {
    await page.goto(`${O}/settings/general`);
    await page.locator("#org-approval").waitFor({ timeout: 30_000 });
    if (!(await page.locator("#org-approval").isChecked())) await page.locator("#org-approval").check();
    if (!(await page.locator("#org-four-eyes").isChecked())) await page.locator("#org-four-eyes").check();
    await page.getByTestId("settings-save").click();
    await qa.sleep(2000);
  });
  const o = await qa.must(lead, "GET", `/orgs/${org.id}`);
  t.ok(o.settings.approvalRequired === true && o.settings.fourEyes === true, "approval and four-eyes are saved", o.settings);
  st.team = true;
  await save();
}
stop("team");

// ------------------------------------------------------------------ 5. two estimators, the same question, two answers
const people = Object.fromEntries(await Promise.all(Object.entries(st.people).map(async ([k, v]) => [k, { ...v, ...(await qa.signIn(v.email)) }])));
const P = (name) => `${O}/projects/${st.projects[name].id}`;
async function waitRun(page, old, ms = 1_800_000) {
  await page.waitForFunction((o) => { const e = document.querySelector('[data-testid="current-run"]'); return e && e.getAttribute("data-run") !== o && ["complete", "needs_input", "failed"].includes(e.getAttribute("data-status")); }, old ?? null, { timeout: ms });
  return { id: await page.getByTestId("current-run").getAttribute("data-run"), status: await page.getByTestId("current-run").getAttribute("data-status") };
}
async function generate(page) {
  const before = await page.getByTestId("current-run").getAttribute("data-run").catch(() => null);
  await page.getByTestId("generate").click();
  return waitRun(page, before);
}
const questionsOf = async (who, runId) => { const r = await qa.must(who, "GET", `/runs/${runId}/questions`); return r.items ?? r; };
const boqUrl = (name) => `${P(name)}/boqs/${st.boqs[name].id}`;
st.boqs ??= {};
for (const [key, name] of [["est1", "North block"], ["est2", "South block"]]) {
  if (st.boqs[name]?.run) continue;
  const who = people[key];
  const page = await as(who);
  await time.step(`${key}: a BoQ in ${name}, Generate`, async () => {
    await page.goto(`${P(name)}/boqs`);
    await page.getByTestId("new-boq").click();
    const dlg = page.getByTestId("create-boq-dialog");
    await dlg.waitFor({ timeout: 15_000 });
    await page.getByTestId("boq-name").fill(`${name} – tender`);
    for (const c of await dlg.locator('[data-testid^="create-model-"]').all()) if (!(await c.isChecked())) await c.check();
    const rsText = (await dlg.locator("select").first().locator("option:checked").innerText().catch(() => "")).trim();
    t.ok(/rules/i.test(rsText) && rsText.includes(org.name.split(" ")[0]), `${key}: the new BoQ starts with the firm's rule set`, rsText);
    await page.getByTestId("create-boq-submit").click();
    await page.waitForURL(/\/boqs\/[0-9a-f-]{36}/, { timeout: 30_000 });
    st.boqs[name] = { id: page.url().match(/boqs\/([0-9a-f-]{36})/)[1] };
    await page.getByTestId("generate").waitFor({ timeout: 30_000 });
    const r = await generate(page);
    st.boqs[name].run = r.id;
    t.ok(r.status !== "failed", `${key}: the run in ${name} finishes`, r);
  });
  await save();
}
// the question both are asked: the first contradiction with a choice (same model, same rules → same id in both)
if (!st.q) {
  const qn = await questionsOf(people.est1, st.boqs["North block"].run);
  const qs = await questionsOf(people.est2, st.boqs["South block"].run);
  const pick = qn.filter((q) => q.kind === "contradiction" && q.answer?.kind === "choice" && (q.answer.options ?? []).length >= 2).sort((a, b) => a.id.localeCompare(b.id))[0];
  t.ok(pick && qs.some((q) => q.id === pick.id), "both projects are asked the same contradiction (same question id)", pick?.id);
  st.q = { id: pick.id, message: pick.message, options: pick.answer.options.map((o) => ({ value: o.value, recommended: !!o.recommended, label: o.label })) };
  await save();
}
const Q = st.q;
const rowOf = (page) => page.locator(`[data-testid="question-row"][data-question-id="${Q.id}"]`);
async function openQuestions(page, name, state = "unanswered") {
  await page.goto(`${boqUrl(name)}?tab=questions`);
  await page.getByTestId("questions-tab").waitFor({ timeout: 30_000 });
  await qa.sleep(1000);
  if (state !== "unanswered") { await page.getByTestId("questions-state").selectOption(state); await qa.sleep(800); }
  await rowOf(page).waitFor({ timeout: 30_000 });
  return rowOf(page);
}
const answerOf = async (who, name) => (await qa.must(who, "GET", `/projects/${st.projects[name].id}/decisions`)).find((d) => d.questionId === Q.id && !d.supersededAt);
if (!st.answered1) {
  const page = await as(people.est1);
  await time.step("est1 answers in North with the suggested option", async () => {
    const row = await openQuestions(page, "North block");
    await row.locator('input[type="radio"]:checked').click();
    st.answered1 = (await per.until(() => answerOf(people.est1, "North block"), 20_000, 500, "est1's decision"))?.answer;
  });
  t.ok(JSON.stringify(st.answered1) === JSON.stringify(Q.options.find((o) => o.recommended)?.value ?? Q.options[0].value), "est1's click stores the suggested answer", st.answered1);
  await save();
}
if (!st.answered2) {
  const page = await as(people.est2);
  await time.step("est2 sees est1's answer in South, answers differently", async () => {
    const row = await openQuestions(page, "South block");
    const other = (await row.getByTestId("other-answers").innerText({ timeout: 20_000 }).catch(() => "")).replace(/\s+/g, " ");
    st.otherSeenBy2 = other;
    t.ok(/North block/.test(other), "est2 (on both projects through the team) sees North's answer, named", other);
    await qa.shot(page, "QA-S-213-other-answers");
    await row.locator('input[type="radio"]:not(:checked)').first().click();
    st.answered2 = (await per.until(() => answerOf(people.est2, "South block"), 20_000, 500, "est2's decision"))?.answer;
  });
  t.ok(st.answered2 && JSON.stringify(st.answered2) !== JSON.stringify(st.answered1), "est2's answer differs from est1's", [st.answered1, st.answered2]);
  await save();
}
if (!st.boqs["South block"].run2) {
  const page = await as(people.est2);
  await time.step("est2 applies her answer: Generate in South", async () => {
    await page.goto(boqUrl("South block"));
    await page.getByTestId("generate").waitFor({ timeout: 30_000 });
    st.boqs["South block"].run2 = (await generate(page)).id;
  });
  await save();
}
if (!st.proposed) {
  const page = await as(people.est1);
  await time.step("est1 sees that South answered differently", async () => {
    const row = await openQuestions(page, "North block", "all");
    const other = (await row.getByTestId("other-answers").innerText({ timeout: 20_000 }).catch(() => "")).replace(/\s+/g, " ");
    t.ok(/South block/.test(other), "est1 sees South's different answer on the answered question", other);
    await page.goto(`${P("North block")}/decisions`);
    const d = page.locator(`[data-testid="decision-row"][data-question-id="${Q.id}"]`);
    await d.waitFor({ timeout: 30_000 });
    t.ok(await d.getByTestId("decision-differs").isVisible().catch(() => false), "the Decisions page marks the decision as differing elsewhere");
  });
  const p2 = await as(people.est2);
  await time.step("est2 proposes the South answer as the firm's", async () => {
    await p2.goto(`${P("South block")}/decisions`);
    const d = p2.locator(`[data-testid="decision-row"][data-question-id="${Q.id}"]`);
    await d.waitFor({ timeout: 30_000 });
    await d.getByTestId("decision-propose").click();
    await p2.getByTestId("propose-dialog").waitFor();
    await p2.getByTestId("propose-note").fill("South measured this on the drawings; let's do it the same everywhere");
    await p2.getByTestId("propose-confirm").click();
    await p2.getByTestId("propose-dialog").waitFor({ state: "hidden", timeout: 15_000 });
  });
  const props = await qa.must(lead, "GET", `/orgs/${org.id}/decision-proposals?status=open`);
  t.ok(props.some((p) => p.questionId === Q.id || JSON.stringify(p).includes(Q.id)), "the proposal is open for the firm", props.length);
  st.proposed = true;
  await save();
}
if (!st.accepted2) {
  const page = await as(lead);
  await time.step("the lead accepts the proposal in Library › Answers", async () => {
    await page.goto(`${O}/library/answers`);
    await page.getByTestId("answers-across-projects").waitFor({ timeout: 30_000 });
    const row = page.locator(`[data-testid="proposal-row"][data-question-id="${Q.id}"]`);
    await row.waitFor({ timeout: 30_000 });
    const conflict = await page.getByTestId("answer-conflict").count();
    t.ok(conflict > 0, "the lead sees the conflicting answers across projects", conflict);
    await qa.shot(page, "QA-S-213-proposals", { fullPage: true });
    await row.getByTestId("proposal-accept").click();
    await page.getByTestId("proposal-dialog").waitFor();
    await page.getByTestId("proposal-confirm").click();
    await page.getByTestId("proposal-dialog").waitFor({ state: "detached", timeout: 15_000 });
  });
  st.accepted2 = true;
  await save();
}
if (!st.firmUsed) {
  const page = await as(people.est1);
  await time.step("est1 is offered the firm's answer in North and uses it; Generate", async () => {
    const row = await openQuestions(page, "North block", "all");
    await row.getByTestId("firm-answer").waitFor({ timeout: 30_000 });
    await qa.shot(page, "QA-S-213-firm-answer");
    await row.getByTestId("use-firm-answer").click();
    const used = await per.until(async () => { const d = await answerOf(people.est1, "North block"); return d && JSON.stringify(d.answer) === JSON.stringify(st.answered2) ? d : null; }, 20_000, 500, "firm answer used");
    t.ok(!!used, "\"Use the firm's answer\" replaces est1's answer with South's", used?.answer);
    await page.goto(boqUrl("North block"));
    await page.getByTestId("generate").waitFor({ timeout: 30_000 });
    st.boqs["North block"].run2 = (await generate(page)).id;
  });
  st.firmUsed = true;
  await save();
}
{
  const n = await prj.linesWithTrace(people.est1, st.boqs["North block"].run2);
  const s = await prj.linesWithTrace(people.est2, st.boqs["South block"].run2);
  const diff = prj.diffLines(n, s);
  st.answerEffect = prj.diffLines(await prj.linesWithTrace(people.est1, st.boqs["North block"].run), n);
  t.ok(n.length > 0 && diff.length === 0, "with the firm's answer the two estimators' BoQs have the same lines and quantities", diff.slice(0, 5));
  const firm = (await questionsOf(people.est1, st.boqs["North block"].run2)).find((q) => q.id === Q.id)?.firmAnswer;
  t.ok(firm && JSON.stringify(firm.answer) === JSON.stringify(st.answered2), "the question carries the firm's answer now", firm);
}
stop("answers");

// ------------------------------------------------------------------ 6. review: est1 submits North, appr approves, est1 saves; four eyes
const revOf = async (who, name) => (await qa.must(who, "GET", `/boqs/${st.boqs[name].id}`)).currentRevision;
async function submit(page, name, reviewerName, message) {
  await page.goto(boqUrl(name));
  await page.getByTestId("submit-for-review").waitFor({ timeout: 30_000 });
  t.ok((await page.getByTestId("save-version").count()) === 0, `${name}: with approval on the header offers Submit, not Save`);
  await page.getByTestId("submit-for-review").click();
  const dlg = page.getByTestId("submit-dialog");
  await dlg.waitFor();
  await dlg.getByTestId("reviewer").first().waitFor({ timeout: 15_000 });
  const names = await dlg.getByTestId("reviewer").evaluateAll((els) => els.map((e) => e.getAttribute("data-name")));
  await dlg.locator(`[data-testid="reviewer"][data-name="${reviewerName}"]`).check();
  await dlg.getByTestId("submit-message").fill(message);
  await dlg.getByTestId("save-not-modelled-tick").check();
  await dlg.getByTestId("submit-review").click();
  await dlg.waitFor({ state: "hidden", timeout: 20_000 });
  await page.getByTestId("review-strip").waitFor({ timeout: 20_000 });
  return names;
}
if (!st.northIssued) {
  const p1 = await as(people.est1);
  const pa = await as(people.appr);
  if ((await revOf(lead, "North block")).status === "draft") {
  await time.step("est1 submits North for review to Ari", async () => {
    const names = await submit(p1, "North block", "Ari Approver", "North tender for review — firm answer applied");
    t.ok(names.includes("Ari Approver") && !names.includes("Erik Estimator"), "the reviewers offered include the approver, not the submitter", names);
  });
  t.ok((await revOf(lead, "North block")).status === "in_review", "North's version is in review");
  await time.step("Ari approves North on the Review tab", async () => {
    await pa.goto(`${boqUrl("North block")}?tab=review`);
    await pa.getByTestId("review-tab").waitFor({ timeout: 30_000 });
    await pa.getByTestId("approve").click();
    await per.until(async () => (await revOf(lead, "North block")).status === "approved" || null, 20_000, 500, "approved");
  });
  }
  const pv = await as(people.view);
  await pv.goto(`${boqUrl("North block")}`);
  await pv.getByTestId("boq-header").waitFor({ timeout: 30_000 });
  t.ok((await pv.getByTestId("approve").count()) === 0 && (await pv.getByTestId("save-approved").count()) === 0 && (await pv.getByTestId("generate").count()) === 0, "Vera (viewer) can read North but has no Approve, Save or Generate");
  // permissions.md: the approver or a lead saves the approved version (the estimator doesn't)
  await p1.goto(boqUrl("North block"));
  await p1.getByTestId("review-strip").waitFor({ timeout: 30_000 });
  t.ok((await p1.getByTestId("save-approved").count()) === 0, "est1 (estimator) has no Save on the approved version (permissions.md)");
  await time.step("Ari saves the approved version", async () => {
    await pa.goto(boqUrl("North block"));
    await pa.getByTestId("save-approved").click();
    const dlg = pa.getByTestId("save-version-dialog");
    await dlg.waitFor();
    await dlg.getByTestId("version-note").fill("Tender issue, approved by Ari");
    await dlg.getByTestId("save-version-submit").click();
    await dlg.waitFor({ state: "hidden", timeout: 20_000 });
  });
  const revs = await qa.must(lead, "GET", `/boqs/${st.boqs["North block"].id}/revisions`);
  const A = (revs.items ?? revs).find((r) => r.label === "A");
  t.ok(A?.status === "issued" && A.approvedBy?.id === people.appr.id && A.submittedBy?.id === people.est1.id && A.issuedBy?.id === people.appr.id, "North A is issued: submitted by Erik, approved and saved by Ari", { status: A?.status, approvedBy: A?.approvedBy?.name, submittedBy: A?.submittedBy?.name });
  st.northIssued = true;
  await save();
}
if (!st.southFourEyes) {
  const pl = await as(lead);
  await time.step("the lead submits South to herself and Ari; four eyes stops her approving", async () => {
    await pl.goto(boqUrl("South block"));
    await pl.getByTestId("submit-for-review").waitFor({ timeout: 30_000 });
    await pl.getByTestId("submit-for-review").click();
    const dlg = pl.getByTestId("submit-dialog");
    await dlg.waitFor();
    await dlg.getByTestId("reviewer").first().waitFor({ timeout: 15_000 });
    await dlg.locator('[data-testid="reviewer"][data-name="Ari Approver"]').check();
    const self = dlg.locator('[data-testid="reviewer"][data-name="Lena Lead"]');
    st.selfOffered = await self.count();
    await dlg.getByTestId("submit-message").fill("South for review");
    await dlg.getByTestId("save-not-modelled-tick").check();
    await dlg.getByTestId("submit-review").click();
    await dlg.waitFor({ state: "hidden", timeout: 20_000 });
    await pl.getByTestId("review-strip").waitFor({ timeout: 20_000 });
    await pl.reload();
    await pl.getByTestId("review-strip").waitFor({ timeout: 20_000 });
    t.ok((await pl.getByTestId("approve").count()) === 0, "the submitting lead has no Approve button (four eyes)");
    await qa.shot(pl, "QA-S-213-four-eyes");
  });
  const R = (await revOf(lead, "South block")).id;
  const selfApprove = await qa.call(lead, "POST", `/revisions/${R}/approve`, {});
  t.ok(selfApprove.status === 403 && (selfApprove.body?.code ?? "") === "four_eyes", "her own approval is refused: 403 four_eyes", `${selfApprove.status} ${selfApprove.body?.code}`);
  st.southFourEyes = true;
  await save();
}
stop("review");

// ------------------------------------------------------------------ 7. the lead's overview: team view, audit, usage
{
  const page = await as(lead);
  await time.step("Team view: reviews and open questions across projects", async () => {
    await page.goto(`${O}/team`);
    await page.getByTestId("team-view").waitFor({ timeout: 30_000 });
    await qa.sleep(1500);
    const reviews = Number(await page.getByTestId("team-reviews").getAttribute("data-count"));
    const questions = Number(await page.getByTestId("team-questions").getAttribute("data-count"));
    const text = (await page.getByTestId("team-reviews").innerText()).replace(/\s+/g, " ");
    t.ok(reviews >= 1 && /South block/.test(text), "the team view lists South's review in progress", { reviews, text: text.slice(0, 160) });
    st.teamQuestions = questions;
    await page.getByTestId("team-project").selectOption({ label: "North block" }).catch(() => {});
    await qa.sleep(1000);
    await qa.shot(page, "QA-S-213-team-view", { fullPage: true });
  });
  await time.step("Audit log: who did what", async () => {
    await page.goto(`${O}/settings/audit`);
    await page.getByTestId("audit-view").waitFor({ timeout: 30_000 });
    await page.getByTestId("audit-row").first().waitFor({ timeout: 30_000 });
    const rows = await page.getByTestId("audit-row").evaluateAll((els) => els.map((e) => ({ action: e.getAttribute("data-action"), text: e.innerText.replace(/\s+/g, " ") })));
    st.auditActions = [...new Set(rows.map((r) => r.action))];
    const want = ["revision.approved", "revision.submitted"];
    t.ok(want.every((a) => st.auditActions.includes(a)), "the audit log shows the submission and approval", st.auditActions);
    const approved = rows.find((r) => r.action === "revision.approved");
    t.ok(approved && /Ari Approver/.test(approved.text), "the approval names Ari as the actor", approved?.text);
    t.ok(rows.some((r) => /Erik Estimator|Ema Estimator/.test(r.text)), "the estimators' actions are attributed to them", rows.slice(0, 4).map((r) => r.text));
    await qa.shot(page, "QA-S-213-audit", { fullPage: true });
  });
  const dbAudit = qa.sql(`SELECT string_agg(DISTINCT action, ',') FROM audit_events WHERE org_id = ${qa.quote(org.id)}`);
  t.ok(/member|invit/.test(dbAudit) && /proposal/.test(dbAudit), "invitations and the accepted proposal are audited too", dbAudit);
  await time.step("Usage: CSV of the month", async () => {
    await page.goto(`${O}/settings/usage`);
    await page.getByTestId("usage-settings").waitFor({ timeout: 30_000 });
    const dl = page.waitForEvent("download", { timeout: 30_000 });
    await page.getByTestId("usage-csv").first().click();
    const d = await dl;
    const file = path.join(qa.SCREENSHOTS, `QA-S-213-${d.suggestedFilename()}`);
    await d.saveAs(file);
    const csv = await readFile(file, "utf8");
    const lines = csv.trim().split(/\r?\n/);
    st.usageCsv = { name: d.suggestedFilename(), lines: lines.length, head: lines[0] };
    t.ok(lines.length >= 2 && /Erik Estimator|Ema Estimator|Lena Lead|@/.test(csv), "the usage CSV lists the month's runs by member", st.usageCsv);
  });
}

const problems = contexts.flatMap((c) => per.problems(c));
t.ok(problems.length === 0, "no console errors, failed requests or 5xx in the journey", problems.slice(0, 5));
await qa.evidence("QA-S-213-journey", { org: { id: org.id, slug: org.slug }, presets: st.presets, projects: st.projects, people: Object.fromEntries(Object.entries(st.people).map(([k, v]) => [k, { email: v.email, landed: v.landed }])), seats: st.seats, seatsAfter: st.seatsAfter, quotaText: st.quotaText, question: Q, answers: { north: st.answered1, south: st.answered2 }, answerEffect: st.answerEffect, otherSeen: st.otherSeenBy2, audit: st.auditActions, usageCsv: st.usageCsv, timings: time.steps });
await browser.close();
const r = t.done();
console.log(`QA-S-213: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
