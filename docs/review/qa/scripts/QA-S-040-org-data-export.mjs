// QA-S-040 · Org data export: one at a time, the zip's contents, allowed while suspended, expiry after 7 days.
// The expiry step moves org_data_exports.expires_at into the past and waits for the hourly retention task
// (Maintenance.expiredOrgDataExports, BOQLET_RETENTION_POLL_MS) up to QA_EXPORT_WAIT_MIN minutes (default 75).
import { spawnSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-040");
const waitMin = Number(process.env.QA_EXPORT_WAIT_MIN ?? 75);
const { owner, org: o } = await org.orgOn("qa-org-dx", "team");
const admin = await org.member(owner, o.id, "qa-org-dx-admin", "admin");
const plain = await org.member(owner, o.id, "qa-org-dx-member", "member");
const project = await qa.createProject(owner, o.id, "P-export");
const { model, version } = await org.modelWith(owner, project.id, "S01");
const boq = await qa.createBoq(owner, project.id, "Export BoQ", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });

// 1. Start from the UI, then a second through the API while it runs.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await org.open(ctx, `/${o.slug}/settings/general`);
await page.getByTestId("org-data-export-start").click();
const second = await qa.call(owner, "POST", `/orgs/${o.id}/data-exports`);
t.ok(second.status === 409 && second.body?.code === "export_running", "a second export while one runs answers 409 export_running", { status: second.status, code: second.body?.code });
await page.getByTestId("org-data-export-succeeded").first().waitFor({ timeout: 180_000 });
await qa.shot(page, "QA-S-040-export-ready");
t.ok(org.problems(ctx).length === 0, "no console errors or failed requests on settings › general", org.problems(ctx));
await browser.close();

const list = await qa.must(owner, "GET", `/orgs/${o.id}/data-exports`);
const first = list[0];
t.ok(first?.status === "succeeded" && first.files > 0 && first.sizeBytes > 0, "the export succeeded with files", { status: first?.status, files: first?.files });
const days = (new Date(first.expiresAt) - new Date(first.finishedAt)) / 86_400_000;
t.ok(Math.abs(days - 7) < 0.01, "kept 7 days", days);
t.ok(org.auditActions(o.id).includes("org.data_export_started"), "audited org.data_export_started");

// 2. The admin downloads it; the member may not export.
const dl = await qa.call(admin, "GET", `/orgs/${o.id}/data-exports/${first.id}/download`);
t.ok(dl.status === 200 && dl.body?.url, "the admin gets a download URL", dl.status);
const zipRes = await fetch(dl.body.url);
const bytes = new Uint8Array(await zipRes.arrayBuffer());
const dir = await mkdtemp(path.join(os.tmpdir(), "qa-040-"));
const zipPath = path.join(dir, "export.zip");
await writeFile(zipPath, bytes);
const py = path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe");
const names = spawnSync(py, ["-I", "-c", "import sys,zipfile;print('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))", zipPath], { encoding: "utf8" }).stdout.split(/\r?\n/).filter(Boolean);
t.ok(names.length === first.files, "the zip holds as many files as the row says", { names: names.length, files: first.files });
const top = [...new Set(names.map((n) => n.split("/")[0]))];
t.ok(names.some((n) => /\.ifc$/i.test(n)), "the zip holds the model file");
t.ok(names.some((n) => /audit/i.test(n)), "the zip holds the audit");
t.ok(names.some((n) => n.includes(project.id) || /project/i.test(n)), "the zip holds the project");
t.ok(names.some((n) => n.includes(boq.id) || /boq/i.test(n)), "the zip holds the BoQ");
await qa.evidence("QA-S-040-zip", { top, names: names.slice(0, 80), count: names.length });
const denied = await qa.call(plain, "POST", `/orgs/${o.id}/data-exports`);
t.ok(denied.status === 403, "a member may not start an export", denied.status);
const deniedList = await qa.call(plain, "GET", `/orgs/${o.id}/data-exports`);
t.ok(deniedList.status === 403, "a member may not list exports", deniedList.status);

// 3. Suspended: still allowed (exit planning, review D-48).
const sus = await qa.adminCall("PATCH", `/admin/orgs/${o.id}`, { status: "suspended", reason: "QA-S-040" });
t.ok(sus.status === 200, "the platform admin suspends the org", sus.status);
const whileSuspended = await qa.call(owner, "POST", `/orgs/${o.id}/data-exports`);
t.ok(whileSuspended.status === 202, "an export starts while suspended", { status: whileSuspended.status, body: whileSuspended.body?.code });
let third;
for (let i = 0; i < 120; i++) {
  third = await qa.must(owner, "GET", `/orgs/${o.id}/data-exports/${whileSuspended.body?.id}`);
  if (!["queued", "running"].includes(third.status)) break;
  await qa.sleep(1500);
}
t.ok(third?.status === "succeeded", "the export of the suspended org succeeds", third?.status);
const dlSuspended = await qa.call(owner, "GET", `/orgs/${o.id}/data-exports/${third.id}/download`);
t.ok(dlSuspended.status === 200, "and downloads while suspended", dlSuspended.status);
await qa.adminCall("PATCH", `/admin/orgs/${o.id}`, { status: "active", reason: "QA-S-040 done" });

// 4. Expiry: move the first export's expires_at back and wait for the retention task.
const key = qa.sql(`SELECT storage_key FROM org_data_exports WHERE id = ${qa.quote(first.id)}`);
qa.sql(`UPDATE org_data_exports SET expires_at = now() - interval '1 minute' WHERE id = ${qa.quote(first.id)}`);
const early = await qa.call(owner, "GET", `/orgs/${o.id}/data-exports/${first.id}/download`);
t.ok(early.status >= 400, "a past expires_at refuses the download before the task runs", { status: early.status, code: early.body?.code });
console.log(`waiting up to ${waitMin} min for the retention task to expire export ${first.id}`);
const until = Date.now() + waitMin * 60_000;
let row;
while (Date.now() < until) {
  row = await qa.must(owner, "GET", `/orgs/${o.id}/data-exports/${first.id}`);
  if (row.status === "expired") break;
  await qa.sleep(30_000);
}
t.ok(row.status === "expired", "the export reads expired", row.status);
t.ok(qa.sql(`SELECT coalesce(storage_key, 'null') FROM org_data_exports WHERE id = ${qa.quote(first.id)}`) === "null", "its storage key is cleared", key);
const late = await qa.call(owner, "GET", `/orgs/${o.id}/data-exports/${first.id}/download`);
t.ok(late.status >= 400, "its download is refused", { status: late.status, code: late.body?.code });
const old = await fetch(dl.body.url);
t.ok(old.status >= 400, "the old signed URL no longer serves the file", old.status);
process.exit(t.done() === "pass" ? 0 : 1);
