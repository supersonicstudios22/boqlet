// QA-S-183 · Slow network (UI, Chromium CDP throttling: 400 kbit/s both ways, 400 ms latency): the dashboard, the
// sheet, the viewer; a cell edit; Save version; an upload of S01. Skeletons while loading, no duplicate writes from
// retries, edits confirmed, no failed request the UI doesn't explain.
import * as qa from "./lib/qa.mjs";
import { robFixture, boqWithRun, boqUrl, until, finish } from "./QA-S-ROB-lib.mjs";
import { pw } from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-183");
const f = await robFixture({ reuse: true });
const who = f.est;
const b = await boqWithRun(f, f, `Slow ${qa.RUN}`);
const ev = { timings: {} };
const n = (q) => Number(qa.sql(q));
const { chromium } = pw();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.lead);
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await cdp.send("Network.enable");
await cdp.send("Network.setCacheDisabled", { cacheDisabled: false });
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 });
void who;
const writes = [];
page.on("response", (r) => { const m = r.request().method(); if (m !== "GET" && m !== "OPTIONS") writes.push({ m, url: r.url().replace(/^.*\/api\/v1/, "").replace(/\?.*/, ""), status: r.status() }); });

/** Loads `url` and samples what the page shows until `ready` appears: skeletons, spinners, blank time. */
async function watchLoad(name, url, ready, timeout = 300_000) {
  const t0 = Date.now();
  const seen = { skeleton: false, busy: false, firstTextMs: null, readyMs: null, skeletonIds: new Set() };
  await page.goto(url, { waitUntil: "commit", timeout });
  for (;;) {
    const s = await page.evaluate((sel) => ({
      ready: !!document.querySelector(sel),
      skeletons: [...document.querySelectorAll('[data-testid*="skeleton"], [data-slot="skeleton"], [aria-busy="true"]')].map((e) => e.getAttribute("data-testid") ?? e.getAttribute("data-slot") ?? "aria-busy").slice(0, 5),
      spinner: [...document.querySelectorAll('[role="progressbar"], .animate-spin')].length,
      text: (document.body?.innerText ?? "").trim().length,
      main: !!document.querySelector("main, nav, header"),
    }), ready).catch(() => null);
    if (s) {
      if (s.skeletons.length) { seen.skeleton = true; s.skeletons.forEach((x) => seen.skeletonIds.add(x)); }
      if (s.spinner) seen.busy = true;
      if (seen.firstTextMs === null && s.text > 0 && s.main) seen.firstTextMs = Date.now() - t0;
      if (s.ready) { seen.readyMs = Date.now() - t0; break; }
    }
    if (Date.now() - t0 > timeout) break;
    await qa.sleep(150);
  }
  ev.timings[name] = { ...seen, skeletonIds: [...seen.skeletonIds] };
  return ev.timings[name];
}

// 1. the dashboard, the sheet, the viewer
const dash = await watchLoad("dashboard", `${qa.APP}/${f.org.slug}`, "main h1, main h2");
t.ok(dash.readyMs !== null, "the dashboard loads on the slow line", dash);
await qa.shot(page, "QA-S-183-dashboard");
const sheet = await watchLoad("sheet", boqUrl(f, b.boq), "[data-testid=sheet-line]");
t.ok(sheet.readyMs !== null, "the sheet shows its lines on the slow line", sheet);
t.ok(sheet.skeleton, "the sheet shows a skeleton while its lines load (no blank page or whole-page spinner)", sheet);

