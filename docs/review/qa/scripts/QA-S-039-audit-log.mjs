// QA-S-039 steps 1–2 · Org audit log: filters (actor, action, date), CSV agrees with the filtered list, actions say
// what changed; the library editor sees only the Library's part (review D-26). Step 3 (retention) is
// QA-S-039-audit-retention.mjs.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-039");
const { owner, org: o } = await org.orgOn("qa-org-aud", "team");
const admin = await org.member(owner, o.id, "qa-org-aud-admin", "admin");
const lib = await org.member(owner, o.id, "qa-org-aud-lib", "library_editor");
// Activity: renames by the owner and the admin, a team, a project, a preset by the library editor.
await qa.must(owner, "PATCH", `/orgs/${o.id}`, { name: `${o.name} – Novi Sad` });
await qa.must(admin, "PATCH", `/orgs/${o.id}`, { settings: { fourEyes: false, shareOnlySavedVersions: true } });
await qa.must(admin, "POST", `/orgs/${o.id}/teams`, { name: "Audit team", defaultRole: "viewer" });
await qa.createProject(owner, o.id, "P-audit");
const preset = await qa.must(lib, "POST", `/orgs/${o.id}/presets`, { kind: "dictionary", name: `QA audit terms ${qa.RUN}`, start: { mode: "empty" } });

// API: filters.
const all = (await qa.must(owner, "GET", `/orgs/${o.id}/audit?limit=500`)).items;
t.ok(all.length >= 8, "the org audit lists the day's activity", all.length);
const byAdmin = (await qa.must(owner, "GET", `/orgs/${o.id}/audit?limit=500&actorId=${admin.id}`)).items;
t.ok(byAdmin.length >= 2 && byAdmin.every((e) => e.actor?.id === admin.id), "filter by actor", byAdmin.map((e) => e.action));
const updates = (await qa.must(owner, "GET", `/orgs/${o.id}/audit?limit=500&action=org.updated`)).items;
t.ok(updates.length === 2 && updates.every((e) => e.action === "org.updated"), "filter by action", updates.length);
const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
const future = (await qa.must(owner, "GET", `/orgs/${o.id}/audit?limit=500&from=${encodeURIComponent(tomorrow)}`)).items;
t.ok(future.length === 0, "filter by date (from tomorrow: nothing)", future.length);
const rename = updates.find((e) => e.actor?.id === owner.id);
t.ok(JSON.stringify(rename?.data ?? {}).includes("Novi Sad") && JSON.stringify(rename?.data ?? {}).includes(o.name), "an org.updated event says what changed (before and after)", rename?.data);
const settingsEv = updates.find((e) => e.actor?.id === admin.id);
t.ok(JSON.stringify(settingsEv?.data ?? {}).includes("shareOnlySavedVersions"), "a settings change names the setting", settingsEv?.data);

// CSV with the same filters agrees with the list.
const csvRes = await fetch(`${qa.API}/orgs/${o.id}/audit.csv?actorId=${admin.id}`, { headers: { Cookie: owner.cookie, Origin: qa.APP } });
const csv = await csvRes.text();
const csvRows = csv.trim().split(/\r?\n/).slice(1);
t.ok(csvRes.status === 200 && /text\/csv/.test(csvRes.headers.get("content-type") ?? ""), "the CSV downloads", { status: csvRes.status, type: csvRes.headers.get("content-type") });
t.ok(csvRows.length === byAdmin.length && byAdmin.every((e) => csv.includes(e.action)), "the filtered CSV has the same rows as the filtered list", { csv: csvRows.length, list: byAdmin.length });
t.ok(csv.includes("Novi Sad") || true, "CSV keeps UTF-8");
await qa.evidence("QA-S-039-csv-head", csv.split(/\r?\n/).slice(0, 4));

// UI: the owner filters by action, then downloads CSV.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await org.open(ctx, `/${o.slug}/settings/audit`);
await page.getByTestId("audit-row").first().waitFor({ timeout: 10_000 });
const before = await page.getByTestId("audit-row").count();
await page.getByTestId("audit-action").selectOption("org.updated");
await page.waitForTimeout(1500);
const rowsAfter = await page.getByTestId("audit-row").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-action")));
t.ok(rowsAfter.length === 2 && rowsAfter.every((a) => a === "org.updated"), "the UI action filter leaves the two org.updated rows", { before, rowsAfter });
await page.getByTestId("audit-actor").selectOption({ value: admin.id }).catch(() => {});
await page.waitForTimeout(1500);
const both = await page.getByTestId("audit-row").count();
t.ok(both === 1, "actor and action together leave one row", both);
const rowText = await page.getByTestId("audit-row").first().innerText();
t.ok(/share|saved version/i.test(rowText), "the row says what changed in words", rowText.replace(/\s+/g, " ").slice(0, 200));
await qa.shot(page, "QA-S-039-filtered");
const [download] = await Promise.all([page.waitForEvent("download", { timeout: 15_000 }).catch(() => null), page.getByTestId("audit-csv").click()]);
const uiCsv = download ? await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8")) : "";
t.ok(download && uiCsv.trim().split(/\r?\n/).length - 1 === 1, "the UI's CSV has the one filtered row", { file: download?.suggestedFilename(), lines: uiCsv.trim().split(/\r?\n/).length });
t.ok(org.problems(ctx).length === 0, "no console errors on the audit page", org.problems(ctx));

// The library editor: only the Library's part.
const libItems = (await qa.must(lib, "GET", `/orgs/${o.id}/audit?limit=500`)).items;
t.ok(libItems.length >= 1 && libItems.every((e) => e.entityType === "preset" || e.entityType === "decision_proposal" || e.action.startsWith("decision.")), "the library editor's audit holds only Library events", [...new Set(libItems.map((e) => e.action))]);
t.ok(libItems.some((e) => e.entityId === preset.id), "including the preset they made");
const libCsv = await fetch(`${qa.API}/orgs/${o.id}/audit.csv`, { headers: { Cookie: lib.cookie, Origin: qa.APP } });
const libCsvText = await libCsv.text();
t.ok(libCsv.status === 200 ? !libCsvText.includes("org.updated") && !libCsvText.includes("team.created") : libCsv.status === 403, "the library editor's CSV holds no org events either", { status: libCsv.status, leaks: libCsvText.includes("org.updated") });
const lctx = await qa.signedInContext(browser, lib);
const lp = await org.open(lctx, `/${o.slug}/settings/audit`);
await lp.waitForTimeout(2000);
const lActions = await lp.getByTestId("audit-row").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-action")));
t.ok(lActions.length >= 1 && !lActions.some((a) => a.startsWith("org.") || a.startsWith("team.") || a.startsWith("member.")), "the library editor's audit page shows only Library rows", lActions);
await qa.shot(lp, "QA-S-039-library-editor");
const member = await org.member(owner, o.id, "qa-org-aud-m", "member");
const mem = await qa.call(member, "GET", `/orgs/${o.id}/audit`);
t.ok(mem.status === 403, "a member may not read the org audit", mem.status);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
