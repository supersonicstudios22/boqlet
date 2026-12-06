// QA-S-167 · Usage page and CSV (S24, review D-22): minutes are processing time (durationMs; queue time, export and
// diff not counted); per member minutes, runs, line edits, saved versions; the sample's jobs at zero; CSV = page.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { invitationToken, open, problems } from "./QA-S-ORG-lib.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-167");
const q = qa.quote;
const owner = await qa.person("qa-plan-use-owner", "QA Usage Owner");
const org = await qa.createOrg(owner, `QA Plan Usage ${qa.RUN}`, "qa-plan-team");
await qa.setPlan(org.id, "team");
await qa.finishSetup(owner, org.id);
// The sample's parse is kept (BR-62: its jobs record zero minutes).
const project = await qa.createProject(owner, org.id, "Usage project");
const joinAs = async (prefix, role, projects) => {
  const p = await qa.person(prefix, prefix);
  const inv = await qa.must(owner, "POST", `/orgs/${org.id}/invitations`, { email: p.email, role, ...(projects ? { projects } : {}) });
  await qa.must(p, "POST", `/invitations/${invitationToken(inv.id)}/accept`);
  return p;
};
const admin = await joinAs("qa-plan-use-admin", "admin");
const lead = await joinAs("qa-plan-use-lead", "member", [{ projectId: project.id, role: "lead" }]);
const est = await joinAs("qa-plan-use-est", "member", [{ projectId: project.id, role: "estimator" }]);