// 2. edit a cell: one write, confirmed
const row = page.getByTestId("sheet-line").first();
await row.scrollIntoViewIfNeeded().catch(() => {});
writes.length = 0;
let s0 = Date.now();
await row.locator('[data-column="description"]').dblclick();
await page.getByTestId("cell-editor").fill("QA slow edit");
await page.getByTestId("cell-editor").press("Enter");
await until(() => n(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(b.boq.id)}`) > 0, "the edit is stored", 60_000, 200).catch(() => {});
ev.timings.editStoredMs = Date.now() - s0;
await qa.sleep(3000);
const editWrites = writes.filter((w) => /overrides/.test(w.url));
ev.edit = { writes: editWrites, rows: n(`SELECT count(*) FROM line_overrides WHERE boq_id = ${qa.quote(b.boq.id)}`), shown: (await row.locator('[data-column="description"]').innerText().catch(() => "")).trim(), unsaved: await page.getByTestId("edit-unsaved").count() };
t.ok(ev.edit.rows === 1 && editWrites.length === 1 && editWrites[0].status === 200, "the cell edit is written once and confirmed", ev.edit);
t.ok(/QA slow edit/.test(ev.edit.shown) && ev.edit.unsaved === 0, "the sheet shows the edit as saved", ev.edit);

// 3. the viewer
const viewer = await watchLoad("viewer", boqUrl(f, b.boq, "?tab=viewer"), "canvas", 420_000);
t.ok(viewer.readyMs !== null, "the viewer's canvas appears on the slow line", viewer);
await qa.sleep(5000);
await qa.shot(page, "QA-S-183-viewer");

// 4. Save version: one saved version
await page.goto(boqUrl(f, b.boq), { waitUntil: "commit" });
await page.getByTestId("save-version").waitFor({ timeout: 300_000 });
// the edit waits for a Generate before a version can be saved: Generate on the slow line, once
if (await page.getByTestId("save-version").isDisabled()) {
  writes.length = 0;
  await page.getByTestId("generate").click();
  await page.locator('[data-testid="save-version"]:not([disabled])').waitFor({ timeout: 300_000 });
  ev.generate = { requests: writes.filter((w) => w.url.endsWith("/runs")).length, runs: n(`SELECT count(*) FROM runs WHERE revision_id = ${qa.quote(b.revision.id)}`) };
  t.ok(ev.generate.requests === 1 && ev.generate.runs === 2, "Generate on the slow line starts exactly one run", ev.generate);
}
await page.getByTestId("save-version").click();
const dlg = page.getByTestId("save-version-dialog");
await dlg.waitFor({ timeout: 60_000 });
if (await dlg.getByTestId("save-not-modelled-tick").count()) await dlg.getByTestId("save-not-modelled-tick").check();
writes.length = 0;
s0 = Date.now();
await dlg.getByTestId("save-version-submit").click();
// an impatient second press while the first is on its way
await qa.sleep(300);
await dlg.getByTestId("save-version-submit").click({ timeout: 1000, force: true }).catch(() => {});
await until(() => n(`SELECT count(*) FROM boq_revisions WHERE boq_id = ${qa.quote(b.boq.id)} AND status = 'issued'`) > 0, "the version is saved", 120_000, 200).catch(() => {});
ev.timings.saveVersionMs = Date.now() - s0;
await qa.sleep(4000);
ev.save = { issued: n(`SELECT count(*) FROM boq_revisions WHERE boq_id = ${qa.quote(b.boq.id)} AND status = 'issued'`), writes: writes.filter((w) => /issue/.test(w.url)), dialogStillOpen: await dlg.count(), error: await page.getByTestId("save-version-error").innerText().catch(() => null) };
t.ok(ev.save.issued === 1, "Save version on the slow line saves exactly one version (an impatient second press included)", ev.save);
t.ok(!ev.save.error, "Save version shows no error", ev.save.error);

// 5. upload S01 (a version of a new model)
const model = await qa.createModel(f.lead, f.project.id, `Slow upload ${qa.RUN}`);
await page.goto(`${qa.APP}/${f.org.slug}/projects/${f.project.id}/models/${model.id}`, { waitUntil: "commit" });
await page.getByTestId(`upload-input-${model.id}`).waitFor({ state: "attached", timeout: 300_000 });
writes.length = 0;
s0 = Date.now();
await page.getByTestId(`upload-input-${model.id}`).setInputFiles(qa.samplePath("S01"));
const up = await until(() => { const r = qa.rows(`SELECT id, status FROM model_versions WHERE model_id = ${qa.quote(model.id)}`); return r.length && r[0][1] !== "awaiting_upload" ? r : null; }, "the upload completes", 300_000, 300).catch((e) => ({ error: e.message }));
ev.timings.uploadMs = Date.now() - s0;
const versions = qa.rows(`SELECT id, status FROM model_versions WHERE model_id = ${qa.quote(model.id)}`);
ev.upload = { versions, writes: writes.map((w) => `${w.m} ${w.url.replace(/[0-9a-f-]{36}/g, "{id}").slice(0, 60)} ${w.status}`), error: await page.getByTestId("upload-error").innerText().catch(() => null) };
t.ok(!up.error && versions.length === 1, "S01 uploads on the slow line: one version, no duplicate", ev.upload);
t.ok(writes.filter((w) => /\/versions$/.test(w.url)).length === 1 && writes.filter((w) => /\/complete$/.test(w.url)).length === 1, "the upload registers and completes the version once each", ev.upload.writes);
if (versions.length) { const v = await qa.waitVersion(f.lead, versions[0][0], 900_000); t.ok(v.status === "ready", "the uploaded version parses to ready", v.status); }

const problems = ctx.qa.problems();
ev.problems = problems.slice(0, 15);
t.ok(problems.length === 0, "no console error, failed request or 5xx on the slow line", problems.slice(0, 5));
await qa.evidence("QA-S-183-slow-network", ev);
await browser.close();
finish(t);
