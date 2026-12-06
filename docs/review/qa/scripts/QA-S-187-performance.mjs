// QA-S-187 · Performance on the quiet local stack, against docs/architecture/nfr.md:
// 1. S10 (65 MB): parse (a fresh copy, no reuse), run, the sheet's first row. 2. A Duplex run inflated to 25,000
// lines (server-grouped): first rows, a group's tick, a search, a group's lines, the change report's first lines;
// the API's reads behind them. QA_ONLY=s10 or 25k runs one part. Medians of 3 where repeated.
import * as qa from "./lib/qa.mjs";
import { robFixture, boqWithRun, boqUrl, freshCopy, until, finish } from "./QA-S-ROB-lib.mjs";
import { inflateRun } from "./QA-S-sheet-fixture.mjs";
import { pw } from "./QA-S-LIB-common.mjs";

const only = process.env.QA_ONLY;
const t = qa.checks("QA-S-187");
const f = await robFixture({ reuse: true });
const who = f.lead;
const ev = {};
const { chromium } = pw();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const jobTimes = (id) => { const [w, d, s] = qa.rows(`SELECT extract(epoch FROM started_at - created_at)::numeric(10,1), extract(epoch FROM finished_at - started_at)::numeric(10,1), status FROM jobs WHERE id = ${qa.quote(id)}`)[0]; return { waitS: Number(w), workS: Number(d), status: s }; };
async function openTimed(page, url, firstSel) {
  const started = Date.now();
  await page.goto(url, { waitUntil: "commit" });
  await page.locator(firstSel).first().waitFor({ timeout: 300_000 });
  return Date.now() - started;
}
async function timed(fn) { const s = Date.now(); const r = await fn(); return [Date.now() - s, r]; }
const apiMs = async (route, n = 5) => { const out = []; let last; for (let i = 0; i < n; i++) { const [ms, r] = await timed(() => qa.call(who, "GET", route)); out.push(ms); last = r; } return { median: median(out), all: out, status: last.status, bytes: JSON.stringify(last.body ?? "").length }; };

// ───────────────────────────── 1. S10 ─────────────────────────────
if (only !== "25k") {
  const file = await freshCopy("S10", `perf-${qa.RUN}`);
  const model = await qa.createModel(who, f.project.id, `S10 perf ${qa.RUN}`);
  const [uploadMs, up] = await timed(() => qa.uploadVersion(who, model.id, file, "S10-perf.ifc"));
  const [parseWallMs, version] = await timed(() => qa.waitVersion(who, up.version.id, 3_600_000));
  const parseJob = qa.sql(`SELECT parse_job_id FROM model_versions WHERE id = ${qa.quote(up.version.id)}`);
  ev.s10 = { uploadMs, parseWallMs, parse: jobTimes(parseJob), status: version.status, elements: version.summary?.elementCount ?? version.summary?.elements ?? null, sizeMb: Math.round(version.sizeBytes / 1e6) };
  t.ok(version.status === "ready", "S10 parses to ready", ev.s10);
  t.ok(ev.s10.parse.workS <= 300, "S10's parse is within the medium budget (≤ 5 min; nfr.md Model processing)", ev.s10.parse);
  t.ok(ev.s10.parse.waitS <= 10, "S10's parse starts within 10 s on the quiet queue", ev.s10.parse.waitS);
  if (version.status === "ready") {
    const runs = [];
    let boq, run;
    for (let i = 0; i < 3; i++) {
      const b = await qa.createBoq(who, f.project.id, `S10 perf ${i} ${qa.RUN}`, { models: [{ modelId: model.id, modelVersionId: version.id, discipline: "architecture" }] });
      const [wallMs, r] = await timed(async () => qa.waitRun(who, (await qa.generateRun(who, b.currentRevision.id)).run.id, 1_800_000));
      const jobId = qa.sql(`SELECT job_id FROM runs WHERE id = ${qa.quote(r.id)}`);
      runs.push({ wallMs, ...jobTimes(jobId), status: r.status, lines: r.stats?.lines });
      boq = b; run = r;
    }
    ev.s10.runs = runs;
    ev.s10.runMedianS = median(runs.map((r) => r.workS));
    t.ok(runs.every((r) => ["complete", "needs_input"].includes(r.status)), "S10's runs finish", runs.map((r) => r.status));
    t.ok(median(runs.map((r) => r.wallMs)) <= 60_000, "S10's run (cached parse) is within 60 s, Generate to finished (median of 3)", runs.map((r) => r.wallMs));
    const page = await ctx.newPage();
    const first = [];
    for (let i = 0; i < 4; i++) first.push(await openTimed(page, boqUrl(f, boq), "[data-testid=sheet-line], [data-testid=sheet-group]"));
    ev.s10.sheetFirstRowMs = { firstOpen: first[0], next: first.slice(1), median: median(first.slice(1)) };
    ev.s10.linesRead = await apiMs(`/runs/${run.id}/lines?limit=20000`, 3);
    t.ok(median(first.slice(1)) <= 2000, `S10's sheet (${run.stats?.lines} lines) shows its first row within 2 s (median of 3 warm opens)`, ev.s10.sheetFirstRowMs);
    await qa.shot(page, "QA-S-187-s10-sheet");
    await page.close();
  }
}

