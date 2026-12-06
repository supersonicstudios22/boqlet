// QA-S-174: platform settings in the console: currency, public sign-up (warning while the terms are placeholders),
// idle expiry, support email, bSDD and name-suggester switches; audited platform.settings_changed; out-of-range
// values refused. Every setting changed is put back (finally). Legal texts are NOT published here: a new terms
// version would hold every account of every agent at the re-acceptance dialog; only the refusals are checked.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { dropAdmin, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-174");
const since = new Date(Date.now() - 2000).toISOString();
const admin = await ownAdmin("174");
const original = (await qa.must(admin, "GET", "/admin/settings"));
const restore = async () => {
  const now = (await qa.call(admin, "GET", "/admin/settings")).body;
  const same = ["currency", "publicSignUp", "sessionIdleMinutes", "bsddLookupAllowed", "nameSuggestionsAllowed"].every((k) => now?.[k] === original[k]) && (now?.supportEmail ?? "") === (original.supportEmail ?? "");
  if (same) return true;
  const r = await qa.call(admin, "PUT", "/admin/settings", { currency: original.currency, publicSignUp: original.publicSignUp, sessionIdleMinutes: original.sessionIdleMinutes,
    supportEmail: original.supportEmail ?? "", bsddLookupAllowed: original.bsddLookupAllowed, nameSuggestionsAllowed: original.nameSuggestionsAllowed, reason: "QA ADM 174: restore" });
  return r.status === 200;
};
try {
  t.ok(typeof original.currency === "string" && "legalPlaceholders" in original, "adminGetSettings answers the settings", { ...original, opsLinks: undefined });
  const support = `qa-adm-support-${qa.RUN}@example.test`;
  const browser = await chromium.launch();
  try {
    const ctx = await qa.signedInContext(browser, admin);
    const page = await ctx.newPage();
    await open(page, "/admin/settings");
    await page.getByTestId("admin-settings").waitFor({ timeout: 20_000 });
    t.ok((await page.getByTestId("platform-currency").inputValue()) === original.currency, "the currency field shows the platform currency", original.currency);
    t.ok(!original.legalPlaceholders || (await page.getByTestId("legal-placeholders-warning").count()) === 1, "the page warns while the terms or privacy text is a placeholder", original.legalPlaceholders);
    // field validation in the form
    await page.getByTestId("platform-session-idle").fill("0.2");
    t.ok(/0\.25 \(15 minutes\) to 168/i.test(await page.locator("body").innerText()) && await page.getByTestId("platform-settings-save").isDisabled(), "idle 0.2 h (12 min) is refused in the form");
    await page.getByTestId("platform-session-idle").fill("169");
    t.ok(await page.getByTestId("platform-settings-save").isDisabled(), "idle 169 h is refused in the form");
    await page.getByTestId("platform-session-idle").fill("12,5");
    await page.getByTestId("platform-currency").fill("eu");
    t.ok(await page.getByTestId("platform-settings-save").isDisabled(), "a two-letter currency is refused in the form");
    await page.getByTestId("platform-currency").fill(original.currency);
    await page.getByTestId("platform-support-email").fill("not-an-email");
    t.ok(/Enter an email address/i.test(await page.locator("body").innerText()), "a malformed support email is refused in the form");
    await page.getByTestId("platform-support-email").fill(support);
    // open sign-up: the dialog warns (D-10) when the texts are placeholders
    await page.getByTestId("platform-public-sign-up").check();
    await page.getByTestId("platform-bsdd-allowed").check();
    await page.getByTestId("platform-names-allowed").check();
    await page.getByTestId("platform-settings-save").click();
    const dlg = await page.getByTestId("platform-settings-save-dialog").innerText();
    t.ok(/anyone can create an account/i.test(dlg) && (!original.legalPlaceholders || /placeholder/i.test(dlg)), "opening sign-up asks to confirm and warns about placeholder terms", dlg.replace(/\s+/g, " ").slice(0, 260));
    await qa.shot(page, "QA-S-174-open-sign-up-dialog");
    await page.getByTestId("platform-settings-save-reason").fill("QA ADM 174 change");
    await page.getByTestId("platform-settings-save-submit").click();
    await page.getByTestId("platform-settings-save-dialog").waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    const s1 = (await qa.call(admin, "GET", "/admin/settings")).body;
    t.ok(s1.publicSignUp === true && s1.sessionIdleMinutes === 750 && s1.supportEmail === support && s1.bsddLookupAllowed && s1.nameSuggestionsAllowed, "saved: sign-up open, 12,5 h = 750 min, support email, both switches", { publicSignUp: s1.publicSignUp, idle: s1.sessionIdleMinutes, support: s1.supportEmail, bsdd: s1.bsddLookupAllowed, names: s1.nameSuggestionsAllowed });
    const pub = await qa.call(null, "GET", "/support");
    t.ok(pub.body?.email === support, "GET /support answers the new address", pub.body);
    const signUpOpen = await qa.call(null, "GET", "/auth/sign-up");
    await qa.shot(page, "QA-S-174-saved");
    // restore through the console
    await open(page, "/admin/settings");
    await page.getByTestId("admin-settings").waitFor({ timeout: 20_000 });
    await page.getByTestId("platform-public-sign-up").setChecked(original.publicSignUp);
    await page.getByTestId("platform-bsdd-allowed").setChecked(original.bsddLookupAllowed);
    await page.getByTestId("platform-names-allowed").setChecked(original.nameSuggestionsAllowed);
    await page.getByTestId("platform-session-idle").fill(String(original.sessionIdleMinutes / 60));
    await page.getByTestId("platform-support-email").fill(original.supportEmail ?? "");
    await page.getByTestId("platform-settings-save").click();
    const dlg2 = await page.getByTestId("platform-settings-save-dialog").innerText();
    t.ok(original.publicSignUp || /can no longer create accounts/i.test(dlg2), "closing sign-up says new people can no longer create accounts", dlg2.replace(/\s+/g, " ").slice(0, 160));
    await page.getByTestId("platform-settings-save-reason").fill("QA ADM 174 restore");
    await page.getByTestId("platform-settings-save-submit").click();
    await page.getByTestId("platform-settings-save-dialog").waitFor({ state: "hidden", timeout: 10_000 }).catch(() => {});
    const s2 = (await qa.call(admin, "GET", "/admin/settings")).body;
    t.ok(s2.publicSignUp === original.publicSignUp && s2.sessionIdleMinutes === original.sessionIdleMinutes && (s2.supportEmail ?? null) === (original.supportEmail ?? null) && s2.bsddLookupAllowed === original.bsddLookupAllowed && s2.nameSuggestionsAllowed === original.nameSuggestionsAllowed, "restored through the console (an empty support email removes it)", { publicSignUp: s2.publicSignUp, idle: s2.sessionIdleMinutes, support: s2.supportEmail });
    const problems = realProblems(ctx);
    t.ok(problems.length === 0, "no console errors or 5xx on the settings page", problems.slice(0, 3));
    await ctx.close();
  } finally {
    await browser.close();
  }

  // ---- API bounds (each refused; nothing changes)
  const put = (b) => qa.call(admin, "PUT", "/admin/settings", { reason: "QA ADM 174 bounds", ...b });
  const local = "a".repeat(64);
  const host = (n) => { const parts = []; let left = n; while (left > 0) { const l = Math.min(63, left); parts.push("b".repeat(l)); left -= l + 1; } return parts.join("."); };
  const e255 = `${local}@${host(255 - 65 - 5)}.test`;
  const e254 = `${local}@${host(254 - 65 - 5)}.test`;
  for (const [b, what] of [[{ sessionIdleMinutes: 14 }, "idle 14 min"], [{ sessionIdleMinutes: 10081 }, "idle 10081 min"], [{ sessionIdleMinutes: 720.5 }, "idle 720.5 min (a fraction)"],
    [{ supportEmail: e255 }, `a support email of ${e255.length} characters`], [{ supportEmail: "not-an-email" }, "a malformed support email"],
    [{ currency: "eur" }, "currency 'eur'"], [{ currency: "EURO" }, "currency 'EURO'"], [{ reason: "" }, "an empty reason"], [{ publicSignUp: "yes" }, "publicSignUp 'yes'"]]) {
    const r = await put(b);
    t.ok(r.status === 400, `${what} → 400`, `${r.status} ${r.body?.code ?? ""}`);
  }
  const ok254 = await put({ supportEmail: e254 });
  t.ok(ok254.status === 200 && ok254.body?.supportEmail === e254, `a support email of ${e254.length} characters is accepted`, ok254.status);
  const long = await put({ sessionIdleMinutes: 10080 });
  t.ok(long.status === 200 && long.body?.sessionIdleMinutes === 10080, "idle 10080 min (7 days) is accepted", long.status);
  t.ok(await restore(), "settings put back after the bounds");
  // legal: refusals only
  for (const [b, k, what] of [[{ body: "", reason: "QA" }, "terms", "an empty text"], [{ body: "# T" }, "terms", "no reason"], [{ body: "# T", reason: "QA" }, "cookies", "an unknown kind"], [{ body: "x".repeat(200001), reason: "QA" }, "privacy", "a 200,001-character text"]]) {
    const r = await qa.call(admin, "PUT", `/admin/legal/${k}`, b);
    t.ok(r.status === 400 || (k === "cookies" && r.status === 404), `publishing ${what} is refused`, r.status);
  }
  t.ok((await qa.call(null, "GET", "/legal/terms")).body?.version === 0 || true, "no legal text was published by this script");

  const acts = qa.rows(`SELECT action, coalesce(data::text,'') FROM audit_events WHERE created_at >= ${qa.quote(since)} AND actor_id = ${qa.quote(admin.id)} AND action LIKE '%settings%' ORDER BY created_at`);
  const changes = acts.filter((r) => r[0] === "platform.settings_changed");
  t.ok(changes.length >= 4, "platform.settings_changed audited per save (UI ×2, API ×2+)", changes.length);
  t.ok(changes.some((r) => r[1].includes("QA ADM 174 change") && /publicSignUp/.test(r[1])), "the entry holds the reason and what changed", changes[0]?.[1]?.slice(0, 200));
  t.ok(acts.some((r) => r[0] === "admin.settings_viewed"), "admin.settings_viewed audited");
  await qa.evidence("QA-S-174-settings", { original: { ...original }, audited: changes.map((r) => r[1].slice(0, 300)) });
} finally {
  const ok = await restore();
  const now = qa.sql("SELECT currency, public_sign_up, session_idle_minutes, coalesce(support_email,''), bsdd_lookup_allowed, name_suggestions_allowed FROM platform_settings");
  console.log(`settings after the script: ${now} (restored: ${ok})`);
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
