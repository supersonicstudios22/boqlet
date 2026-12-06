// QA-S-043 · Delete one's own account (review D-48): a member who made a line edit and answered a question; the only
// owner of an org (409 last_owner); a platform admin (409 last_platform_admin only when they are the only one: the
// shared stack has other admins, so that branch is checked to let a non-last admin go and the 409 is recorded blocked).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-043");
const { owner, org: o } = await org.orgOn("qa-org-delme", "team");
const project = await qa.createProject(owner, o.id, "P-delme");
const m = await org.member(owner, o.id, "qa-org-delme-m", "member", [{ projectId: project.id, role: "estimator" }]);
const { model, version } = await org.modelWith(owner, project.id, "S01");
const boq = await qa.createBoq(owner, project.id, "Delete-me BoQ", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
const run = await qa.waitRun(owner, (await qa.must(owner, "POST", `/revisions/${boq.currentRevision.id}/runs`)).run.id, 2_700_000);
// The member answers a question and edits a line.
const qs = await qa.must(m, "GET", `/runs/${run.id}/questions`);
const q = qs[0];
const pick = (x) => { const c = x.answer ?? {}; if (c.kind === "number") return 1; if (c.kind === "choice") return c.options?.[0]?.value; return x.candidates?.[0] ?? "wall"; };
const dec = await qa.call(m, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: q.id, kind: q.kind, answer: pick(q) }] });
t.ok(dec.status < 300, "fixture: the member answers a question", { status: dec.status, code: dec.body?.code });
const line = (await qa.must(m, "GET", `/runs/${run.id}/lines`)).items[0];
const edit = await qa.call(m, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: line.key ?? line.lineKey, quantity: 7.77, reason: "QA edit by the member" }] });
t.ok(edit.status < 300, "fixture: the member edits a line", { status: edit.status, code: edit.body?.code });
// Saving needs a run with the current answers and edits ("Generate again"): run, then save.
await org.runOn(owner, boq.currentRevision.id);
const saved = await qa.call(owner, "POST", `/revisions/${boq.currentRevision.id}/issue`, { label: "A", notModelledConfirmed: true });
t.ok(saved.status === 200, "fixture: the owner saves version A (freezing the edit)", { status: saved.status, code: saved.body?.code });
const frozenBefore = qa.sql(`SELECT strpos(frozen::text, ${qa.quote(m.name)}) > 0 FROM boq_revisions WHERE id = ${qa.quote(boq.currentRevision.id)}`);

