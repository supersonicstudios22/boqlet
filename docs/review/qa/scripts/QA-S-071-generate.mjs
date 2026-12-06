// QA-S-071 · Generate: queued → running → complete (estimator; UI Playwright + API). S05 (Duplex) with the default
// rule set (as modelled) and ACME codes: lines against the engine baseline S05-default and the Duplex hand BoQ.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-071");
const py = path.join(qa.ROOT, "engine", ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const hand = JSON.parse(spawnSync(py, ["-c", "import sys,json; sys.path.insert(0,'tests'); import test_duplex as t; print(json.dumps({'hand': t.HAND_BOQ, 'counts': t.COUNTS}))"], { cwd: path.join(qa.ROOT, "engine"), encoding: "utf8" }).stdout);
const baseline = JSON.parse(await readFile(path.join(qa.ROOT, "docs/review/baseline/engine/S05-default/lines.json"), "utf8"));

const { org, project, people } = await run.runOrg("s071", ["est"]);
const { est } = people;
const { model, version } = await run.modelWith(est, project.id, "S05", "Duplex");
const acme = await run.presetVersionId(est, org.id, "classification", "acme-cost-codes");
const asModelled = await run.presetVersionId(est, org.id, "rule_set", "as-modelled");
const boq = await qa.createBoq(est, project.id, "Tender A", { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }], classificationVersionIds: [acme] });
t.ok(boq.currentRevision.inputs.ruleSetVersionId === asModelled, "the project default rule set is \"As modelled\"");

// SSE: the job's progress and finish reach the browser's event stream.
const events = [];
const sse = new AbortController();
(async () => {
  try {
    const res = await fetch(`${qa.API}/events`, { headers: { Cookie: est.cookie, Origin: qa.APP, Accept: "text/event-stream" }, signal: sse.signal });
    const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
    for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value); let i; while ((i = buf.indexOf("\n\n")) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /^event: ?(.*)$/m.exec(block)?.[1]; const data = /^data: ?(.*)$/m.exec(block)?.[1]; if (ev) events.push({ ev, data: data?.slice(0, 400) }); } }
  } catch { /* aborted */ }
})();

