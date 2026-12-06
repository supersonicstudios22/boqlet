// QA-S-041 · Delete an org (BR-52): the owner types its name; status deleting with deleting_at; members lose access;
// the owner's /app no longer lists it. The purge itself (Maintenance.purgeOrganisation, after BOQLET_ORG_PURGE_HOURS)
// is checked by QA-S-217 on the same code path; here the database state is recorded.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-041");
const { owner, org: o } = await org.orgOn("qa-org-del", "team");
const admin = await org.member(owner, o.id, "qa-org-del-admin", "admin");
const member = await org.member(owner, o.id, "qa-org-del-member", "member");
const project = await qa.createProject(owner, o.id, "P-del");
// The owner also belongs to a second org, so /app has somewhere to go.
const other = await qa.createOrg(owner, `QA del other ${qa.RUN}`, "qa-org-del-o");
await qa.finishSetup(owner, other.id);

const byAdmin = await qa.call(admin, "DELETE", `/orgs/${o.id}`, { confirmName: o.name });
t.ok(byAdmin.status === 403, "an admin may not delete the org (O03)", byAdmin.status);
const wrong = await qa.call(owner, "DELETE", `/orgs/${o.id}`, { confirmName: o.name.toUpperCase() });
t.ok(wrong.status === 400 && wrong.body?.code === "confirm_mismatch", "a wrong name answers 400 confirm_mismatch", { status: wrong.status, code: wrong.body?.code });

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await org.open(ctx, `/${o.slug}/settings/general`);
await page.getByRole("button", { name: /Delete organisation/ }).click();
const dialog = page.getByRole("alertdialog");
await dialog.waitFor();
const confirm = dialog.getByRole("button", { name: "Delete", exact: true });
await dialog.getByLabel("Organisation name").fill(o.name.slice(0, -1));
t.ok(await confirm.isDisabled(), "Delete stays disabled until the name is typed exactly");
await dialog.getByLabel("Organisation name").fill(o.name);
await qa.shot(page, "QA-S-041-confirm");
await confirm.click();
await page.waitForURL((u) => !u.pathname.startsWith(`/${o.slug}`), { timeout: 20_000 }).catch(() => {});
await page.waitForTimeout(1500);
t.ok(!new URL(page.url()).pathname.startsWith(`/${o.slug}`), "the owner leaves the deleted org", page.url());
await qa.shot(page, "QA-S-041-after");
const [status, deletingAt] = qa.rows(`SELECT status, deleting_at FROM orgs WHERE id = ${qa.quote(o.id)}`)[0];
t.ok(status === "deleting" && deletingAt, "orgs.status = 'deleting' with deleting_at", { status, deletingAt });
t.ok(org.auditActions(o.id).includes("org.deleted") || org.auditActions(o.id).some((a) => a.startsWith("org.delet")), "the delete is audited", org.auditActions(o.id).slice(0, 3));
const me = await qa.must(owner, "GET", "/me");
t.ok(!me.memberships.some((m) => m.org.id === o.id), "the owner's memberships no longer list it", me.memberships.map((m) => m.org.slug));
const apiMember = await qa.call(member, "GET", `/orgs/${o.id}`);
t.ok(apiMember.status === 404, "the member's API calls answer 404", apiMember.status);
const apiProject = await qa.call(member, "GET", `/projects/${project.id}`);
t.ok(apiProject.status === 404, "its project answers 404", apiProject.status);
const mctx = await qa.signedInContext(browser, member);
const mp = await mctx.newPage();
await mp.goto(`${qa.APP}/${o.slug}`, { waitUntil: "load" });
await mp.waitForTimeout(2500);
const mText = await mp.locator("body").innerText();
t.ok(/not found|doesn't exist|no access|can't find|isn't/i.test(mText) || !new URL(mp.url()).pathname.startsWith(`/${o.slug}`), "the member opening the org sees not-found (or is sent away)", { url: mp.url(), text: mText.replace(/\s+/g, " ").slice(0, 160) });
await qa.shot(mp, "QA-S-041-member");
const mails = (await qa.mailsTo(member.email)).filter((m) => /delet/i.test(m.subject + m.body));
t.ok(mails.length >= 1, "members are told (the page says so)", mails.map((m) => m.subject));
const again = await qa.call(owner, "DELETE", `/orgs/${o.id}`, { confirmName: o.name });
t.ok(again.status === 404, "deleting it again answers 404", again.status);
const slugReuse = await qa.call(owner, "POST", "/orgs", { name: "Reuse", slug: o.slug });
t.ok(slugReuse.status === 409, "its web address stays taken while it is deleting", slugReuse.status);
const db = { status, deletingAt, purgeAfterHours: 24, retentionTick: "hourly (BOQLET_RETENTION_POLL_MS 3,600,000)" };
await qa.evidence("QA-S-041-db", db);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