// 1. The member deletes their account in the UI.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, m);
const page = await org.open(ctx, "/account");
await page.getByTestId("delete-account-open").click();
await page.getByTestId("delete-account-email").fill("someone@else.test");
t.ok(await page.getByTestId("delete-account-confirm").isDisabled(), "Delete stays disabled until the account's email is typed");
await page.getByTestId("delete-account-email").fill(m.email.toUpperCase());
await qa.shot(page, "QA-S-043-confirm");
await page.getByTestId("delete-account-confirm").click();
await page.waitForURL((u) => !u.pathname.startsWith("/account"), { timeout: 20_000 }).catch(() => {});
await page.waitForTimeout(1500);
t.ok(!page.url().includes("/account"), "the person is signed out and sent away", page.url());
await qa.shot(page, "QA-S-043-after");
const meAfter = await qa.call(m, "GET", "/me");
t.ok(meAfter.status === 401, "their session no longer works", meAfter.status);
const signIn = await fetch(`${qa.API}/auth/sign-in`, { method: "POST", headers: { "Content-Type": "application/json", Origin: qa.APP }, body: JSON.stringify({ email: m.email, password: qa.PASSWORD, deviceLabel: "QA", takeover: true }) });
t.ok(signIn.status === 401 || signIn.status === 400, "their password no longer signs in", signIn.status);
const [name, email] = qa.rows(`SELECT name, email FROM users WHERE id = ${qa.quote(m.id)}`)[0];
t.ok(name === "Deleted user" && !email.includes(m.email.split("@")[0]), "the user row reads Deleted user with a placeholder email", { name, email });
const decisions = await qa.must(owner, "GET", `/projects/${project.id}/decisions`);
const d = decisions.find((x) => x.questionId === q.id);
t.ok(d?.decidedBy?.name === "Deleted user", "the decision shows Deleted user", d?.decidedBy);
const members = await qa.must(owner, "GET", `/orgs/${o.id}/members`);
t.ok(!members.some((x) => x.user.id === m.id), "they are no longer a member");
const audit = await qa.must(owner, "GET", `/orgs/${o.id}/audit?limit=200`);
const byThem = (audit.items ?? []).filter((e) => e.actor?.id === m.id);
t.ok(byThem.length > 0 && byThem.every((e) => e.actor.name === "Deleted user" && !e.actor.email), "the audit names them Deleted user, without the email", byThem.slice(0, 3).map((e) => e.actor));
const frozenAfter = qa.sql(`SELECT strpos(frozen::text, ${qa.quote(m.name)}) > 0 FROM boq_revisions WHERE id = ${qa.quote(boq.currentRevision.id)}`);
t.ok(frozenBefore === "t" ? frozenAfter === "f" : true, "the saved version's frozen copy no longer names them", { frozenBefore, frozenAfter });
const sheet = await org.open(await qa.signedInContext(browser, owner), `/${o.slug}/projects/${project.id}/decisions`);
await sheet.waitForTimeout(2000);
const dText = await sheet.locator("main").innerText();
t.ok(dText.includes("Deleted user") && !dText.includes(m.name), "the Decisions page shows Deleted user", dText.includes(m.name));
await qa.shot(sheet, "QA-S-043-decisions");
const reuse = await qa.call(null, "POST", "/auth/set-password", { token: qa.setupToken(m.email), password: qa.PASSWORD, name: "Reused", acceptTerms: true });
t.ok(reuse.status === 204, "the email address is free for a new account", reuse.status);

// 2. The only owner tries.
const del2 = await qa.call(owner, "DELETE", "/me", { confirmEmail: owner.email });
t.ok(del2.status === 409 && del2.body?.code === "last_owner" && JSON.stringify(del2.body).includes(o.slug), "the only owner gets 409 last_owner naming the org", { status: del2.status, body: del2.body });
const wrong = await qa.call(owner, "DELETE", "/me", { confirmEmail: "wrong@example.test" });
t.ok(wrong.status === 400 && wrong.body?.code === "confirm_email_mismatch", "a wrong confirmation email answers 400", { status: wrong.status, code: wrong.body?.code });
const octx = await qa.signedInContext(browser, owner);
const op = await org.open(octx, "/account");
await op.getByTestId("delete-account-open").click();
await op.getByTestId("delete-account-email").fill(owner.email);
await op.getByTestId("delete-account-confirm").click();
await op.waitForTimeout(1500);
const ownerMsg = (await op.locator("[role=alertdialog], [role=alert]").allInnerTexts()).join(" ");
t.ok(/owner/i.test(ownerMsg), "the dialog says why (only owner)", ownerMsg.replace(/\s+/g, " ").slice(0, 200));
await qa.shot(op, "QA-S-043-last-owner");

// 3. A platform admin: with other admins present the account may go; the only-admin 409 can't be reached here.
const admins = Number(qa.sql("SELECT count(*) FROM users WHERE platform_role = 'admin' AND deleted_at IS NULL"));
const pa = await qa.person("qa-org-delme-padmin");
qa.sql(`UPDATE users SET platform_role = 'admin' WHERE id = ${qa.quote(pa.id)}`);
const del3 = await qa.call(pa, "DELETE", "/me", { confirmEmail: pa.email });
t.ok(del3.status === 204, "a platform admin who is not the last one may delete their account", { status: del3.status, admins });
await qa.evidence("QA-S-043", { adminsOnStack: admins, frozenBefore, frozenAfter });
t.ok(org.problems(ctx).filter((p) => !/401/.test(p)).length === 0, "no console errors (the signed-out 401 aside)", org.problems(ctx));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
