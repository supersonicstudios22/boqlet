// QA-S-032 · Revoke, resend, expire and duplicate invitations; at most 20 invitation mails per org per hour.
// Also: the seat quota on Settings › Members after a withdrawal (a full plan).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-032");
const browser = await chromium.launch();
const { owner, org: o } = await org.orgOn("qa-org-inv", "team");
const admin = await org.member(owner, o.id, "qa-org-inv-admin", "admin");
const [a1, a2, a3] = ["qa-org-rv", "qa-org-rs", "qa-org-ex"].map((p) => qa.email(p));
const i1 = await qa.must(admin, "POST", `/orgs/${o.id}/invitations`, { email: a1, role: "member" });
const i2 = await qa.must(admin, "POST", `/orgs/${o.id}/invitations`, { email: a2, role: "member" });
const i3 = await qa.must(admin, "POST", `/orgs/${o.id}/invitations`, { email: a3, role: "member" });
const token = (m) => qa.linkIn(m).split("/invite/")[1];
const t1 = token(await qa.waitMail(a1, /invit/i));
const t2 = token(await qa.waitMail(a2, /invit/i));
const t3 = token(await qa.waitMail(a3, /invit/i));

// 1. Revoke (UI, as the admin), then open its link.
const ctx = await qa.signedInContext(browser, admin);
const page = await org.open(ctx, `/${o.slug}/settings/members`);
await page.getByTestId(`invitation-${a1}`).getByRole("button", { name: "Withdraw" }).click();
await page.getByTestId(`invitation-${a1}`).waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
t.ok(await page.getByTestId(`invitation-${a1}`).count() === 0, "a withdrawn invitation leaves the list");
const p1 = await qa.call(null, "GET", `/invitations/${t1}`);
t.ok(p1.status === 404 || p1.body?.status === "revoked", "its link previews as withdrawn (or not found)", { status: p1.status, s: p1.body?.status });
const anonCtx = await qa.signedInContext(browser, null);
const ap = await anonCtx.newPage();
await ap.goto(`${qa.APP}/invite/${t1}`, { waitUntil: "load" });
await ap.waitForTimeout(2000);
const revokedText = await ap.getByTestId("invitation").innerText();
t.ok(/withdrawn|doesn't exist/i.test(revokedText) && await ap.getByTestId("join-form").count() === 0, "the invite page says it was withdrawn and offers no join form", revokedText.replace(/\s+/g, " ").slice(0, 160));
await qa.shot(ap, "QA-S-032-revoked-link");
const someone = await qa.person("qa-org-rv-acc");
qa.sql(`UPDATE users SET email = ${qa.quote(a1)} WHERE id = ${qa.quote(someone.id)}`); // the invited address, signed in
const acc1 = await qa.call(someone, "POST", `/invitations/${t1}/accept`);
t.ok(acc1.status === 404 || acc1.status === 409, "accepting a withdrawn invitation is refused", { status: acc1.status, code: acc1.body?.code });
t.ok(!(await qa.must(someone, "GET", "/me")).memberships.some((m) => m.org.id === o.id), "nobody joined through it");
t.ok(org.auditActions(o.id).includes("member.invitation_revoked"), "the withdrawal is audited");

// 2. Resend (UI): a new mail; the old link stops working, the new one works.
await page.getByTestId(`invitation-${a2}`).getByRole("button", { name: "Resend" }).click();
await page.getByText("Invitation sent again").waitFor({ timeout: 10_000 }).catch(() => {});
let mails2 = [];
for (let i = 0; i < 60 && mails2.length < 2; i++) { mails2 = (await qa.mailsTo(a2)).filter((m) => /invit/i.test(m.subject)); await qa.sleep(1000); }
t.ok(mails2.length === 2, "resend delivers a second mail", mails2.length);
const t2b = token(mails2[0]);
t.ok(t2b && t2b !== t2, "the new mail carries a new link");
const old2 = await qa.call(null, "GET", `/invitations/${t2}`);
const new2 = await qa.call(null, "GET", `/invitations/${t2b}`);
t.ok(old2.status === 404 && new2.status === 200 && new2.body.status === "pending", "the old link is refused, the new one previews pending", { old: old2.status, new: new2.status });
t.ok(org.auditActions(o.id).includes("member.invitation_resent"), "the resend is audited");

// 3. Expire: back-date expires_at; list and link.
qa.sql(`UPDATE org_invitations SET expires_at = now() - interval '1 minute' WHERE id = ${qa.quote(i3.id)}`);
const list = await qa.must(admin, "GET", `/orgs/${o.id}/invitations`);
t.ok(list.find((i) => i.id === i3.id)?.status === "expired", "the back-dated invitation lists as expired", list.find((i) => i.id === i3.id)?.status);
const p3 = await qa.call(null, "GET", `/invitations/${t3}`);
t.ok(p3.status === 404 || p3.body?.status === "expired", "its link previews as expired", { status: p3.status, s: p3.body?.status });
const someone3 = await qa.person("qa-org-ex-acc");
qa.sql(`UPDATE users SET email = ${qa.quote(a3)} WHERE id = ${qa.quote(someone3.id)}`);
const acc3 = await qa.call(someone3, "POST", `/invitations/${t3}/accept`);
t.ok(acc3.status === 409 || acc3.status === 404 || acc3.status === 410, "accepting an expired invitation is refused", { status: acc3.status, code: acc3.body?.code });
await page.reload({ waitUntil: "load" });
await page.getByTestId(`invitation-${a3}`).waitFor({ timeout: 10_000 });
const r3 = await page.getByTestId(`invitation-${a3}`).innerText();
t.ok(/Expired/.test(r3) && !/Resend/.test(r3) && /Withdraw/.test(r3), "the members page shows it Expired with Withdraw", r3.replace(/\s+/g, " "));
await qa.shot(page, "QA-S-032-expired");
const resend3 = await qa.call(admin, "POST", `/orgs/${o.id}/invitations/${i3.id}/resend`);
t.ok(resend3.status === 200, "an expired invitation can be sent again (API allows pending and expired)", { status: resend3.status, code: resend3.body?.code });
const after3 = (await qa.must(admin, "GET", `/orgs/${o.id}/invitations`)).find((i) => i.id === i3.id);
t.ok(after3?.status === "pending" && new Date(after3.expiresAt) > new Date(), "resending renews it to pending with a new expiry", after3);

// 4. A duplicate of a pending invitation; an address that is a member.
const dup = await qa.call(admin, "POST", `/orgs/${o.id}/invitations`, { email: a2.toUpperCase(), role: "member" });
t.ok(dup.status === 409 && dup.body?.code === "already_invited", "inviting a pending address again (other case) answers 409 already_invited", { status: dup.status, code: dup.body?.code });
const mem = await qa.call(admin, "POST", `/orgs/${o.id}/invitations`, { email: owner.email, role: "member" });
t.ok(mem.status === 409 && mem.body?.code === "already_member", "inviting a member answers 409 already_member", { status: mem.status, code: mem.body?.code });
const bad = await qa.call(admin, "POST", `/orgs/${o.id}/invitations`, { email: "not-an-address", role: "member" });
t.ok(bad.status === 400, "an invalid address answers 400", { status: bad.status, code: bad.body?.code });
const ownerInv = await qa.call(admin, "POST", `/orgs/${o.id}/invitations`, { email: qa.email("qa-org-own"), role: "owner" });
t.ok(ownerInv.status === 403 || ownerInv.status === 400, "an admin may not invite an owner", { status: ownerInv.status, code: ownerInv.body?.code });
const plain = await org.member(owner, o.id, "qa-org-inv-m", "member");
const byMember = await qa.call(plain, "POST", `/orgs/${o.id}/invitations`, { email: qa.email("qa-org-bym"), role: "member" });
t.ok(byMember.status === 403, "a member may not invite", byMember.status);

// 5. The 21st invitation mail in an hour, on a fresh org (the allowance also counts refused attempts that passed the
// role check, Invitations.throttle, so the org above has used part of it).
const thr = await org.orgOn("qa-org-thr", "team");
await qa.setOverrides(thr.org.id, { seats: 50 });
let ok = 0, refused;
for (let i = 0; i < 21; i++) {
  const r = await qa.call(thr.owner, "POST", `/orgs/${thr.org.id}/invitations`, { email: qa.email(`qa-org-bulk${i}`), role: "member" });
  if (r.status === 201) ok++;
  else { refused = { at: i + 1, status: r.status, code: r.body?.code, retryAfter: r.headers.get("retry-after") }; break; }
}
t.ok(ok === 20 && refused?.at === 21 && refused.status === 429, "20 invitations in an hour are sent, the 21st answers 429", { ok, refused });
const firstThr = (await qa.must(thr.owner, "GET", `/orgs/${thr.org.id}/invitations`))[0];
const resendThr = await qa.call(thr.owner, "POST", `/orgs/${thr.org.id}/invitations/${firstThr.id}/resend`);
t.ok(resendThr.status === 429, "a resend counts against the same allowance", resendThr.status);
await qa.evidence("QA-S-032-throttle", { ok, refused, resend: resendThr.status });

// Double submit: two invitations to one address at the same moment make one invitation.
const twin = qa.email("qa-org-twin");
const [d1, d2] = await Promise.all([1, 2].map(() => qa.call(owner, "POST", `/orgs/${o.id}/invitations`, { email: twin, role: "member" })));
const twins = (await qa.must(owner, "GET", `/orgs/${o.id}/invitations`)).filter((i) => i.email === twin);
t.ok(twins.length === 1 && [d1.status, d2.status].sort().join() === "201,409", "a double submit makes one invitation (201 + 409)", { statuses: [d1.status, d2.status], rows: twins.length });
await qa.must(owner, "DELETE", `/orgs/${o.id}/invitations/${twins[0].id}`);

// 6. The seat quota after a withdrawal on a full plan (owner, admin, member and one pending member invitation = 4).
await qa.setOverrides(o.id, { seats: 4 });
const ctx2 = await qa.signedInContext(browser, owner);
const own = await org.open(ctx2, `/${o.slug}/settings/members`);
// Withdraw every pending member invitation but one so the plan reads full, then reload.
const pendAll = (await qa.must(owner, "GET", `/orgs/${o.id}/invitations`)).filter((i) => i.status === "pending");
const last = pendAll.find((i) => i.role === "member");
for (const p of pendAll.filter((i) => i.id !== last.id)) await qa.must(owner, "DELETE", `/orgs/${o.id}/invitations/${p.id}`);
await own.reload({ waitUntil: "load" });
await own.getByTestId("invite-quota").waitFor();
const full = await own.getByTestId("invite-quota").getAttribute("data-full");
t.ok(full === "true", "with 4 of 4 seats the quota reads full", await own.getByTestId("invite-quota").innerText());
await own.getByTestId(`invitation-${last.email}`).getByRole("button", { name: "Withdraw" }).click();
await own.getByTestId(`invitation-${last.email}`).waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
await own.waitForTimeout(1500);
const fullAfter = await own.getByTestId("invite-quota").getAttribute("data-full");
const submitDisabled = await own.getByTestId("invite-submit").isDisabled();
t.ok(fullAfter === "false" && !submitDisabled, "after withdrawing, the quota frees a seat and Invite is enabled without a reload",
  { quota: await own.getByTestId("invite-quota").innerText(), submitDisabled });
await qa.shot(own, "QA-S-032-quota-after-withdraw");
t.ok(org.problems(ctx).length === 0 && org.problems(ctx2).length === 0, "no console errors on settings › members", [...org.problems(ctx), ...org.problems(ctx2)]);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
