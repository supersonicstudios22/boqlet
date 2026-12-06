// QA-S-168: the console's overview (tiles, revenue, plan requests), pilot measures and the funnel: counts and
// durations only, never project content (BR-57); revenue = the priced orgs' configured prices (D-21); funnel in
// minutes (D-23). Own platform admin; orgs qa-adm-1 (with a run) and qa-adm-2 (a model); one open plan request.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { admOrg, auditSince, contentNeedles, dropAdmin, leaks, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-168");
const since = new Date(Date.now() - 2000).toISOString();
const admin = await ownAdmin("168");
try {
  const o1 = await admOrg("1", { withRun: true });
  const o2 = await admOrg("2");
  const needles = contentNeedles(o1);
  // one open plan request (the stub provider records it, D-19)
  const req = await qa.call(o1.owner, "POST", `/orgs/${o1.org.id}/billing/checkout`, { planId: "professional", returnUrl: `${qa.APP}/${o1.org.slug}/settings/billing`, message: "QA ADM 168 asks for Professional" });
  t.ok(req.status === 200 && req.body?.outcome === "requested", "the owner's plan choice is recorded as a request", `${req.status} ${req.body?.outcome}`);

  // ---- API
  const ov = await qa.call(admin, "GET", "/admin/overview");
  t.ok(ov.status === 200, "adminOverview 200", ov.status);
  const days = (new Date(ov.body?.period?.to) - new Date(ov.body?.period?.from)) / 86_400_000;
  t.ok(days >= 29 && days <= 31, "the default period is the last 30 days", ov.body?.period);
  const want = ["signUps", "newOrgs", "activeOrgs", "pricedOrgs", "trialOrgs", "manualOrgs", "revenue", "seatsUsed", "seatsAvailable", "activeProjects", "modelsParsed", "runs", "processingMinutes", "exports", "savedVersions", "confirmedBoqs", "shareLinkViews"];
  const missing = want.filter((k) => !(k in (ov.body?.tiles ?? {})));
  t.ok(missing.length === 0, "every tile of the schema is there", missing);
  t.ok(Object.values(ov.body?.tiles ?? {}).every((v) => v === null || typeof v.value === "number" || v.value === null), "tiles hold numbers only");
  t.ok(ov.body?.currency === qa.sql("SELECT currency FROM platform_settings"), "the revenue unit is the platform currency", ov.body?.currency);
  // Revenue as D-21: active (not trialing) subscriptions on a plan version priced above 0, per month (year / 12).
  const expected = Number(qa.sql(`SELECT coalesce(sum(CASE WHEN coalesce(v.price_period, p.price_period) = 'year' THEN coalesce(v.price_amount, p.price_amount) / 12 ELSE coalesce(v.price_amount, p.price_amount) END), 0)
     FROM subscriptions s JOIN orgs o ON o.id = s.org_id JOIN plans p ON p.id = s.plan_id
     LEFT JOIN plan_versions v ON v.plan_id = s.plan_id AND v.version = s.plan_version
     WHERE s.status = 'active' AND o.deleting_at IS NULL AND coalesce(v.price_amount, p.price_amount) > 0`));
  const revenue = ov.body?.tiles?.revenue?.value;
  t.ok(Math.abs((revenue ?? 0) - expected) < 0.01, "revenue = the priced orgs' plan prices per month (D-21)", { revenue, expected });
  const priced = Number(qa.sql(`SELECT count(*) FROM subscriptions s JOIN orgs o ON o.id = s.org_id JOIN plans p ON p.id = s.plan_id LEFT JOIN plan_versions v ON v.plan_id = s.plan_id AND v.version = s.plan_version
     WHERE s.status = 'active' AND o.deleting_at IS NULL AND coalesce(v.price_amount, p.price_amount) > 0`));
  t.ok(ov.body?.tiles?.pricedOrgs?.value === priced, "pricedOrgs counts active subscriptions on a priced plan", { tile: ov.body?.tiles?.pricedOrgs?.value, db: priced });
  t.ok(leaks(ov.body, needles).length === 0, "the overview holds no project content");

  const ms = await qa.call(admin, "GET", "/admin/measures");
  t.ok(ms.status === 200 && ms.body?.measuredShare && ms.body?.uploadToFirstSaved && Array.isArray(ms.body?.questionsByVersion) && ms.body?.confirmedBoqs, "adminMeasures 200 with its five measures", ms.status);
  t.ok(ms.body?.measuredShare?.runs >= 1, "the measured share counts this period's runs (qa-adm-1's included)", ms.body?.measuredShare);
  t.ok(leaks(ms.body, needles).length === 0, "the measures hold no project content");

  const prs = await qa.call(admin, "GET", "/admin/plan-requests");
  const mine = (prs.body ?? []).find((r) => r.orgId === o1.org.id);
  t.ok(prs.status === 200 && mine?.planId === "professional" && mine?.currentPlanId === "free" && mine?.message === "QA ADM 168 asks for Professional" && !mine?.handledAt, "the open plan request is listed with org, plan, current plan and message", mine);
  t.ok((prs.body ?? []).every((r) => !r.handledAt), "the default list holds open requests only");

  const fn = await qa.call(admin, "GET", "/admin/funnel");
  const steps = (fn.body?.steps ?? []).map((s) => s.step);
  t.ok(fn.status === 200 && steps.join() === "signed_up,org_created,setup_done,first_model_ready,first_boq,first_saved_version,first_export_or_share", "the funnel has the seven steps in order", steps);
  t.ok((fn.body?.steps ?? []).slice(1).every((s) => "medianMinutesFromPrevious" in s), "each later step carries its median in minutes (D-23)");
  t.ok(leaks(fn.body, needles).length === 0, "the funnel holds no project content");

  // custom periods and bad input
  const p7 = await qa.call(admin, "GET", "/admin/overview?from=2026-11-29&to=2026-12-06");
  t.ok(p7.status === 200 && p7.body?.period?.from === "2026-11-29", "a custom period is honoured", p7.body?.period);
  const bad = await qa.call(admin, "GET", "/admin/overview?from=yesterday");
  t.ok(bad.status === 400, "a malformed date → 400", `${bad.status} ${bad.body?.code}`);
  const inverted = await qa.call(admin, "GET", "/admin/funnel?from=2026-12-06&to=2026-11-01");
  t.ok(inverted.status === 400 || (inverted.status === 200 && (inverted.body?.steps ?? []).every((s) => s.orgs === 0)), "from after to → 400 or an empty funnel, not an error", `${inverted.status} ${inverted.body?.code ?? ""}`);

  // audit: reads with actor_kind platform_admin
  const audited = auditSince(since, `actor_id = ${qa.quote(admin.id)}`).map((r) => `${r[0]}:${r[2]}`);
  for (const a of ["admin.overview_viewed", "admin.measures_viewed", "admin.plan_requests_listed", "admin.funnel_viewed"]) {
    t.ok(audited.includes(`${a}:platform_admin`), `${a} audited as platform_admin`);
  }

  // ---- UI
  const browser = await chromium.launch();
  try {
    const ctx = await qa.signedInContext(browser, admin);
    const page = await ctx.newPage();
    let text = await open(page, "/admin");
    await page.getByTestId("admin-overview").waitFor({ timeout: 20_000 }).catch(() => {});
    text = await page.locator("body").innerText();
    t.ok(/Overview/i.test(text) && /Revenue per month/i.test(text) && /Sign-ups/i.test(text), "the overview shows its tiles", text.slice(0, 160).replace(/\s+/g, " "));
    const revText = await page.getByTestId("admin-tile-revenue-value").innerText().catch(() => "");
    t.ok(revText.length > 0 && /€|EUR|\d/.test(revText), "the revenue tile shows an amount in the currency", revText);
    t.ok(/shown, not charged/.test(text), "the revenue note says it is shown, not charged (D-21)");
    await page.getByTestId("admin-plan-requests").waitFor({ timeout: 10_000 }).catch(() => {});
    const reqText = await page.getByTestId("admin-plan-requests").innerText().catch(() => "");
    t.ok(reqText.includes(o1.org.name) && /Professional|professional/.test(reqText), "the plan request appears on the overview", reqText.slice(0, 200).replace(/\s+/g, " "));
    t.ok(leaks(text, needles).length === 0, "the overview page shows no project content");
    await qa.shot(page, "QA-S-168-overview");
    // the plan requests table fits its column at 1440 px (its "Close request" button is not cut off)
    const fit = await page.getByTestId("plan-request-close").first().evaluate((b) => {
      const r = b.getBoundingClientRect();
      let el = b.parentElement; let clip = null;
      while (el) { const s = getComputedStyle(el); if (/(auto|scroll|hidden)/.test(s.overflowX)) { clip = el.getBoundingClientRect(); break; } el = el.parentElement; }
      return { right: Math.round(r.right), clipRight: clip ? Math.round(clip.right) : null, vw: innerWidth };
    }).catch((e) => ({ error: String(e) }));
    t.ok(fit.right <= (fit.clipRight ?? fit.vw), "the plan request's Close button is visible without scrolling at 1440 px", fit);
    // close the request from the console with a reason (E-25); the owner sees the reason on billing
    const row = page.getByTestId("plan-request").filter({ hasText: o1.owner.email });
    await row.getByTestId("plan-request-close").click();
    const dialog = page.getByTestId(`plan-request-close-${mine.id}-dialog`);
    await dialog.getByTestId(`plan-request-close-${mine.id}-reason`).fill("QA ADM 168: not now");
    await dialog.getByTestId(`plan-request-close-${mine.id}-submit`).click();
    await dialog.waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    const billing = await qa.call(o1.owner, "GET", `/orgs/${o1.org.id}/billing`);
    t.ok(billing.body?.closedRequest?.reason === "QA ADM 168: not now" || JSON.stringify(billing.body ?? {}).includes("QA ADM 168: not now"), "closing the request shows the reason on the owner's billing", billing.body?.closedRequest);
    t.ok(qa.sql(`SELECT count(*) FROM audit_events WHERE org_id = ${qa.quote(o1.org.id)} AND action = 'org.plan_request_closed'`) === "1", "the close is audited in the org's log");
    // period selector 7 days
    const period = page.getByTestId("admin-period");
    if (await period.count()) {
      const tag = await period.evaluate((el) => el.tagName);
      if (tag === "SELECT") await period.selectOption("7");
      else await period.getByText("Last 7 days").click().catch(() => {});
      await page.waitForLoadState("networkidle").catch(() => {});
    }
    t.ok(/Last 7 days/.test(await page.locator("body").innerText()), "the period selector offers 7 / 30 / 90 days");

    text = await open(page, "/admin/funnel");
    await page.getByTestId("admin-funnel").waitFor({ timeout: 20_000 }).catch(() => {});
    await page.getByTestId("admin-measures").waitFor({ timeout: 20_000 }).catch(() => {});
    text = await page.locator("body").innerText();
    t.ok(/Activation funnel/i.test(text) && /First export or share link/i.test(text), "the funnel page lists the steps", text.slice(0, 120).replace(/\s+/g, " "));
    t.ok(/Pilot measures/i.test(text) && /Person check/i.test(text), "the pilot measures are below, the setup measure a person check");
    t.ok(/\d+(\.\d+)? (min|h|d)\b/.test(text), "durations read in min / h / d", (text.match(/\d+(\.\d+)? (min|h|d)\b/) ?? [""])[0]);
    t.ok(leaks(text, needles).length === 0, "the funnel page shows no project content");
    await qa.shot(page, "QA-S-168-funnel", { fullPage: true });
    // a funnel step → the orgs stuck at it
    const stuck = page.getByTestId("funnel-first_boq-stuck");
    if (await stuck.count()) {
      await stuck.click();
      await page.waitForURL(/stuckAt=/, { timeout: 15_000 }).catch(() => {});
      await page.waitForLoadState("networkidle").catch(() => {});
      t.ok(/\/admin\/orgs/.test(page.url()) && /stuckAt=first_boq/.test(page.url()), "a step opens the orgs stuck at it", page.url());
    } else t.ok(false, "the funnel offers 'Stuck here' per step");
    const problems = realProblems(ctx);
    t.ok(problems.length === 0, "no console errors, failed requests or 5xx on the overview and funnel", problems.slice(0, 3));
    await ctx.close();
  } finally {
    await browser.close();
  }
  await qa.evidence("QA-S-168-overview", { period: ov.body?.period, revenue, expected, pricedOrgs: ov.body?.tiles?.pricedOrgs, funnel: fn.body?.steps, measures: ms.body, request: mine });
} finally {
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
