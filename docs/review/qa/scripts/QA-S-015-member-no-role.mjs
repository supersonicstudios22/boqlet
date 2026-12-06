// QA-S-015: an org member without a project role: the project isn't listed, URL and API answer 404 (not 403), and
// the empty state points a member who can't create projects to who to ask (C-32, G-017).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { join, personOf, teamOrg } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-015");
const { org, owner } = await teamOrg("a15");
const project = await qa.createProject(owner, org.id, "P-auth-15 hidden");
const boq = await qa.createBoq(owner, project.id, "B-auth-15");
const member = await personOf("member");
await join(owner, org.id, member, "member");
const unknownId = "01a00000-0000-7000-8000-000000000000";
const browser = await chromium.launch();
try {
  // API
  const list = await qa.must(member, "GET", `/orgs/${org.id}/projects`);
  const items = list.items ?? list;
  t.ok(!items.some((p) => p.id === project.id), "GET /orgs/{id}/projects doesn't list the project", items.map((p) => p.name));
  const unknown = await qa.call(member, "GET", `/projects/${unknownId}`);
  for (const p of [`/projects/${project.id}`, `/projects/${project.id}/boqs`, `/boqs/${boq.id}`, `/projects/${project.id}/models`, `/projects/${project.id}/members`, `/projects/${project.id}/decisions`]) {
    const r = await qa.call(member, "GET", p);
    t.ok(r.status === 404 && JSON.stringify(r.body) === JSON.stringify(unknown.body), `GET ${p.replace(/[0-9a-f-]{36}/g, "{id}")} → 404, same body as an unknown id`, `${r.status} ${r.body?.code}`);
  }
  const join2 = await qa.call(member, "POST", `/projects/${project.id}/members`, { userId: member.id, role: "lead" });
  t.ok(join2.status === 404, "adding oneself to the project → 404", join2.status);
  const search = await qa.call(member, "GET", `/orgs/${org.id}/search?q=hidden`);
  t.ok(search.status === 200 && !JSON.stringify(search.body).includes("P-auth-15"), "the org search doesn't reveal the project", `${search.status} ${JSON.stringify(search.body).slice(0, 120)}`);
  const team = await qa.call(member, "GET", `/orgs/${org.id}/team`);
  t.ok(team.status === 403, "team view for a member leading nothing → 403", team.status);

  // UI
  const ctx = await qa.signedInContext(browser, member);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${org.slug}`);
  await page.waitForLoadState("networkidle").catch(() => {});
  const dash = await page.locator("main").innerText().catch(() => "");
  t.ok(!dash.includes("P-auth-15"), "the dashboard doesn't name the project");
  await qa.shot(page, "QA-S-015-dashboard");
  await page.goto(`${qa.APP}/${org.slug}/projects`);
  await page.getByTestId("projects-empty").waitFor({ timeout: 15000 }).catch(() => {});
  const variantDefault = await page.getByTestId("projects-empty").getAttribute("data-variant").catch(() => null);
  t.ok(!(await page.locator("main").innerText()).includes("P-auth-15"), "the projects page doesn't list it");
  t.ok(variantDefault === "create", "with projectCreation at its default the member may create, so the empty state offers New project", variantDefault);
  await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}`);
  await page.waitForLoadState("networkidle").catch(() => {});
  const nf = await page.locator("body").innerText();
  t.ok(/not found|doesn't exist/i.test(nf) && !nf.includes("P-auth-15"), "the project URL shows the not-found page", nf.slice(0, 100).replace(/\s+/g, " "));
  await qa.shot(page, "QA-S-015-not-found");
  await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`);
  await page.waitForLoadState("networkidle").catch(() => {});
  t.ok(!(await page.locator("body").innerText()).includes("B-auth-15"), "the BoQ URL shows no BoQ data");
  // leads_and_admins: the member can't create; the empty state names who to ask
  await qa.must(owner, "PATCH", `/orgs/${org.id}`, { settings: { projectCreation: "leads_and_admins" } });
  await page.goto(`${qa.APP}/${org.slug}/projects`);
  await page.getByTestId("projects-empty").waitFor({ timeout: 15000 }).catch(() => {});
  const v2 = await page.getByTestId("projects-empty").getAttribute("data-variant").catch(() => null);
  const txt = await page.getByTestId("projects-empty").innerText().catch(() => "");
  t.ok(v2 === "member" && /owner or admin/i.test(txt) && !/New project/.test(txt), "with leads_and_admins the empty state says who to ask, no New project", txt);
  t.ok(await page.getByRole("link", { name: /new project/i }).count() === 0, "no New project button for the member");
  await qa.shot(page, "QA-S-015-member-empty");
  const create = await qa.call(member, "POST", `/orgs/${org.id}/projects`, { name: "Not allowed" });
  t.ok(create.status === 403 && create.body?.details?.setting === "projectCreation" || create.body?.setting === "projectCreation", "creating a project then → 403 with setting projectCreation", `${create.status} ${JSON.stringify(create.body)}`);
  const problems = ctx.qa.problems().filter((p) => !/status of 404/.test(p.text));
  t.ok(problems.length === 0, "no console errors other than the 404s", problems.map((p) => `${p.kind} ${p.text}`).slice(0, 5));
} finally {
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
