// EXP area note: the change report's Excel (changes_xlsx) against the API's diff (saved version A vs. a later run
// with a quantity edit, a text edit, an exclusion and a new manual line). Reported with QA-S-140 (exports agree
// with the screen). Org qa-exp-chg (Team). Run: node docs/review/qa/scripts/QA-S-14x-change-report.mjs
import * as qa from "./lib/qa.mjs";
import * as x from "./QA-S-14x-exp-lib.mjs";

const t = qa.checks("QA-S-140 change report");
const near = (a, b) => (a ?? null) === (b ?? null) || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b)));
const f = await x.fixture({ area: "qa-exp-chg", orgName: "QA Exp Change Firm", people: false, saveA: true, laterRun: false });
const { lead, boqId, savedA } = f;
let boq = await x.boqOf(lead, boqId);
const aRun = savedA.frozen?.runId ?? savedA.currentRun?.id;
const lines = (await x.linesOf(lead, aRun)).items.filter((l) => !l.excluded && l.source === "measured" && typeof l.quantity === "number" && l.key !== f.editedKey);
await qa.must(lead, "POST", `/boqs/${boqId}/overrides/batch`, {
  overrides: [
    { lineKey: lines[0].key, quantity: lines[0].quantity + 10, reason: "QA change report" },
    { lineKey: lines[1].key, description: "QA changed text" },
    { lineKey: lines[2].key, excluded: true, reason: "QA change report" },
  ],
  manualItems: [{ item: { id: `qa-chg-${qa.RUN}`, kind: "other", description: "QA added line", unit: "nr", quantity: 3 } }],
});
const run = await x.generate(lead, boq.currentRevision.id);
const cmp = await qa.call(lead, "POST", `/runs/${run.id}/compare`, { againstRunId: aRun });
let diffId = cmp.status === 200 ? cmp.body.id : (await x.job(lead, cmp.body.id)).output?.diffId;
const diff = await qa.must(lead, "GET", `/diffs/${diffId}`);
const items = [];
for (let cursor; ;) { const p = await qa.must(lead, "GET", `/diffs/${diffId}/lines?limit=500${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`); items.push(...p.items); cursor = p.nextCursor; if (!cursor) break; }
t.ok(items.length >= 4, "the diff lists the changes made", items.map((i) => `${i.change} ${i.lineKey.slice(0, 30)}`));
const started = await qa.must(lead, "POST", `/diffs/${diffId}/export`);
const job = await x.job(lead, started.id);
const meta = await qa.must(lead, "GET", `/exports/${job.output.exportId}`);
t.ok(meta.kind === "changes_xlsx", "the change report is a changes_xlsx export", meta.kind);
const d = await x.downloadExport(lead, job.output.exportId, "changes.xlsx");
const w = x.readXlsx(d.file);
const sheet = w.sheets.find((s) => s.title === "Lines");
const head = sheet.rows[0];
const col = (n) => head.indexOf(n);
const rows = sheet.rows.slice(1).filter((r) => r[col("Line key")]);
const bad = [];
for (const i of items) {
  const r = rows.find((rr) => rr[col("Line key")] === i.lineKey);
  if (!r) { bad.push({ key: i.lineKey, what: "missing" }); continue; }
  if (r[col("Change")] !== i.change) bad.push({ key: i.lineKey, change: r[col("Change")], api: i.change });
  if (!near(r[col("Before")], i.before?.quantity)) bad.push({ key: i.lineKey, before: r[col("Before")], api: i.before?.quantity });
  if (!near(r[col("After")], i.after?.quantity)) bad.push({ key: i.lineKey, after: r[col("After")], api: i.after?.quantity });
  if (!near(r[col("Delta")], i.delta)) bad.push({ key: i.lineKey, delta: r[col("Delta")], api: i.delta });
  if ((r[col("Unit")] ?? null) !== (i.after?.unit ?? i.before?.unit ?? null)) bad.push({ key: i.lineKey, unit: r[col("Unit")], api: i.after?.unit ?? i.before?.unit });
}
t.ok(bad.length === 0 && rows.length === items.length, "every change in the Excel equals the API's (change, before, after, delta, unit)", { bad: bad.slice(0, 6), excel: rows.length, api: items.length });
const summary = Object.fromEntries(w.sheets.find((s) => s.title === "Summary").rows.filter((r) => r[0]).map((r) => [r[0], r[1]]));
const counts = { added: items.filter((i) => i.change === "added").length, removed: items.filter((i) => i.change === "removed").length, changed: items.filter((i) => i.change === "changed").length };
t.ok(summary["Lines added"] === counts.added && summary["Lines removed"] === counts.removed && summary["Lines changed"] === counts.changed, "the Summary's counts equal the diff's lines", { summary: [summary["Lines added"], summary["Lines removed"], summary["Lines changed"]], api: counts, diff: diff.summary ?? diff.counts });
const excludedRow = rows.find((r) => r[col("Line key")] === lines[2].key);
t.ok(excludedRow && (excludedRow[col("Change")] === "removed" || /exclu/i.test(JSON.stringify(excludedRow))), "the excluded line reads as removed or excluded", excludedRow);
const textRow = rows.find((r) => r[col("Line key")] === lines[1].key);
t.ok(textRow && textRow[col("Description")] === "QA changed text", "the text change is in the report", textRow?.[col("Description")]);
await qa.evidence("QA-S-14x-change-report", { items: items.length, summary, bad });
process.exit(t.done() === "fail" ? 1 : 0);
