// QA-S-028 · Onboarding: name the org, formats, sample project. QA-S-029 · the invite step follows the plan's seats.
// Fresh accounts with no org, signed in, walk /onboarding in the UI (no qa.finishSetup).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-028-029");
const browser = await chromium.launch();

async function onboard(who, name, { pickFormats = false, beforeEntitlements } = {}) {
  const ctx = await qa.signedInContext(browser, who);
  if (beforeEntitlements) {
    await ctx.route(/\/api\/v1\/orgs\/[^/]+\/entitlements$/, async (route) => { await beforeEntitlements(route.request().url()); await route.continue(); });
  }
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/app`, { waitUntil: "load" });
  await page.waitForURL((u) => !u.pathname.startsWith("/app"), { timeout: 20_000 }).catch(() => {});
  await page.getByTestId("org-name").waitFor({ timeout: 20_000 }).catch(() => {});
  return { ctx, page };
}

// ---------------------------------------------------------------- QA-S-028: Free (the default plan), full form
const a = await qa.person("qa-org-onb", "QA Onboarding Owner");
const { ctx, page } = await onboard(a);
t.ok(page.url().endsWith("/onboarding"), "a person with no org lands on /onboarding", page.url());
const name = `QA Org Čačak – Đurđevdan ${qa.RUN}`;
const expected = `qa-org-cacak-djurdjevdan-${qa.RUN.toLowerCase()}`;
await page.getByTestId("org-name").fill("");
await page.getByTestId("create-org").click();
t.ok(await page.getByText("Enter your organisation's name.").isVisible(), "an empty name is refused under the field");
await page.getByTestId("org-name").fill(name);
const shown = (await page.getByTestId("org-address").innerText()).trim();
t.ok(shown.includes(`localhost:3000/${expected}`), "the web address is derived from the name (č→c, đ→dj, dash collapsed)", shown);
await page.getByTestId("org-slug-change").click();
const slugInput = page.getByTestId("org-slug");
t.ok(await slugInput.isEditable(), "the address is editable after Change");
await slugInput.fill("AB");
t.ok(await page.getByText("Use 3 to 40 lower-case letters, digits and hyphens.").isVisible(), "a two-character address is refused inline");
t.ok(await page.getByTestId("create-org").isDisabled(), "Create is disabled while the address is invalid");
await slugInput.fill(expected);
await page.locator("#org-currency").click();
await page.locator("#org-currency").fill("Serbian dinar");
await page.keyboard.press("Enter");
await page.locator("#org-country").click();
await page.locator("#org-country").fill("Serbia");
await page.keyboard.press("Enter");
await page.locator("#org-units").selectOption("imperial");
await qa.shot(page, "QA-S-028-onboarding-form");
await page.getByTestId("create-org").click();
await page.waitForURL(/\/setup/, { timeout: 30_000 }).catch(() => {});
t.ok(page.url().endsWith(`/${expected}/setup`), "the setup wizard opens before the dashboard (Free: no invite step)", page.url());
await page.waitForTimeout(2000);
await qa.shot(page, "QA-S-028-setup");
const me = await qa.must(a, "GET", "/me");
const created = me.memberships.map((m) => m.org).find((o) => o.slug === expected);
t.ok(created && me.memberships.find((m) => m.org.slug === expected).role === "owner", "the org exists with the chosen address and its creator is owner", me.memberships.map((m) => m.org.slug));
const full = await qa.must(a, "GET", `/orgs/${created.id}`);
t.ok(full.name === name, "the name is stored as typed (Unicode, en dash)", full.name);
t.ok(full.settings?.defaultCurrency === "RSD" && full.settings?.defaultCountry === "RS" && full.settings?.defaultUnitSystem === "imperial",
  "currency, country and unit system are saved", { c: full.settings?.defaultCurrency, k: full.settings?.defaultCountry, u: full.settings?.defaultUnitSystem });
const ent = await qa.must(a, "GET", `/orgs/${created.id}/entitlements`);
t.ok(ent.planId === "free" && ent.limits.seats === 1, "the org starts on the default plan (free, 1 seat)", ent.planId);
const projects = await qa.must(a, "GET", `/orgs/${created.id}/projects`);
const sample = (projects.items ?? projects).find((p) => p.name === "Duplex (sample)");
t.ok(sample, "the sample Duplex project exists at once", (projects.items ?? projects).map((p) => p.name));
let decisions = [];
if (sample) {
  // The sample is parsed and run in the background (the shared queue): wait for its BoQ's run.
  // The BoQ is made once the sample's Duplex is parsed (SampleProjects.provision): wait for it.
  let boq;
  for (const until = Date.now() + 900_000; !boq && Date.now() < until; await qa.sleep(3000)) {
    const boqs = await qa.must(a, "GET", `/projects/${sample.id}/boqs`);
    boq = (boqs.items ?? boqs)[0];
  }
  t.ok(boq, "the sample has a BoQ once its model is parsed", boq?.name);
  const dec = await qa.must(a, "GET", `/projects/${sample.id}/decisions`);
  decisions = dec.items ?? dec;
  const by = [...new Set(decisions.map((d) => d.decidedBy?.name ?? d.decidedBy ?? d.by?.name))];
  t.ok(decisions.length > 0 && by.every((n) => /boqlet sample/i.test(String(n))), "the sample's answers are decided by \"boqlet sample\"", by);
  let run;
  const until = Date.now() + 900_000;
  while (Date.now() < until) {
    const b = await qa.must(a, "GET", `/boqs/${boq.id}`);
    const runId = b.currentRevision?.currentRun?.id;
    if (runId) { run = await qa.waitRun(a, runId); break; }
    await qa.sleep(3000);
  }
  t.ok(run, "the sample's BoQ has a run", run?.status);
  if (run) {
    const qs = await qa.must(a, "GET", `/runs/${run.id}/questions`);
    const items = qs.items ?? qs;
    const open = items.filter((q) => !q.decision && !q.settingsAnswer);
    const party = open.filter((q) => q.kind === "contradiction" && /Party Wall/i.test(JSON.stringify(q.params ?? q.message ?? q)));
    t.ok(party.length >= 1, "the party wall's contradiction is left open", { open: open.length, kinds: [...new Set(open.map((q) => `${q.kind}:${q.code}`))] });
    await qa.evidence("QA-S-028-sample", { run: run.status, open: open.map((q) => ({ id: q.id, kind: q.kind, code: q.code, message: q.message })).slice(0, 10) });
    // G-010: no raw question id in the open question's wording on the BoQ's Questions tab.
    const qpage = await ctx.newPage();
    await qpage.goto(`${qa.APP}/${expected}/projects/${sample.id}/boqs/${boq.id}?tab=questions`, { waitUntil: "load" });
    const text = await qpage.locator("main").innerText();
    t.ok(!open.some((q) => q.id && text.includes(q.id)), "no raw question id on the Questions tab (G-010)");
    await qa.shot(qpage, "QA-S-028-sample-questions");
  }
}
const dup = await qa.call(a, "POST", "/orgs", { name: "Another", slug: expected });
t.ok(dup.status === 409 && dup.body?.code === "slug_taken", "a second org with the same address answers 409 slug_taken", { status: dup.status, code: dup.body?.code });
const dupOther = await qa.call((await qa.person("qa-org-onb2")), "POST", "/orgs", { name: "Another", slug: expected });
t.ok(dupOther.status === 409 && dupOther.body?.code === "slug_taken", "another person's org with the same address answers 409 slug_taken", { status: dupOther.status, code: dupOther.body?.code });
t.ok(org.problems(ctx).length === 0, "no console errors or failed requests (028)", org.problems(ctx));
await ctx.close();

// ---------------------------------------------------------------- QA-S-029: invite step and seats
// A Free org: covered above (no invite step). Now the admin moves the new org to Team before the app reads its
// entitlements (the request waits in the browser until the plan change is done), as "after the admin moves the org".
async function onboardOnTeam(prefix, invite) {
  const who = await qa.person(prefix);
  const { ctx: c, page: p } = await onboard(who, null, {
    beforeEntitlements: async (url) => { await qa.setPlan(url.split("/orgs/")[1].split("/")[0], "team"); },
  });
  const slug = `qa-org-inv-${qa.RUN.toLowerCase()}-${prefix.slice(-1)}`;
  await p.getByTestId("org-name").fill(`QA invite step ${prefix}`);
  await p.getByTestId("org-slug-change").click();
  await p.getByTestId("org-slug").fill(slug);
  await p.getByTestId("create-org").click();
  const step = p.getByTestId("invite-step");
  const shownStep = await step.waitFor({ timeout: 20_000 }).then(() => true, () => false);
  return { who, c, p, slug, shownStep };
}
const b = await onboardOnTeam("qa-org-inv1");
t.ok(b.shownStep, "with seats the invite step shows");
const colleague = qa.email("qa-org-colleague");
if (b.shownStep) {
  await qa.shot(b.p, "QA-S-029-invite-step");
  await b.p.getByTestId("invite-step-email-0").fill(colleague);
  await b.p.getByTestId("invite-step-send").click();
  await b.p.getByText(colleague).first().waitFor({ timeout: 10_000 }).catch(() => {});
  await b.p.waitForURL(/\/setup/, { timeout: 20_000 }).catch(() => {});
  t.ok(b.p.url().endsWith(`/${b.slug}/setup`), "after sending, the setup wizard opens", b.p.url());
  const mail = await qa.waitMail(colleague, /invit/i, 60_000).catch(() => null);
  t.ok(mail, "the colleague gets the invitation email", mail?.subject);
  t.ok(org.problems(b.c).length === 0, "no console errors (029 send)", org.problems(b.c));
}
const c3 = await onboardOnTeam("qa-org-inv2");
if (c3.shownStep) {
  await c3.p.getByTestId("invite-step-skip").click();
  await c3.p.waitForURL(/\/setup/, { timeout: 20_000 }).catch(() => {});
  t.ok(c3.p.url().endsWith(`/${c3.slug}/setup`), "Skip goes to the setup wizard", c3.p.url());
  const orgId = (await qa.must(c3.who, "GET", "/me")).memberships.find((m) => m.org.slug === c3.slug)?.org.id;
  const inv = orgId ? await qa.must(c3.who, "GET", `/orgs/${orgId}/invitations`) : null;
  t.ok(inv && (inv.items ?? inv).length === 0, "skipping sends no invitation", inv);
} else t.ok(false, "with seats the invite step shows (skip run)");
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
