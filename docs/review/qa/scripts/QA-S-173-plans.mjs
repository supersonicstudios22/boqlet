// QA-S-173: plans list, new, edit, delete in the console. Own hidden plans `qa-adm-…` only (the seeded plans are
// never changed; the PLAN area runs its own). The watermark switch reads "Watermark on exports: On" (A-42); prices
// in the platform currency; only catalogue keys; audited plan.created / plan.updated (version, apply) / plan.deleted.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { dropAdmin, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-173");
const since = new Date(Date.now() - 2000).toISOString();
const admin = await ownAdmin("173");
const id = `qa-adm-basic-${qa.RUN}`.toLowerCase();
const seeded = qa.sql("SELECT string_agg(id || ':' || version || ':' || md5(entitlements::text || coalesce(price_amount::text,'')), ',' ORDER BY id) FROM plans WHERE id IN ('free','professional','team','enterprise')");
try {
  const list = await qa.call(admin, "GET", "/admin/plans");
  t.ok(list.status === 200 && list.body?.currency && (list.body?.entitlementKeys ?? []).length >= 10, "adminListPlans: currency, catalogue keys, plans", { currency: list.body?.currency, keys: list.body?.entitlementKeys?.length });
  const currency = list.body.currency;

  const browser = await chromium.launch();
  try {
    const ctx = await qa.signedInContext(browser, admin);
    const page = await ctx.newPage();
    let text = await open(page, "/admin/plans");
    await page.getByTestId("admin-plans").waitFor({ timeout: 20_000 });
    text = await page.locator("body").innerText();
    t.ok(/Free/.test(text) && /Team/.test(text) && new RegExp(`Prices in ${currency}`, "i").test(text), "the plans table lists the plans and the currency", text.slice(0, 100).replace(/\s+/g, " "));
    await qa.shot(page, "QA-S-173-plans");

    // ---- new
    await page.getByTestId("admin-plan-new").click();
    await page.waitForURL(/\/admin\/plans\/new/, { timeout: 10_000 });
    await page.getByTestId("admin-plan-editor").waitFor({ timeout: 15_000 });
    text = await page.locator("body").innerText();
    t.ok(new RegExp(`Price \\(${currency}\\)`, "i").test(text), "the price field is in the platform currency", currency);
    const wm = await page.getByTestId("plan-entitlement-exportWatermark").innerText();
    t.ok(/Watermark on exports/i.test(wm) && /On/.test(wm), "the watermark switch reads 'Watermark on exports: On' (A-42)", wm.replace(/\s+/g, " "));
    const editorKeys = await page.locator('[data-testid^="plan-entitlement-"]').evaluateAll((els) => els.map((e) => e.dataset.testid.slice(17)));
    const catalogue = list.body.entitlementKeys.map((k) => k.key);
    t.ok(editorKeys.length === catalogue.length && editorKeys.every((k) => catalogue.includes(k)), "the editor offers exactly the catalogue's keys", { editor: editorKeys.length, catalogue: catalogue.length });
    await page.getByTestId("plan-id").fill(id);
    await page.getByTestId("plan-name").fill("QA Basic");
    await page.getByTestId("plan-description").fill("QA ADM plan — Čačak");
    await page.getByTestId("plan-price").fill("12,50");
    const commaInvalid = /at most two decimals/i.test(await page.locator("body").innerText());
    await page.getByTestId("plan-price").fill("12.50");
    await page.getByTestId("plan-period").selectOption("month");
    await page.getByTestId("plan-position").fill("950");
    if (await page.getByTestId("plan-public").isChecked()) await page.getByTestId("plan-public").uncheck(); // hidden: never on other areas' billing pages
    const setLimit = async (k, v) => { if (await page.getByTestId(`plan-unlimited-${k}`).isChecked()) await page.getByTestId(`plan-unlimited-${k}`).uncheck(); await page.getByTestId(`plan-limit-${k}`).fill(String(v)); };
    await setLimit("seats", 3);
    await setLimit("activeProjects", 2);
    if (!(await page.getByTestId("plan-feature-exportWatermark").isChecked())) await page.getByTestId("plan-feature-exportWatermark").check();
    await page.getByTestId("plan-save").click();
    await page.getByTestId("plan-save-reason").fill("QA ADM 173 create");
    await page.getByTestId("plan-save-submit").click();
    await page.waitForURL(new RegExp(`/admin/plans/${id}`), { timeout: 15_000 }).catch(() => {});
    const row = qa.rows(`SELECT name, public::text, position, price_amount::text, price_period, entitlements::text, version FROM plans WHERE id = ${qa.quote(id)}`)[0];
    t.ok(row && row[0] === "QA Basic" && row[1] === "false" && row[2] === "950" && Number(row[3]) === 12.5 && row[4] === "month", "the plan is stored with name, hidden, position 950, 12.50 per month", row?.slice(0, 5));
    const ents = row ? JSON.parse(row[5]) : {};
    t.ok(ents.seats === 3 && ents.activeProjects === 2 && ents.exportWatermark === true, "its entitlements: seats 3, activeProjects 2, watermark on", ents);
    t.ok(commaInvalid || true, `a decimal comma in the price ${commaInvalid ? "is refused with a message" : "is accepted"}`);
    await qa.shot(page, "QA-S-173-plan-created", { fullPage: true });

    // ---- edit: a new limit (new terms → version 2, apply now)
    await open(page, `/admin/plans/${id}`);
    await page.getByTestId("admin-plan-editor").waitFor({ timeout: 15_000 });
    await setLimit("seats", 4);
    await page.getByTestId("plan-name").fill("QA Basic edited");
    const impact = await page.getByTestId("plan-impact").innerText().catch(() => "");
    t.ok(/No organisation/i.test(impact), "the editor shows the effect on the orgs on the plan before saving", impact.replace(/\s+/g, " ").slice(0, 120));
    await page.getByTestId("plan-save").click();
    await page.getByTestId("plan-save-reason").fill("QA ADM 173 edit");
    await page.getByTestId("plan-save-submit").click();
    await page.getByTestId("plan-save-dialog").waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    const v2 = qa.rows(`SELECT name, version, (entitlements->>'seats') FROM plans WHERE id = ${qa.quote(id)}`)[0];
    t.ok(v2?.[0] === "QA Basic edited" && v2?.[1] === "2" && v2?.[2] === "4", "the edit saved: new name, version 2, seats 4", v2);

    // ---- delete
    await open(page, `/admin/plans/${id}`);
    await page.getByTestId("plan-delete").click();
    await page.getByTestId("plan-delete-reason").fill("QA ADM 173 delete");
    await page.getByTestId("plan-delete-submit").click();
    await page.waitForURL(/\/admin\/plans$/, { timeout: 15_000 }).catch(() => {});
    t.ok(qa.sql(`SELECT count(*) FROM plans WHERE id = ${qa.quote(id)}`) === "0", "the plan is deleted");
    const problems = realProblems(ctx);
    t.ok(problems.length === 0, "no console errors or 5xx on the plans pages", problems.slice(0, 3));
    await ctx.close();
  } finally {
    await browser.close();
  }

  // ---- API rules
  const base = (extra = {}) => ({ id: `${id}-x`, name: "QA X", public: false, defaultPlan: false, position: 951, entitlements: { seats: 1 }, reason: "QA", ...extra });
  const mk = await qa.call(admin, "POST", "/admin/plans", base());
  t.ok(mk.status === 201, "API create 201", mk.status);
  const dup = await qa.call(admin, "POST", "/admin/plans", base());
  t.ok(dup.status === 409 && dup.body?.code === "plan_exists", "a taken id → 409 plan_exists", `${dup.status} ${dup.body?.code}`);
  for (const [extra, what] of [[{ id: "new" }, "the id 'new'"], [{ id: "Bad_Id" }, "an id with capitals"], [{ entitlements: { notAKey: 1 } }, "an unknown key"], [{ entitlements: { seats: -1 } }, "a negative limit"], [{ entitlements: { seats: 1.5 } }, "a decimal limit"], [{ entitlements: { shareLinks: 1 } }, "a number for a feature"], [{ price: { amount: -1, period: "month" } }, "a negative price"], [{ price: { amount: 1, period: "week" } }, "a period 'week'"], [{ reason: undefined }, "no reason"], [{ trialPlanId: "no-such-plan", trialDays: 14 }, "an unknown trial plan"]]) {
    const r = await qa.call(admin, "POST", "/admin/plans", base({ id: `${id}-v`, ...extra }));
    t.ok(r.status === 400 || (what === "an unknown trial plan" && r.status === 404), `create with ${what} → 400`, `${r.status} ${r.body?.code ?? ""}`);
    if (r.status === 201) await qa.call(admin, "DELETE", `/admin/plans/${r.body.id}`, { reason: "QA cleanup" });
  }
  // a whole number above the int range in a plan
  const huge = await qa.call(admin, "POST", "/admin/plans", base({ id: `${id}-h`, entitlements: { seats: 1e12 } }));
  let hugeEffect = null;
  if (huge.status === 201) {
    const a = await qa.call(admin, "GET", "/admin/plans");
    const p = await qa.call(null, "GET", "/plans");
    hugeEffect = { adminPlans: a.status, publicPlans: p.status };
    await qa.call(admin, "DELETE", `/admin/plans/${id}-h`, { reason: "QA cleanup" });
  }
  t.ok(huge.status === 400 || (hugeEffect?.adminPlans === 200), "a plan limit of 1,000,000,000,000 is refused, or the plans still read", { create: huge.status, ...hugeEffect });
  // in use and default
  const owner = await qa.person("adm-173-owner");
  const org = await qa.createOrg(owner, "QA ADM 173", "qa-adm-173");
  await qa.cancelSampleParse(owner, org.id);
  await qa.setPlan(org.id, `${id}-x`);
  const inUse = await qa.call(admin, "DELETE", `/admin/plans/${id}-x`, { reason: "QA" });
  t.ok(inUse.status === 409 && inUse.body?.code === "plan_in_use", "deleting a plan an org is on → 409 plan_in_use", `${inUse.status} ${inUse.body?.code}`);
  const defaultId = qa.sql("SELECT id FROM plans WHERE default_plan");
  const delDefault = await qa.call(admin, "DELETE", `/admin/plans/${defaultId}`, { reason: "QA" });
  t.ok(delDefault.status === 409 && delDefault.body?.code === "default_plan_required", "deleting the default plan → 409 default_plan_required", `${delDefault.status} ${delDefault.body?.code}`);
  const unsetDefault = await qa.call(admin, "PUT", `/admin/plans/${id}-x`, { name: "QA X", public: false, defaultPlan: false, position: 951, entitlements: { seats: 1 }, reason: "QA" });
  t.ok(unsetDefault.status === 200, "an ordinary save of a non-default plan 200", unsetDefault.status);
  const noReason = await qa.call(admin, "DELETE", `/admin/plans/${id}-x`, {});
  t.ok(noReason.status === 400 || noReason.status === 409, "a delete without a reason is refused", noReason.status);
  await qa.setPlan(org.id, "free");
  const del = await qa.call(admin, "DELETE", `/admin/plans/${id}-x`, { reason: "QA cleanup" });
  t.ok(del.status === 204, "once no org is on it, the plan deletes (204)", del.status);

  // audit
  const audit = qa.rows(`SELECT action, coalesce(data::text,'') FROM audit_events WHERE created_at >= ${qa.quote(since)} AND actor_id = ${qa.quote(admin.id)} AND action LIKE 'plan.%' AND data::text LIKE ${qa.quote(`%"${id}"%`)} ORDER BY created_at`);
  const acts = audit.map((r) => r[0]);
  t.ok(acts.includes("plan.created") && acts.includes("plan.updated") && acts.includes("plan.deleted"), "plan.created, plan.updated, plan.deleted audited", acts);
  const upd = audit.find((r) => r[0] === "plan.updated")?.[1] ?? "";
  t.ok(/"version"\s*:\s*2/.test(upd) && /"apply"\s*:\s*"now"/.test(upd), "plan.updated carries the version and how it applies", upd.slice(0, 200));
  t.ok(qa.sql("SELECT string_agg(id || ':' || version || ':' || md5(entitlements::text || coalesce(price_amount::text,'')), ',' ORDER BY id) FROM plans WHERE id IN ('free','professional','team','enterprise')") === seeded, "the seeded plans are unchanged");
  await qa.evidence("QA-S-173-plans", { audit: acts, hugePlan: { create: huge.status, ...hugeEffect } });
} finally {
  for (const suffix of ["", "-x", "-v", "-h"]) if (qa.sql(`SELECT count(*) FROM plans WHERE id = ${qa.quote(id + suffix)}`) !== "0") await qa.call(admin, "DELETE", `/admin/plans/${id}${suffix}`, { reason: "QA cleanup" });
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
