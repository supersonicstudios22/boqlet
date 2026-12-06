// QA-S-034 · Teams: create, edit, delete; staffing a project with a team (review D-31, E-38, D177).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-034");
const { owner, org: o } = await org.orgOn("qa-org-teams", "team");
const admin = await org.member(owner, o.id, "qa-org-teams-admin", "admin");
const m1 = await org.member(owner, o.id, "qa-org-teams-m1", "member");
const m2 = await org.member(owner, o.id, "qa-org-teams-m2", "member");
const m3 = await org.member(owner, o.id, "qa-org-teams-m3", "member");
const outsider = await qa.person("qa-org-teams-out");
const project = await qa.createProject(owner, o.id, "P-teams");
// m2 is already on the project as viewer (keeps it when the team is added).
await qa.must(owner, "POST", `/projects/${project.id}/members`, { userId: m2.id, role: "viewer" });
const since = qa.sql("SELECT now()");

// 1. Create "Struktura" in the UI as the admin (default role estimator, m1 and m2).
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, admin);
const page = await org.open(ctx, `/${o.slug}/settings/members`);
await page.getByTestId("new-team").click();
await page.getByTestId("team-name").fill("Struktura");
await page.getByTestId("team-role").selectOption("estimator");
await page.getByTestId(`team-member-${m1.email}`).check();
await page.getByTestId(`team-member-${m2.email}`).check();
await page.getByTestId("team-save").click();
await page.getByTestId("team-Struktura").waitFor({ timeout: 10_000 }).catch(() => {});
t.ok(await page.getByTestId("team-Struktura").count() === 1, "1. the admin creates the team in Settings › Members");
await qa.shot(page, "QA-S-034-team-created");
const teams = await qa.must(admin, "GET", `/orgs/${o.id}/teams`);
const team = teams.find((x) => x.name === "Struktura");
t.ok(team?.defaultRole === "estimator" && team.members.length === 2, "stored with default role estimator and two members", team && { role: team.defaultRole, n: team.members.length });

// 2. Same name; a non-member id; member may not create; member sees teams.
const dupName = await qa.call(admin, "POST", `/orgs/${o.id}/teams`, { name: "Struktura", defaultRole: "viewer" });
t.ok(dupName.status === 409 && dupName.body?.code === "team_name_taken", "2a. a second team with the same name answers 409 team_name_taken", { status: dupName.status, code: dupName.body?.code });
const dupCase = await qa.call(admin, "POST", `/orgs/${o.id}/teams`, { name: "STRUKTURA ", defaultRole: "viewer" });
t.ok(dupCase.status === 409 || dupCase.status === 201, "a name differing in case/trailing space", { status: dupCase.status, code: dupCase.body?.code });
const notMember = await qa.call(admin, "POST", `/orgs/${o.id}/teams`, { name: "Outsiders", defaultRole: "viewer", memberIds: [outsider.id, m3.id] });
t.ok(notMember.status === 400 && notMember.body?.code === "not_org_member" && JSON.stringify(notMember.body).includes(outsider.id) && !JSON.stringify(notMember.body).includes(m3.id),
  "2b. a non-member id answers 400 not_org_member naming only that id", { status: notMember.status, body: notMember.body });
const byMember = await qa.call(m1, "POST", `/orgs/${o.id}/teams`, { name: "Mine", defaultRole: "viewer" });
t.ok(byMember.status === 403, "a member may not create a team (O06)", byMember.status);
const seen = await qa.call(m1, "GET", `/orgs/${o.id}/teams`);
t.ok(seen.status === 200 && seen.body.some((x) => x.name === "Struktura"), "a member sees the teams (O07)", seen.status);
const empty = await qa.call(admin, "POST", `/orgs/${o.id}/teams`, { name: "", defaultRole: "viewer" });
t.ok(empty.status === 400, "an empty team name answers 400", empty.status);