// Member 1 (estimator): a parse, a run, an export, two line edits. Member 2 (lead): a run, a line edit, a saved version, a preview.
const { model, version } = await run.modelWith(est, project.id, "S01", "Wall", "architecture", await run.freshCopy("S01"));
const boq = await qa.createBoq(est, project.id, "Usage BoQ", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
const r1 = await run.generateAndWait(est, boq.currentRevision.id);
const lines = await qa.allLines(est, r1.id);
await qa.must(est, "POST", `/runs/${r1.id}/exports`, { format: "xlsx" });
for (const l of lines.slice(0, 2)) await qa.call(est, "POST", `/boqs/${boq.id}/overrides`, { lineKey: l.key, quantity: 12.5, reason: "QA usage" });
if (lines[2]) await qa.call(lead, "POST", `/boqs/${boq.id}/overrides`, { lineKey: lines[2].key, quantity: 3, reason: "QA usage lead" });
// Edits are pending until generated again (the save needs the current adjustments in the run).
const r2 = await run.generateAndWait(lead, boq.currentRevision.id);
// Line edits re-apply in the background (the working version is briefly not ready): retry the save for a minute.
let issue;
for (let i = 0; i < 60; i++) {
  issue = await qa.call(lead, "POST", `/revisions/${boq.currentRevision.id}/issue`, { label: "A", notModelledConfirmed: true });
  if (!(issue.status === 409 && issue.body?.code === "not_ready")) break;
  await qa.sleep(1000);
}
t.ok(issue.status === 200, "the lead saves a version", { status: issue.status, code: issue.body?.code });
const rules = await qa.must(lead, "GET", `/orgs/${org.id}/presets?kind=rule_set`);
const rs = (rules.items ?? rules).find((p) => p.latestPublishedVersion?.id);
const prev = await qa.call(lead, "POST", `/presets/${rs.id}/preview`, { draft: false, presetVersionId: rs.latestPublishedVersion.id, modelVersionIds: [version.id] });
if (prev.status === 202) for (let i = 0; i < 900; i++) { const j = (await qa.call(lead, "GET", `/jobs/${prev.body.id}`)).body; if (!["queued", "running"].includes(j?.status)) break; await qa.sleep(1000); }
// Wait for the sample's parse to finish (or give up after 20 minutes: other agents share the engine).
for (let i = 0; i < 240; i++) { if (qa.sql(`SELECT count(*) FROM jobs j JOIN projects p ON p.id = j.project_id WHERE j.org_id = ${q(org.id)} AND p.sample AND j.status IN ('queued','running')`) === "0") break; await qa.sleep(5000); }
await qa.sleep(3000);

// 3. The database: the month's sum, per kind, the sample at zero, queue time excluded.
const month = new Date().toISOString().slice(0, 7);
const sumMs = Number(qa.sql(`SELECT coalesce(sum(duration_ms),0) FROM usage_events WHERE org_id = ${q(org.id)} AND to_char(at AT TIME ZONE 'UTC','YYYY-MM') = ${q(month)}`));
const kinds = qa.rows(`SELECT kind, count(*), sum(duration_ms) FROM usage_events WHERE org_id = ${q(org.id)} GROUP BY kind ORDER BY kind`);
const sample = qa.rows(`SELECT u.kind, u.duration_ms FROM usage_events u JOIN projects p ON p.id = u.project_id WHERE u.org_id = ${q(org.id)} AND p.sample`);
const queue = qa.rows(`SELECT u.duration_ms, (extract(epoch FROM (j.finished_at - j.created_at)) * 1000)::bigint, j.processing_ms FROM usage_events u JOIN jobs j ON j.id = u.job_id WHERE u.org_id = ${q(org.id)} AND NOT EXISTS (SELECT 1 FROM projects p WHERE p.id = u.project_id AND p.sample)`);
t.ok(kinds.every(([k]) => ["parse", "run", "preview"].includes(k)) && kinds.some(([k]) => k === "parse") && kinds.some(([k]) => k === "run"), "usage events only for parse, run and preview (export not counted)", kinds);
t.ok(sample.length > 0 && sample.every(([, ms]) => ms === "0"), "the sample's jobs are recorded at zero minutes", sample);
t.ok(queue.every(([dur, wall]) => Number(dur) <= Number(wall)), "each duration is at most the job's wall time (queue time excluded)", queue.slice(0, 5));

// 1. The page: this month, then last month.
const usage = await qa.must(owner, "GET", `/orgs/${org.id}/usage`);
t.ok(Math.abs(usage.processingMinutes - sumMs / 60_000) < 0.01, "the page's minutes = sum(duration_ms) / 60,000", { api: usage.processingMinutes, sql: sumMs / 60_000 });
const byMember = Object.fromEntries(usage.byMember.map((m) => [m.userId, m]));
const estRow = byMember[est.id], leadRow = byMember[lead.id];
t.ok(estRow && estRow.runs === 1 && estRow.edits === 2 && estRow.savedVersions === 0 && estRow.minutes > 0, "estimator: 1 run, 2 edits, minutes of the parse and run", estRow);
t.ok(leadRow && leadRow.runs === 1 && leadRow.edits === (lines[2] ? 1 : 0) && leadRow.savedVersions === 1 && leadRow.minutes > 0, "lead: 1 run, 1 edit, 1 saved version, minutes of the run and preview", leadRow);
t.ok(byMember[admin.id] && byMember[admin.id].minutes === 0, "members with nothing are listed at zero", byMember[admin.id]);
const perMemberMin = usage.byMember.reduce((a, m) => a + m.minutes, 0);
t.ok(Math.abs(perMemberMin - usage.processingMinutes) < 0.02, "the members' minutes add up to the month's", { perMemberMin, total: usage.processingMinutes });
// Last month: move the preview's event into last month.
const lastMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 15)).toISOString().slice(0, 7);
const previewEvent = qa.sql(`SELECT id FROM usage_events WHERE org_id = ${q(org.id)} AND kind = 'preview' LIMIT 1`);
if (previewEvent) qa.sql(`UPDATE usage_events SET at = ${q(`${lastMonth}-15T12:00:00Z`)} WHERE id = ${q(previewEvent)}`);
const last = await qa.must(owner, "GET", `/orgs/${org.id}/usage?month=${lastMonth}`);
const lastSql = Number(qa.sql(`SELECT coalesce(sum(duration_ms),0) FROM usage_events WHERE org_id = ${q(org.id)} AND to_char(at AT TIME ZONE 'UTC','YYYY-MM') = ${q(lastMonth)}`)) / 60_000;
t.ok(previewEvent && Math.abs(last.processingMinutes - lastSql) < 0.01 && last.month === lastMonth, "last month shows the event moved there", { api: last.processingMinutes, sql: lastSql, previewEvent: !!previewEvent });
const hist = usage.history ?? [];
t.ok(hist.length === 12 && hist[hist.length - 1].month === month, "the last 12 months' history ends with this month", hist.map((h) => h.month).slice(-2));
const bad = await qa.call(owner, "GET", `/orgs/${org.id}/usage?month=2026-13`);
t.ok(bad.status === 400, "a month 2026-13: 400", bad.status);

