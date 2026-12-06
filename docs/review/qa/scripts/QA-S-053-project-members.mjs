// QA-S-053 · Project members: one, bulk, copy, remove several, keep a lead.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-053");
const { owner, org } = await prj.teamOrg("qa-prj-053");
const lead = await prj.member(owner, org.id, "qa-prj-053-lead", "member");
const ppl = {};
for (const k of ["a", "b", "c", "d", "e", "f"]) ppl[k] = await prj.member(owner, org.id, `qa-prj-053-${k}`, "member", undefined, `Person ${k.toUpperCase()}`);
const outsider = await qa.person("qa-prj-053-outsider");          // has an account, not in the org

const project = await qa.createProject(lead, org.id, `QA-S-053 ${qa.RUN}`);
const other = await qa.createProject(owner, org.id, `QA-S-053 other ${qa.RUN}`);
await prj.toProject(owner, other.id, ppl.e, "approver");
await prj.toProject(owner, other.id, ppl.f, "viewer");
await prj.toProject(owner, other.id, ppl.a, "lead");               // a is on both: keeps the role given first
const team = await qa.must(owner, "POST", `/orgs/${org.id}/teams`, { name: `QA053 team ${qa.RUN}`, defaultRole: "estimator", memberIds: [ppl.c.id, ppl.d.id] });

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, lead);
const page = await ctx.newPage();
const url = `${qa.APP}/${org.slug}/projects/${project.id}/settings`;
await prj.open(page, url, /\S/);
// 1. one person as viewer, then approver (UI)
await page.fill('[data-testid="project-member-email"]', ppl.a.email);
await page.selectOption("#pm-role", "viewer");
await page.click('[data-testid="project-member-add"]');
const rowA = page.locator(`[data-testid="project-member-${ppl.a.email}"]`);
await rowA.waitFor({ timeout: 15_000 });
let m = await qa.must(lead, "GET", `/projects/${project.id}/members`);
t.ok(m.find((x) => x.user.id === ppl.a.id)?.role === "viewer", "A added as viewer");
await rowA.locator("select").selectOption("approver");
await page.waitForTimeout(1500);
m = await qa.must(lead, "GET", `/projects/${project.id}/members`);
t.ok(m.find((x) => x.user.id === ppl.a.id)?.role === "approver", "A changed to approver");
// UI: an outsider's address gives the inline hint
await page.fill('[data-testid="project-member-email"]', outsider.email);
await page.click('[data-testid="project-member-add"]');
await page.waitForTimeout(800);
const hint = (await page.locator('[data-testid="add-project-member"]').innerText()).replace(/\s+/g, " ");
t.ok(/org|organi[sz]ation|member/i.test(hint), "UI: an address outside the org gets an inline hint", hint.slice(0, 160));

// 2. bulk: people + team + another project's members in one step
const bulkNoRole = await qa.call(lead, "POST", `/projects/${project.id}/members/bulk`, { userIds: [ppl.b.id] });
t.ok(bulkNoRole.status === 400, "bulk with userIds and no role: 400 with a reason", `${bulkNoRole.status} ${bulkNoRole.body?.message}`);
const unseen = await qa.call(lead, "POST", `/projects/${project.id}/members/bulk`, { fromProjectId: other.id });
t.ok(unseen.status === 404, "copying from a project the lead can't see: 404 (nothing disclosed)", unseen.status);
await prj.toProject(owner, other.id, lead, "viewer");
const bulk = await qa.must(lead, "POST", `/projects/${project.id}/members/bulk`, { teamIds: [team.id], fromProjectId: other.id });
t.ok(!bulk.added.some((x) => x.user.id === lead.id) && bulk.skipped.some((s) => s.userId === lead.id && s.reason === "already_member"), "the lead (viewer on the other project) keeps lead", bulk.skipped);
const bulkB = await qa.must(lead, "POST", `/projects/${project.id}/members/bulk`, { userIds: [ppl.b.id], role: "estimator" });
t.ok(bulkB.added.some((x) => x.user.id === ppl.b.id), "bulk userIds with a role adds B", bulkB.added.length);
m = await qa.must(lead, "GET", `/projects/${project.id}/members`);
const role = (p) => m.find((x) => x.user.id === p.id)?.role;
t.ok(["c", "d"].every((k) => role(ppl[k]) === "estimator"), "team members added with the team's default role", { c: role(ppl.c), d: role(ppl.d) });
t.ok(role(ppl.e) === "approver" && role(ppl.f) === "viewer", "another project's members added with their role there", { e: role(ppl.e), f: role(ppl.f) });
t.ok(role(ppl.a) === "approver", "someone already on it keeps their role (A stays approver, not lead from the other project)", role(ppl.a));
t.ok(bulk.skipped.some((s) => s.userId === ppl.a.id && s.reason === "already_member"), "A reported skipped already_member", bulk.skipped);
t.ok(m.find((x) => x.user.id === ppl.c.id)?.viaTeam?.name === team.name, "team members carry 'Added via' the team", m.find((x) => x.user.id === ppl.c.id)?.viaTeam);
const bulkOutsider = await qa.must(lead, "POST", `/projects/${project.id}/members/bulk`, { userIds: [outsider.id], role: "viewer" });
t.ok(bulkOutsider.skipped.some((s) => s.userId === outsider.id && s.reason === "not_org_member"), "bulk: outsider skipped not_org_member", bulkOutsider.skipped);
await page.reload();
await prj.open(page, url, /Person C/);
const via = (await page.locator(`[data-testid="project-member-${ppl.c.email}"] [data-testid="project-member-via"]`).innerText()).trim();
t.ok(via.includes(team.name), "UI 'Added via' shows the team", via);
await qa.shot(page, "QA-S-053-members", { fullPage: true });

