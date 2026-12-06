// QA-S-038 · Who may create projects (`projectCreation = leads_and_admins`, review C-32).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-038");
const { owner, org: o } = await org.orgOn("qa-org-pc", "team");
const admin = await org.member(owner, o.id, "qa-org-pc-admin", "admin");
const member = await org.member(owner, o.id, "qa-org-pc-member", "member");
const lib = await org.member(owner, o.id, "qa-org-pc-lib", "library_editor");
await qa.must(owner, "PATCH", `/orgs/${o.id}`, { settings: { projectCreation: "leads_and_admins" } });

// 1. A member and a library editor who lead nothing. Then each makes a sample (always allowed) and tries again:
// leading the sample must not open project creation.
const sampleUser = await org.member(owner, o.id, "qa-org-pc-sample", "member");
for (const [who, label] of [[sampleUser, "member"], [lib, "library editor"]]) {
  const r = await qa.call(who, "POST", `/orgs/${o.id}/projects`, { name: `By ${label}` });
  t.ok(r.status === 403 && r.body?.code === "forbidden" && r.body?.details?.setting === "projectCreation",
    `1. a ${label} who leads nothing gets 403 forbidden {"setting":"projectCreation"}`, { status: r.status, body: r.body });
  const s = await qa.call(who, "POST", `/orgs/${o.id}/projects`, { name: `Sample by ${label}`, sample: "duplex" });
  t.ok(s.status === 201, `the sample is always allowed (${label})`, { status: s.status, code: s.body?.code });
  const role = (await qa.must(who, "GET", `/projects/${s.body.id}/members`)).find((m) => m.user.id === who.id)?.role;
  const again = await qa.call(who, "POST", `/orgs/${o.id}/projects`, { name: `After the sample by ${label}` });
  t.ok(again.status === 403, `leading their own sample doesn't let a ${label} create projects`, { sampleRole: role, status: again.status, id: again.body?.id });
}
const byAdmin = await qa.call(admin, "POST", `/orgs/${o.id}/projects`, { name: "By admin" });
t.ok(byAdmin.status === 201, "an admin creates projects", byAdmin.status);

// The UI: no New project; who to ask instead.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, member);
const list = await org.open(ctx, `/${o.slug}/projects`);
await list.waitForTimeout(1500);
const newButtons = await list.getByRole("link", { name: /new project/i }).count() + await list.getByRole("button", { name: /new project/i }).count();
const listText = await list.locator("main").innerText();
t.ok(newButtons === 0, "the projects list shows no New project button", newButtons);
t.ok(/ask|owner|admin|lead/i.test(listText), "it says whom to ask", listText.replace(/\s+/g, " ").slice(0, 300));
await qa.shot(list, "QA-S-038-member-projects");
const direct = await org.open(ctx, `/${o.slug}/projects/new`);
await direct.waitForTimeout(1500);
const dText = await direct.locator("main").innerText().catch(() => "");
const createBtn = direct.getByRole("button", { name: /create/i });
// BUG-056: the page shows no form to someone who may not create projects; it says who does and whom to ask.
let directOutcome = (await direct.getByTestId("new-project-not-allowed").count()) ? dText.replace(/\s+/g, " ") : "no form";
if (await createBtn.count()) {
  await direct.locator("input").first().fill("Typed by member").catch(() => {});
  await createBtn.first().click().catch(() => {});
  await direct.waitForTimeout(1500);
  directOutcome = (await direct.locator("[role=alert]").allInnerTexts()).join(" | ") || "(no message)";
}
t.ok(!/Typed by member/.test(JSON.stringify(await qa.must(owner, "GET", `/orgs/${o.id}/projects`))), "the member can't create one through /projects/new either", directOutcome || dText.slice(0, 200));
await qa.shot(direct, "QA-S-038-member-new");
t.ok(/owner|admin|lead/i.test(directOutcome), "/projects/new tells the member why (owners, admins and leads): instead of the form, or after Create", directOutcome);

// 2. Make the member lead of one project; create again.
await qa.must(owner, "POST", `/projects/${byAdmin.body.id}/members`, { userId: member.id, role: "lead" });
const r2 = await qa.call(member, "POST", `/orgs/${o.id}/projects`, { name: "By the new lead" });
t.ok(r2.status === 201, "2. once they lead a project they create one", { status: r2.status, code: r2.body?.code });
await list.reload({ waitUntil: "load" });
await list.waitForTimeout(1500);
const newAfter = await list.getByRole("link", { name: /new project/i }).count() + await list.getByRole("button", { name: /new project/i }).count();
t.ok(newAfter > 0, "the lead now sees New project", newAfter);
// Leading an archived project doesn't count.
const lead2 = await org.member(owner, o.id, "qa-org-pc-lead2", "member");
const p2 = await qa.must(owner, "POST", `/orgs/${o.id}/projects`, { name: "To archive" });
await qa.must(owner, "POST", `/projects/${p2.id}/members`, { userId: lead2.id, role: "lead" });
const arch = await qa.call(owner, "POST", `/projects/${p2.id}/archive`);
const r3 = await qa.call(lead2, "POST", `/orgs/${o.id}/projects`, { name: "By an archived lead" });
t.ok(arch.status < 300 ? r3.status === 403 : true, "leading only an archived project doesn't allow creating", { archive: arch.status, create: r3.status });
// Back to everyone: the member without a lead role may create again.
await qa.must(owner, "PATCH", `/orgs/${o.id}`, { settings: { projectCreation: "everyone" } });
const r4 = await qa.call(lib, "POST", `/orgs/${o.id}/projects`, { name: "Everyone again" });
t.ok(r4.status === 201, "with projectCreation everyone, a library editor creates projects", r4.status);
t.ok(org.problems(ctx).filter((p) => !p.includes("403")).length === 0, "no console errors (other than the refused create)", org.problems(ctx));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