// 2. CSV = page
const csvRes = await fetch(`${qa.API}/orgs/${org.id}/usage.csv?month=${month}`, { headers: { Cookie: owner.cookie, Origin: qa.APP } });
const csv = await csvRes.text();
const now = await qa.must(owner, "GET", `/orgs/${org.id}/usage`);
const rowsCsv = csv.trim().split(/\r?\n/);
await qa.evidence("QA-S-167-csv", { header: rowsCsv[0], rows: rowsCsv.length - 1, sample: rowsCsv.slice(1, 3).map((r) => r.replace(/qa\+[^,;]+/g, "<email>")) });
t.ok(csvRes.status === 200 && /text\/csv/.test(csvRes.headers.get("content-type") ?? ""), "the CSV downloads", { status: csvRes.status, type: csvRes.headers.get("content-type") });
t.ok(rowsCsv.length - 1 === now.byMember.length, "one CSV row per member on the page", { csv: rowsCsv.length - 1, page: now.byMember.length });
const estCsv = rowsCsv.find((r) => r.includes(est.email)) ?? "";
const estNow = now.byMember.find((m) => m.userId === est.id);
t.ok(estCsv.includes(String(estNow.runs)) && estCsv.includes(String(estNow.edits)), "the estimator's CSV row carries the page's numbers", { estCsv: estCsv.replace(/qa\+[^,;]+/, "<email>"), estNow });
const adminCsv = await qa.call(admin, "GET", `/orgs/${org.id}/usage.csv?month=${month}`);
const memberCsv = await qa.call(est, "GET", `/orgs/${org.id}/usage.csv?month=${month}`);
const memberUsage = await qa.call(est, "GET", `/orgs/${org.id}/usage`);
t.ok(adminCsv.status === 200 && memberCsv.status === 403 && memberUsage.status === 403, "admin may download; a member gets 403 for page and CSV", { admin: adminCsv.status, member: memberCsv.status, page: memberUsage.status });

// UI
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, admin);
const page = await open(ctx, `/${org.slug}/settings/usage`);
await page.getByTestId("usage-settings").waitFor({ timeout: 15_000 });
const minutesText = (await page.getByTestId("usage-minutes").innerText()).replace(/\s+/g, " ");
const memberRows = await page.getByTestId("usage-member").count();
t.ok(memberRows === now.byMember.length, "the page lists one row per member", { memberRows, api: now.byMember.length });
await qa.shot(page, "QA-S-167-usage", { fullPage: true });
await page.getByTestId("usage-month").selectOption(lastMonth);
await page.waitForTimeout(1500);
t.ok((await page.getByTestId("usage-settings").getAttribute("data-month")) === lastMonth, "picking last month shows it", await page.getByTestId("usage-settings").getAttribute("data-month"));
await page.getByTestId("usage-month").selectOption(month);
await page.waitForTimeout(1000);
const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15_000 }).catch(() => null), page.getByTestId("usage-csv").click()]);
t.ok(dl && dl.suggestedFilename() === `usage-${month}.csv`, "the CSV button downloads usage-<month>.csv", dl?.suggestedFilename());
t.ok(problems(ctx).length === 0, "no console errors", problems(ctx));
await browser.close();
await qa.evidence("QA-S-167", { month, sumMs, kinds, sample, minutesText, usage: { processingMinutes: now.processingMinutes, byKind: now.byKind, members: now.byMember.map((m) => ({ minutes: m.minutes, runs: m.runs, edits: m.edits, savedVersions: m.savedVersions })) } });
process.exit(t.done() === "pass" ? 0 : 1);