// 3. single add of someone already on it, and of a non-member
const again = await qa.call(lead, "POST", `/projects/${project.id}/members`, { userId: ppl.a.id, role: "viewer" });
t.ok(again.status === 409 && again.body?.code === "already_member", "single add of a member: 409 already_member", `${again.status} ${again.body?.code}`);
const nonMember = await qa.call(lead, "POST", `/projects/${project.id}/members`, { userId: outsider.id, role: "viewer" });
t.ok(nonMember.status === 409 && nonMember.body?.code === "not_org_member", "single add of a non-member: 409 not_org_member", `${nonMember.status} ${nonMember.body?.code}`);
const bogus = await qa.call(lead, "POST", `/projects/${project.id}/members`, { userId: "00000000-0000-0000-0000-000000000000", role: "viewer" });
t.ok(bogus.status >= 400 && bogus.status < 500, "single add of an unknown id: 4xx", `${bogus.status} ${bogus.body?.code}`);

// 4. remove several (UI), then every lead
await page.locator(`[data-testid="project-member-pick-${ppl.e.email}"]`).check();
await page.locator(`[data-testid="project-member-pick-${ppl.f.email}"]`).check();
await page.click('[data-testid="project-remove-selected"]');
await page.click('[data-testid="project-remove-selected-confirm"]'); // BUG-014: removing asks first
await page.waitForTimeout(2000);
m = await qa.must(lead, "GET", `/projects/${project.id}/members`);
t.ok(!role(ppl.e) && !role(ppl.f), "UI: E and F removed together", m.map((x) => x.user.name));
const leadsBefore = m.filter((x) => x.role === "lead").map((x) => x.user.id);
const allLeads = await qa.call(lead, "POST", `/projects/${project.id}/members/remove`, { userIds: [...leadsBefore, ppl.c.id] });
t.ok(allLeads.status === 409 && allLeads.body?.code === "last_lead", "removing every lead: 409 last_lead", `${allLeads.status} ${allLeads.body?.code}`);
m = await qa.must(lead, "GET", `/projects/${project.id}/members`);
t.ok(role(ppl.c) === "estimator" && role(lead) === "lead", "nothing removed after last_lead");
t.ok(leadsBefore.length === 2 && leadsBefore.includes(owner.id), "the copy brought the other project's lead (the owner) in as lead", leadsBefore.length);
const dropOwner = await qa.call(lead, "DELETE", `/projects/${project.id}/members/${owner.id}`);
t.ok(dropOwner.status === 204, "one of two leads can be removed", dropOwner.status);
const lastSingle = await qa.call(lead, "DELETE", `/projects/${project.id}/members/${lead.id}`);
t.ok(lastSingle.status === 409 && lastSingle.body?.code === "last_lead", "single removal of the only lead: 409 last_lead", `${lastSingle.status} ${lastSingle.body?.code}`);
const demote = await qa.call(lead, "PATCH", `/projects/${project.id}/members/${lead.id}`, { role: "viewer" });
t.ok(demote.status === 409, "demoting the only lead: 409", `${demote.status} ${demote.body?.code}`);
// UI: try removing the only lead by its own Remove button
await page.reload();
await prj.open(page, url, /Person C/);
await page.locator(`[data-testid="project-member-${lead.email}"]`).getByRole("button", { name: /Remove/ }).click();
await page.click('[data-testid="project-member-remove-confirm"]'); // BUG-014: removing asks first
await page.waitForTimeout(1500);
const toastText = (await page.locator("[data-sonner-toast]").allInnerTexts().catch(() => [])).join(" ");
t.ok(/lead/i.test(toastText), "UI: removing the last lead says why", toastText.slice(0, 200));
await qa.shot(page, "QA-S-053-last-lead");
await page.keyboard.press("Escape"); // the refused removal leaves its dialog open

// 5. remove one person
await page.locator(`[data-testid="project-member-${ppl.d.email}"]`).getByRole("button", { name: /Remove/ }).click();
await page.click('[data-testid="project-member-remove-confirm"]'); // BUG-014: removing asks first
await page.waitForTimeout(1500);
m = await qa.must(lead, "GET", `/projects/${project.id}/members`);
t.ok(!role(ppl.d), "UI: D removed alone");

const audit = await qa.must(lead, "GET", `/projects/${project.id}/audit?limit=100`);
const acts = (audit.items ?? audit);
const removed = acts.filter((a) => a.action === "project.member_removed").length;
t.ok(removed >= 3, "each removal audited (project.member_removed ×3)", removed);
const added = acts.filter((a) => a.action === "project.member_added").length;
t.ok(added >= 5, "each addition audited (project.member_added)", added);
const problems = ctx.qa.problems().filter((p) => !/members (?:409|status of 409)|409/.test(p.text));
t.ok(problems.length === 0, "no console errors (beyond the expected 409), failed requests or 5xx", ctx.qa.problems().slice(0, 5));
await browser.close();
await qa.evidence("QA-S-053-members", { bulk, bulkNoRole: { status: bulkNoRole.status, body: bulkNoRole.body }, again: again.body, nonMember: nonMember.body, allLeads: allLeads.body, lastSingle: lastSingle.body, demote: demote.body });
process.exit(t.done() === "pass" ? 0 : 1);
