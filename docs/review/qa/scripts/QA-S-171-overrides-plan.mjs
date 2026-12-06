// QA-S-171: entitlement overrides and plan changes with a reason. qa-adm-1 on Free: override activeProjects 3 and
// maxModelVersionMb 100 in the console; they take effect at once; only catalogue keys and whole numbers >= 0
// (400 otherwise); change the plan to Team with a reason and a pass until a date; audited and visible to the org.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { admOrg, dropAdmin, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-171");
const admin = await ownAdmin("171");
const MB = 1024 * 1024;
try {
  const o = await admOrg("1", { withModel: true });
  const { org, owner, model } = o;
  const ent = async () => (await qa.must(owner, "GET", `/orgs/${org.id}/entitlements`));
  const e0 = await ent();
  const flat = (e) => e?.entitlements ?? e?.limits ?? e;
  t.ok(flat(e0)?.activeProjects === 1 || JSON.stringify(e0).includes('"activeProjects":1'), "Free: activeProjects 1 before", JSON.stringify(e0).slice(0, 200));
  t.ok((await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "P2 before" })).status === 402, "a second project → 402 before the override");

  const browser = await chromium.launch();
  try {
    const ctx = await qa.signedInContext(browser, admin);
    const page = await ctx.newPage();
    await open(page, `/admin/orgs/${org.id}`);
    await page.getByTestId("admin-org-actions").waitFor({ timeout: 20_000 });
    /** One override through the console's dialog; answers whether the dialog closed (saved). */
    async function override(key, value, reason = `QA ADM 171 ${key}=${value}`) {
      await page.getByTestId("admin-override").click();
      await page.getByTestId("admin-override-key").selectOption(key);
      await page.getByTestId("admin-override-value").fill(String(value));
      const submit = page.getByTestId("admin-override-submit");
      await page.getByTestId("admin-override-reason").fill(reason);
      if (await submit.isDisabled()) { await page.keyboard.press("Escape"); return "disabled"; }
      await submit.click();
      const closed = await page.getByTestId("admin-override-dialog").waitFor({ state: "hidden", timeout: 5_000 }).then(() => true).catch(() => false);
      if (!closed) { await page.waitForTimeout(500); const msg = await page.locator("[data-sonner-toast], [role=alert]").allInnerTexts().catch(() => []); await page.keyboard.press("Escape"); return `open: ${msg.join(" | ").slice(0, 160)}`; }
      return "saved";
    }
    t.ok(await override("activeProjects", 3) === "saved", "override activeProjects = 3 saved");
    t.ok(await override("maxModelVersionMb", 100) === "saved", "override maxModelVersionMb = 100 saved");
    await page.waitForTimeout(500);
    const entText = await page.getByTestId("admin-ent-activeProjects").innerText().catch(() => "");
    t.ok(/3/.test(entText) && /Override/i.test(entText), "the entitlement row shows 3 and the Override mark", entText.replace(/\s+/g, " "));
    await qa.shot(page, "QA-S-171-overrides", { fullPage: true });

    // effect at once
    const e1 = await ent();
    t.ok(JSON.stringify(e1).includes('"activeProjects":3') && JSON.stringify(e1).includes('"maxModelVersionMb":100'), "the org's entitlements read 3 and 100 at once", JSON.stringify(e1).slice(0, 300));
    const p2 = await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "P2" });
    const p3 = await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "P3" });
    const p4 = await qa.call(owner, "POST", `/orgs/${org.id}/projects`, { name: "P4" });
    t.ok(p2.status === 201 && p3.status === 201 && p4.status === 402, "projects 2 and 3 allowed, the 4th → 402 (limit 3)", [p2.status, p3.status, p4.status]);
    const v90 = await qa.call(owner, "POST", `/models/${model.id}/versions`, { fileName: "big90.ifc", sizeBytes: 90 * MB });
    const v101 = await qa.call(owner, "POST", `/models/${model.id}/versions`, { fileName: "big101.ifc", sizeBytes: 101 * MB });
    t.ok(v90.status === 201, "a 90 MB version is accepted (limit 100 MB, Free's 50 overridden)", `${v90.status} ${v90.body?.code ?? ""}`);
    t.ok(v101.status === 402 || v101.status === 413, "a 101 MB version is refused", `${v101.status} ${v101.body?.code ?? ""}`);

    // refused values: UI and API
    const neg = await override("seats", -1);
    t.ok(neg !== "saved", "the console refuses a negative override", neg);
    const dec = await override("seats", 2.5);
    t.ok(dec !== "saved", "the console refuses a decimal override", dec);
    const bad = [
      [{ notAKey: 3 }, "an unknown key"], [{ seats: -1 }, "a negative number"], [{ seats: 2.5 }, "a decimal"], [{ seats: "5" }, "a string"],
      [{ seats: true }, "a boolean for a number"], [{ shareLinks: 3 }, "a number for a feature"],
    ];
    for (const [ov, what] of bad) {
      const r = await qa.call(admin, "PUT", `/admin/orgs/${org.id}/entitlement-overrides`, { overrides: ov, reason: "QA" });
      t.ok(r.status === 400, `override with ${what} → 400`, `${r.status} ${r.body?.code ?? ""} ${r.body?.message ?? ""}`.slice(0, 160));
    }
    // a whole number above the int range: refused, or at least the org must keep working
    const huge = await qa.call(admin, "PUT", `/admin/orgs/${org.id}/entitlement-overrides`, { overrides: { seats: 1e12 }, reason: "QA huge" });
    const afterHuge = await qa.call(owner, "GET", `/orgs/${org.id}/entitlements`);
    t.ok(huge.status === 400 || afterHuge.status === 200, "an override of 1,000,000,000,000 seats is refused, or the org's entitlements still read", { override: huge.status, entitlements: `${afterHuge.status} ${afterHuge.body?.code ?? ""}` });
    if (huge.status < 300) {
      const octx = await qa.signedInContext(browser, owner);
      const op = await octx.newPage();
      const dash = await open(op, `/${org.slug}`);
      const bill = await open(op, `/${org.slug}/settings/billing`);
      await qa.shot(op, "QA-S-171-huge-override-billing");
      const errs = octx.qa.problems().filter((x) => /http 5/.test(x.kind)).map((x) => x.url.replace(/[0-9a-f-]{36}/g, "{id}"));
      await qa.evidence("QA-S-171-huge-override", { override: huge.status, entitlements: afterHuge.status, dashboardStart: dash.slice(0, 200), billingStart: bill.slice(0, 300), serverErrors: errs });
      await octx.close();
    }
    if (huge.status < 300) await qa.call(admin, "PUT", `/admin/orgs/${org.id}/entitlement-overrides`, { overrides: { seats: null }, reason: "QA undo the huge override" });
    const noReason = await qa.call(admin, "PUT", `/admin/orgs/${org.id}/entitlement-overrides`, { overrides: { seats: 2 } });
    t.ok(noReason.status === 400, "an override without a reason → 400", noReason.status);
    const e2 = await ent();
    t.ok(!JSON.stringify(e2).includes('"notAKey"') && JSON.stringify(e2).includes('"activeProjects":3'), "refused overrides changed nothing");

    // ---- plan change to Team with a reason and a pass until a date
    const passDay = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    await page.getByTestId("admin-plan").click();
    await page.getByTestId("admin-plan-select").selectOption("team");
    await page.getByTestId("admin-pass-date").fill(passDay);
    await page.getByTestId("admin-pass-fallback").selectOption("free");
    t.ok(await page.getByTestId("admin-plan-submit").isDisabled(), "Change plan needs a reason");
    await page.getByTestId("admin-plan-reason").fill("QA ADM 171: pilot pass");
    await page.getByTestId("admin-plan-submit").click();
    await page.getByTestId("admin-plan-dialog").waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(800);
    const ends = await page.getByTestId("admin-org-ends").innerText().catch(() => "");
    t.ok(ends.includes("free") || /Free/.test(ends), "the page shows the pass end and the fallback plan", ends.replace(/\s+/g, " "));
    const hist = await page.getByTestId("admin-org-plan-history").innerText().catch(() => "");
    t.ok(/team/i.test(hist), "the plan change is in the plan history", hist.replace(/\s+/g, " ").slice(0, 160));
    await qa.shot(page, "QA-S-171-plan-changed");
    const problems = realProblems(ctx).filter((p) => !/\/entitlement-overrides/.test(p.url));
    t.ok(problems.length === 0, "no console errors or 5xx (besides the refused overrides)", problems.slice(0, 3));
    const all = ctx.qa.problems().filter((p) => /http 5/.test(p.kind));
    t.ok(all.length === 0, "no 5xx at all", all.slice(0, 2));
    await ctx.close();
  } finally {
    await browser.close();
  }
  const sub = qa.rows(`SELECT plan_id, coalesce(ends_at::text,''), coalesce(fallback_plan_id,'') FROM subscriptions WHERE org_id = ${qa.quote(org.id)}`)[0];
  t.ok(sub?.[0] === "team" && sub?.[1].startsWith(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)) && sub?.[2] === "free", "subscription: team until the day, then free", sub);
  const e3 = await ent();
  t.ok(JSON.stringify(e3).includes('"seats":25'), "the org's entitlements are Team's at once (seats 25)", JSON.stringify(e3).slice(0, 200));
  t.ok(JSON.stringify(e3).includes('"activeProjects":3'), "the override (activeProjects 3) stays on top of the new plan", JSON.stringify(e3).match(/"activeProjects":\d+/)?.[0]);
  const billing = await qa.must(owner, "GET", `/orgs/${org.id}/billing`);
  t.ok(billing.planId === "team" || billing.plan?.id === "team", "the owner's billing shows Team", billing.planId ?? billing.plan?.id);
  const bad = await qa.call(admin, "PUT", `/admin/orgs/${org.id}/subscription`, { planId: "no-such-plan", reason: "QA" });
  t.ok(bad.status === 400 || bad.status === 404, "an unknown plan → 400/404", `${bad.status} ${bad.body?.code}`);
  const noR = await qa.call(admin, "PUT", `/admin/orgs/${org.id}/subscription`, { planId: "free" });
  t.ok(noR.status === 400, "a plan change without a reason → 400", noR.status);
  const past = await qa.call(admin, "PUT", `/admin/orgs/${org.id}/subscription`, { planId: "team", endsAt: "2020-01-01T00:00:00Z", reason: "QA past" });
  t.ok(past.status === 400, "a pass ending in the past → 400", `${past.status} ${past.body?.code ?? ""}`);

  const log = await qa.call(owner, "GET", `/orgs/${org.id}/audit`);
  const acts = (log.body?.items ?? log.body ?? []).map((e) => e.action);
  t.ok(acts.filter((a) => a === "org.entitlements_overridden").length >= 2, "org.entitlements_overridden ×2 in the org's log", acts.slice(0, 8));
  t.ok(acts.includes("org.plan_changed"), "org.plan_changed in the org's log");
  t.ok(acts.includes("org.pass_changed") || acts.includes("org.plan_changed"), "the pass recorded (org.pass_changed or with the plan change)");
  await qa.evidence("QA-S-171-audit", { actions: acts.slice(0, 12), subscription: sub });
  // put the org back on Free without overrides (the next run starts clean)
  await qa.call(admin, "PUT", `/admin/orgs/${org.id}/entitlement-overrides`, { overrides: { activeProjects: null, maxModelVersionMb: null }, reason: "QA cleanup" });
} finally {
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