// ───────────────────────────── 2. 25,000 lines ─────────────────────────────
if (only !== "s10") {
  const b = await boqWithRun(f, f, `Perf 25k ${qa.RUN}`);
  t.ok((await inflateRun(b.run.id, 25_000)) === 25_000, "a Duplex run inflated to 25,000 lines (as the e2e harness does)");
  const page = await ctx.newPage();
  const url = boqUrl(f, b.boq);
  const firstOpen = await openTimed(page, url, "[data-testid=sheet-group]");
  const opens = [];
  for (let i = 0; i < 3; i++) opens.push(await openTimed(page, url, "[data-testid=sheet-group]"));
  const big = { firstOpenWithIndexingMs: firstOpen, firstRowsMs: opens };
  ev.big = big;
  t.ok(Number(await page.getByTestId("large-sheet").getAttribute("data-total")) === 25_000, "the sheet opens server-grouped with 25,000 lines");
  t.ok(median(opens) <= 2000, "25,000 lines: first rows (the collapsed groups) within 2 s (B-19; median of 3)", opens);
  // a group's tick → bulk bar
  const ticks = [];
  for (let i = 0; i < 3; i++) {
    const g = page.getByTestId("sheet-group").nth(1 + i);
    const s = Date.now();
    await g.getByTestId("group-check").check();
    await page.getByTestId("sheet-bulk-bar").waitFor({ timeout: 60_000 });
    ticks.push(Date.now() - s);
    await g.getByTestId("group-check").uncheck();
    await page.getByTestId("sheet-bulk-bar").waitFor({ state: "detached", timeout: 30_000 }).catch(() => {});
  }
  big.tickMs = ticks;
  t.ok(median(ticks) <= 2000, "25,000 lines: a group ticked to its bulk bar within 2 s", ticks);
  // a group's first lines
  const groupOpens = [];
  for (let i = 0; i < 3; i++) {
    const g = page.getByTestId("sheet-group").nth(i);
    const before = await page.getByTestId("sheet-line").count();
    const s = Date.now();
    await g.getByTestId("sheet-group-toggle").click();
    await until(async () => (await page.getByTestId("sheet-line").count()) > before, "the group's lines", 60_000, 30);
    groupOpens.push(Date.now() - s);
    await g.getByTestId("sheet-group-toggle").click();
    await qa.sleep(300);
  }
  big.groupLinesMs = groupOpens;
  t.ok(median(groupOpens) <= 2000, "25,000 lines: a group's first lines within 2 s", groupOpens);
  // a search (the shared filter)
  const searches = [];
  for (const word of ["Bearing Footing", "Basic Wall", "Floor"]) {
    const s = Date.now();
    await page.getByTestId("sheet-search").fill(word);
    const done = await page.getByTestId("filtered-count").waitFor({ timeout: 60_000 }).then(() => true, () => false);
    await page.getByTestId("sheet-group").first().waitFor({ timeout: 60_000 }).catch(() => {});
    searches.push({ word, ms: Date.now() - s, shown: (await page.getByTestId("filtered-count").innerText().catch(() => "")).replace(/s+/g, " "), done });
    await page.getByTestId("sheet-search").fill("");
    await page.getByTestId("filtered-count").waitFor({ state: "detached", timeout: 60_000 }).catch(() => {});
  }
  big.searchMs = searches;
  t.ok(searches.every((s) => s.done) && median(searches.map((s) => s.ms)) <= 2000, "25,000 lines: a search's groups and total within 2 s", searches);
  await qa.shot(page, "QA-S-187-25k-groups");
  // the API's reads behind the sheet
  big.api = {
    groups: await apiMs(`/runs/${b.run.id}/lines?groupBy=${encodeURIComponent("~rule")}&limit=1`).catch((e) => ({ error: e.message })),
    page500: await apiMs(`/runs/${b.run.id}/lines?limit=500`),
    keys: await apiMs(`/runs/${b.run.id}/lines/keys`),
    search: await apiMs(`/runs/${b.run.id}/lines?limit=500&q=${encodeURIComponent("Bearing Footing")}`),
  };
  t.ok(big.api.page500.status === 200 && big.api.page500.median <= 500, "25,000 lines: a 500-line page within 500 ms (nfr.md Lines page p95)", big.api.page500);
  t.ok(big.api.keys.status === 200 && big.api.keys.median <= 2000, "25,000 lines: /lines/keys within 2 s", big.api.keys);

  // the change report's first lines: version A saved on the 25,000-line run, then the working run regenerated (44 lines)
  const issue = await qa.call(who, "POST", `/revisions/${b.boq.currentRevision.id}/issue`, { label: "A", notModelledConfirmed: true });
  if (issue.status < 300) {
    const boq = await qa.must(who, "GET", `/boqs/${b.boq.id}`);
    const regen = await qa.waitRun(who, (await qa.generateRun(who, boq.currentRevision.id)).run.id);
    const [compareMs, cmp] = await timed(async () => {
      let r = await qa.call(who, "POST", `/runs/${regen.id}/compare`, { againstRunId: b.run.id });
      const jobId = r.body?.job?.id ?? r.body?.id;
      if (r.status === 202) { await until(async () => ["succeeded", "failed"].includes((await qa.call(who, "GET", `/jobs/${jobId}`)).body?.status), "the diff job", 600_000, 300); r = await qa.call(who, "POST", `/runs/${regen.id}/compare`, { againstRunId: b.run.id }); }
      return r;
    });
    big.diff = { compareMs, status: cmp.status, summary: cmp.body?.summary ?? cmp.body?.stats ?? null };
    if (cmp.status === 200) {
      big.diff.firstLines = await apiMs(`/diffs/${cmp.body.id}/lines?limit=100`);
      t.ok(big.diff.firstLines.status === 200 && big.diff.firstLines.median <= 2000, "25,000 lines: the change report's first lines (API) within 2 s", big.diff.firstLines);
      const p2 = await ctx.newPage();
      const reportOpens = [];
      for (let i = 0; i < 3; i++) reportOpens.push(await openTimed(p2, boqUrl(f, b.boq, `?tab=changes&from=${b.run.id}&to=${regen.id}`), "[data-testid=change-line]"));
      big.diff.pageToFirstLinesMs = reportOpens;
      t.ok(median(reportOpens) <= 2000, "25,000 lines: the Changes tab shows its first lines within 2 s (median of 3)", reportOpens);
      await qa.shot(p2, "QA-S-187-25k-changes");
      await p2.close();
    } else t.ok(false, "the change report was made", big.diff);
  } else t.ok(false, "version A saved on the 25,000-line run", [issue.status, issue.body?.code]);
  await page.close();
}

const problems = ctx.qa.problems();
ev.problems = problems.slice(0, 10);
t.ok(problems.length === 0, "no console error, failed request or 5xx on the timed pages", problems.slice(0, 4));
await qa.evidence(`QA-S-187-performance${only ? `-${only}` : ""}`, ev);
await browser.close();
finish(t);
