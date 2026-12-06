// QA-S-033 · Change roles, make an owner, keep the last owner (O08, O27; review D-14 ownedOrgsPerUser).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-033");
const { owner, org: o } = await org.orgOn("qa-org-roles", "team");
const admin = await org.member(owner, o.id, "qa-org-roles-admin", "admin");
const member = await org.member(owner, o.id, "qa-org-roles-member", "member");
const since = qa.sql("SELECT now()");
const role = async (who) => (await qa.must(owner, "GET", `/orgs/${o.id}/members`)).find((m) => m.user.id === who.id)?.role;

// UI as the admin: no role control on the owner's row or their own; the choices leave owner out.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, admin);
const page = await org.open(ctx, `/${o.slug}/settings/members`);
await page.getByTestId(`member-${member.email}`).waitFor();
t.ok(await page.getByTestId(`member-${owner.email}`).locator("select").count() === 0, "the admin sees no role control on the owner's row");
t.ok(await page.getByTestId(`member-${admin.email}`).locator("select").count() === 0, "nor on their own row");
const options = await page.getByTestId(`member-${member.email}`).locator("select option").evaluateAll((os) => os.map((x) => x.value));
t.ok(!options.includes("owner") && options.includes("library_editor"), "the admin's choices exclude owner", options);
// 1. Admin makes the member a library editor (UI).
await page.getByTestId(`member-${member.email}`).locator("select").selectOption("library_editor");
await page.waitForTimeout(1500);
t.ok((await role(member)) === "library_editor", "1. the admin makes the member a library editor");
const ev = qa.rows(`SELECT action, data FROM audit_events WHERE org_id = ${qa.quote(o.id)} AND action = 'member.role_changed' AND created_at >= ${qa.quote(since)}`);
t.ok(ev.length === 1 && ev[0][1].includes('"from": "member"') && ev[0][1].includes('"to": "library_editor"'), "audited member.role_changed with from and to", ev);
await qa.shot(page, "QA-S-033-admin-members");
t.ok(org.problems(ctx).length === 0, "no console errors", org.problems(ctx));
await browser.close();

// 2. Admin tries to make the member owner; and to demote or remove the owner.
const r2 = await qa.call(admin, "PATCH", `/orgs/${o.id}/members/${member.id}`, { role: "owner" });
t.ok(r2.status === 403, "2. an admin may not make an owner (403)", { status: r2.status, code: r2.body?.code });
const r2b = await qa.call(admin, "PATCH", `/orgs/${o.id}/members/${owner.id}`, { role: "member" });
t.ok(r2b.status === 403, "an admin may not demote an owner (403)", { status: r2b.status, code: r2b.body?.code });
const r2c = await qa.call(admin, "DELETE", `/orgs/${o.id}/members/${owner.id}`);
t.ok(r2c.status === 403, "an admin may not remove an owner (403)", { status: r2c.status, code: r2c.body?.code });
const r2d = await qa.call(member, "PATCH", `/orgs/${o.id}/members/${admin.id}`, { role: "member" });
t.ok(r2d.status === 403, "a library editor may not change roles (403)", { status: r2d.status, code: r2d.body?.code });
const r2e = await qa.call(owner, "PATCH", `/orgs/${o.id}/members/${member.id}`, { role: "viewer" });
t.ok(r2e.status === 400, "an unknown org role answers 400", { status: r2e.status, code: r2e.body?.code });

// 3. Owner makes the admin owner.
const r3 = await qa.call(owner, "PATCH", `/orgs/${o.id}/members/${admin.id}`, { role: "owner" });
t.ok(r3.status === 200 && r3.body?.role === "owner", "3. the owner makes the admin owner", { status: r3.status, code: r3.body?.code });

// 4. Own role, demote the first owner, the last owner.
const r4a = await qa.call(owner, "PATCH", `/orgs/${o.id}/members/${owner.id}`, { role: "admin" });
t.ok(r4a.status === 409 && r4a.body?.code === "own_role", "4a. changing one's own role answers 409 own_role", { status: r4a.status, code: r4a.body?.code });
const r4b = await qa.call(admin, "PATCH", `/orgs/${o.id}/members/${owner.id}`, { role: "admin" });
t.ok(r4b.status === 200, "4b. the second owner demotes the first", { status: r4b.status, code: r4b.body?.code });
const r4c = await qa.call(admin, "PATCH", `/orgs/${o.id}/members/${admin.id}`, { role: "admin" });
t.ok(r4c.status === 409 && r4c.body?.code === "own_role", "4c. the last owner can't demote themself (own_role)", { status: r4c.status, code: r4c.body?.code });
const r4d = await qa.call(admin, "DELETE", `/orgs/${o.id}/members/${admin.id}`);
t.ok(r4d.status === 409 && r4d.body?.code === "last_owner", "4d. the last owner can't leave (409 last_owner)", { status: r4d.status, code: r4d.body?.code });
const owners = (await qa.must(admin, "GET", `/orgs/${o.id}/members`)).filter((m) => m.role === "owner");
t.ok(owners.length === 1 && owners[0].user.id === admin.id, "exactly one owner remains");
// The former owner (now admin) may not demote or remove the remaining owner.
const r4e = await qa.call(owner, "DELETE", `/orgs/${o.id}/members/${admin.id}`);
t.ok(r4e.status === 403, "the demoted first owner (admin) may not remove the owner", r4e.status);

// ownedOrgsPerUser (review D-14): on Free (1 owned org), someone who owns a Free org can't be made owner of another.
const { owner: fOwner, org: f } = await org.orgOn("qa-org-roles-free", "free");
await qa.setOverrides(f.id, { seats: 3 });
const other = await qa.person("qa-org-roles-other");
await qa.createOrg(other, "QA roles other free", "qa-org-roles-of");
await org.join(fOwner, f.id, other, "member");
const r5 = await qa.call(fOwner, "PATCH", `/orgs/${f.id}/members/${other.id}`, { role: "owner" });
t.ok(r5.status === 402 && r5.body?.code === "limit_reached", "making an owner who already owns a Free org answers 402 limit_reached (ownedOrgsPerUser)", { status: r5.status, code: r5.body?.code, key: r5.body?.details?.key ?? r5.body?.key });
await qa.evidence("QA-S-033-owned-orgs", r5.body);
process.exit(t.done() === "pass" ? 0 : 1);