const browser = await chromium.launch();
try {
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const base = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}`;
  await page.goto(base);
  await page.getByTestId("generate").waitFor();
  t.ok((await page.getByTestId("run-state").textContent()).includes("Not generated yet"), "before the first run the header says \"Not generated yet\"");
  t.ok(await page.getByTestId("sheet-empty").count() === 1, "before the first run the sheet offers Generate");

  // 1. Generate (UI) and watch the states through the API and the page.
  const seen = [];
  let runId;
  const startedAt = Date.now();
  await page.getByTestId("generate").click();
  for (let i = 0; i < 200 && !runId; i++) { runId = (await qa.must(est, "GET", `/revisions/${boq.currentRevision.id}/runs`))[0]?.id; if (!runId) await qa.sleep(50); }
  const emptySeen = [];
  let skeleton = false, emptyWhileActive = false, cancelShown = false, activeState = false, shotTaken = false;
  for (;;) {
    const r = (await qa.call(est, "GET", `/runs/${runId}`)).body;
    if (seen.at(-1) !== r.status) seen.push(r.status);
    if (["queued", "running"].includes(r.status)) {
      if (await page.getByTestId("sheet-skeleton").count()) skeleton = true;
      if (await page.getByTestId("sheet-empty").count()) { emptyWhileActive = true; emptySeen.push({ ms: Date.now() - startedAt, header: await page.getByTestId("boq-header").getAttribute("data-state"), api: r.status }); }
      if (await page.getByTestId("cancel-run").count()) cancelShown = true;
      if ((await page.getByTestId("boq-header").getAttribute("data-state")) === "active") activeState = true;
      if (!shotTaken && skeleton) { await qa.shot(page, "QA-S-071-while-running"); shotTaken = true; }
    } else break;
    if (Date.now() - startedAt > 900_000) break;
    await qa.sleep(100);
  }
  const finished = await qa.waitRun(est, runId);
  t.ok(seen[0] === "queued" && seen.at(-1) === "complete", "the run goes queued → … → complete", seen);
  t.ok(seen.includes("running") || seen.length >= 2, "running was observed (or skipped between two polls of 100 ms)", seen);
  t.ok(skeleton, "while the run is in progress the sheet shows a skeleton (review C-05)");
  t.ok(!emptyWhileActive, "while the run is in progress the sheet never offers \"Generate the BoQ\"", emptySeen.slice(0, 5));
  t.ok(cancelShown && activeState, "while active the header shows progress and Cancel", { cancelShown, activeState });

  // 3. Header status line.
  await page.getByTestId("current-run").waitFor({ timeout: 30_000 });
  await page.locator('[data-testid="current-run"][data-status="complete"]').waitFor({ timeout: 30_000 });
  await page.getByTestId("sheet-skeleton").waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  await qa.shot(page, "QA-S-071-complete");
  const header = await page.getByTestId("boq-header").innerText();
  t.ok(await page.getByTestId("run-complete").count() === 1, "the status line says Complete", header.replace(/\s+/g, " ").slice(0, 200));
  t.ok((await page.getByTestId("run-line-count").innerText()).includes(String(finished.stats.lines)), "the header's line count is the run's", finished.stats.lines);
  const toConfirm = await page.getByTestId("run-to-confirm").count() ? await page.getByTestId("run-to-confirm").innerText() : "";
  t.ok(finished.stats.flaggedLines === 0 || toConfirm.includes(String(finished.stats.flaggedLines)), "what's left to check: the flagged lines are counted", toConfirm);
  const optional = await page.getByTestId("models-to-check").count() ? await page.getByTestId("models-to-check").innerText() : "";
  t.ok(finished.stats.questions === 0 || optional.length > 0, "the open non-blocking questions are named next to Complete", optional);
  t.ok(!/BoQ is complete|BoQ complete/i.test(header), "the header never claims the BoQ complete (BR-12)");

  // Lines against the engine baseline and the hand BoQ.
  const lines = await qa.allLines(est, runId);
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const diffs = [];
  for (const b of baseline) {
    const l = byKey.get(b.key);
    if (!l) { diffs.push({ key: b.key, missing: true }); continue; }
    const same = (b.quantity === null && l.quantity === null) || (b.quantity !== null && l.quantity !== null && Math.abs(b.quantity - l.quantity) <= 1e-6 + 1e-6 * Math.abs(b.quantity));
    if (!same || b.unit !== l.unit || (l.trace?.elements ?? []).length !== b.elements) diffs.push({ key: b.key, baseline: [b.quantity, b.unit, b.elements], stack: [l.quantity, l.unit, (l.trace?.elements ?? []).length] });
  }
  const extra = lines.filter((l) => !baseline.some((b) => b.key === l.key)).map((l) => l.key);
  t.ok(lines.length === baseline.length && diffs.length === 0 && extra.length === 0, "lines equal the S05-default baseline (key, quantity, unit, elements)", { lines: lines.length, baseline: baseline.length, diffs: diffs.slice(0, 5), extra: extra.slice(0, 5) });
  const handDiffs = [];
  for (const [rule, contains, expected, unit] of hand.hand) {
    const ls = lines.filter((l) => l.ruleId === rule && l.description.includes(contains));
    const q = ls.reduce((s, l) => s + (l.quantity ?? 0), 0);
    const tol = Math.max(Math.min(0.011, 0.005 * Math.abs(expected)), 2e-3 * Math.abs(expected));
    if (!ls.length || Math.abs(q - expected) > tol || !ls.every((l) => l.unit === unit)) handDiffs.push({ rule, contains, expected: +expected.toFixed(3), got: +q.toFixed(3), units: [...new Set(ls.map((l) => l.unit))] });
  }
  t.ok(handDiffs.length === 0, `every one of the ${hand.hand.length} Duplex hand-BoQ rows matches (HAND_BOQ)`, handDiffs);
  const countDiffs = hand.counts.map(([rule, contains, n]) => [rule, contains, n, lines.filter((l) => l.ruleId === rule && l.description.includes(contains)).reduce((s, l) => s + (l.quantity ?? 0), 0)]).filter((c) => c[2] !== c[3]);
  t.ok(countDiffs.length === 0, "door, window and stair counts match the hand BoQ", countDiffs);
  t.ok(lines.every((l) => l.codes?.["acme-cost-codes"]), "every line carries an ACME code");

  // Warnings, coverage, job, runs, log, usage, SSE.
  const warnings = await qa.must(est, "GET", `/runs/${runId}/warnings`);
  t.ok(warnings.length === finished.stats.warnings, "listWarnings matches the run's warning count", [warnings.length, finished.stats.warnings]);
  const coverage = await qa.call(est, "GET", `/runs/${runId}/coverage`);
  t.ok(coverage.status === 200, "getCoverage answers", JSON.stringify(coverage.body).slice(0, 200));
  const job = await qa.must(est, "GET", `/jobs/${finished.jobId}`);
  t.ok(job.status === "succeeded" && job.type === "run", "getJob: the run job succeeded", `${job.type} ${job.status}`);
  const runs = await qa.must(est, "GET", `/revisions/${boq.currentRevision.id}/runs`);
  t.ok(runs.length === 1 && runs[0].id === runId, "listRuns lists the one run");
  const current = (await qa.must(est, "GET", `/boqs/${boq.id}`)).currentRevision.currentRun?.id;
  t.ok(current === runId, "currentRunId is the new run");
  const usage = qa.sql(`SELECT kind || ':' || outcome FROM usage_events WHERE job_id = ${qa.quote(finished.jobId)}`);
  t.ok(/^run:/.test(usage), "a usage event of kind run is recorded", usage);
  const all = await qa.must(est, "GET", `/runs/${runId}/log?limit=500`);
  const warn = await qa.must(est, "GET", `/runs/${runId}/log?level=warning&limit=500`);
  const items = all.items ?? [], witems = warn.items ?? [];
  t.ok(items.length > 0 && witems.every((e) => e.level === "warning") && witems.length < items.length, "listLog filters by level", { all: items.length, warning: witems.length });
  await page.goto(`${base}?tab=log`);
  await page.getByTestId("log-tab").waitFor();
  await page.getByTestId("log-entry").first().waitFor({ timeout: 15_000 });
  const n0 = await page.getByTestId("log-entry").count();
  await page.getByTestId("log-level").selectOption("warning");
  await qa.sleep(1500);
  const n1 = await page.getByTestId("log-entry").count();
  t.ok(n0 > 0 && n1 < n0, "the Log tab filters by level", { all: n0, warning: n1 });
  await qa.shot(page, "QA-S-071-log");
  await qa.sleep(1000);
  sse.abort();
  const jobEvents = events.filter((e) => e.data?.includes(finished.jobId));
  t.ok(jobEvents.some((e) => e.ev === "job.finished") , "the event stream carries the job's finish", [...new Set(jobEvents.map((e) => e.ev))]);
  t.ok(ctx.qa.problems().length === 0, "no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));
  await qa.evidence("QA-S-071", { states: seen, emptySeen, stats: finished.stats, durationS: (Date.parse(finished.finishedAt) - Date.parse(finished.createdAt)) / 1000, diffs, handDiffs, usage, eventKinds: [...new Set(jobEvents.map((e) => e.ev))] });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  sse.abort();
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