// 3. In the project's settings add the team (UI as owner, the project's lead).
const octx = await qa.signedInContext(browser, owner);
const ps = await org.open(octx, `/${o.slug}/projects/${project.id}/settings`);
await ps.getByTestId("project-add-team").selectOption(team.id);
await ps.getByTestId("project-add-team-submit").click();
await ps.waitForTimeout(2000);
await qa.shot(ps, "QA-S-034-team-added");
let members = await qa.must(owner, "GET", `/projects/${project.id}/members`);
const roleOf = (who) => members.find((m) => m.user.id === who.id);
t.ok(roleOf(m1)?.role === "estimator" && roleOf(m1)?.viaTeam?.name === "Struktura", "3a. the team's people join with its default role, marked via the team", roleOf(m1) && { role: roleOf(m1).role, via: roleOf(m1).viaTeam });
t.ok(roleOf(m2)?.role === "viewer", "3b. someone already on the project keeps their role", roleOf(m2)?.role);
const text = await ps.locator("main").innerText();
t.ok(text.includes("Struktura"), "the project's member list names the team they came with");
// A person already on the project via the team, added again one by one.
const again = await qa.call(owner, "POST", `/projects/${project.id}/members/bulk`, { userIds: [m1.id], role: "viewer" });
t.ok(again.status === 200, "adding someone already there again is accepted", again.status);
members = await qa.must(owner, "GET", `/projects/${project.id}/members`);
t.ok(roleOf(m1)?.role === "estimator", "and they keep their role", roleOf(m1)?.role);
// A member who isn't the project's lead can't staff it.
const noLead = await qa.call(m3, "POST", `/projects/${project.id}/members/bulk`, { teamIds: [team.id] });
t.ok(noLead.status === 403 || noLead.status === 404, "a member without a role on the project can't add a team", noLead.status);

// 4. Rename and replace members: the project's members don't change (D177).
const upd = await qa.call(admin, "PATCH", `/teams/${team.id}`, { name: "Struktura i statika", memberIds: [m3.id] });
t.ok(upd.status === 200 && upd.body.name === "Struktura i statika" && upd.body.members.length === 1, "4. rename and replace members", upd.status);
const before = JSON.stringify(members.map((m) => [m.user.id, m.role]).sort());
members = await qa.must(owner, "GET", `/projects/${project.id}/members`);
t.ok(JSON.stringify(members.map((m) => [m.user.id, m.role]).sort()) === before, "the project's members are unchanged by the team's edit");
t.ok(!roleOf(m3), "the team's new member is not added to the project");
const dupRename = await qa.call(admin, "POST", `/orgs/${o.id}/teams`, { name: "Second", defaultRole: "viewer" });
const renameClash = await qa.call(admin, "PATCH", `/teams/${dupRename.body.id}`, { name: "Struktura i statika" });
t.ok(renameClash.status === 409 && renameClash.body?.code === "team_name_taken", "renaming onto another team's name answers 409", { status: renameClash.status, code: renameClash.body?.code });

// 5. Delete the team: the people stay on the project.
const del = await qa.call(admin, "DELETE", `/teams/${team.id}`);
t.ok(del.status === 204, "5. the admin deletes the team", del.status);
members = await qa.must(owner, "GET", `/projects/${project.id}/members`);
t.ok(roleOf(m1)?.role === "estimator", "its people stay on the project", roleOf(m1)?.role);
t.ok(roleOf(m1)?.viaTeam?.name && roleOf(m1)?.viaTeam?.id == null, "viaTeam keeps the name with a null id after the delete", roleOf(m1)?.viaTeam);
const actions = org.auditActions(o.id, since);
t.ok(["team.created", "team.updated", "team.deleted"].every((a) => actions.includes(a)), "each step audited team.*", [...new Set(actions)]);
t.ok(org.problems(ctx).length === 0 && org.problems(octx).length === 0, "no console errors", [...org.problems(ctx), ...org.problems(octx)]);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
