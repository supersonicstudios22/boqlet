// QA-S-179 · Refresh, back and close during an upload (UI, Chromium with a throttled upload):
// S07 (13.6 MB, one PUT): reload mid-way; Back mid-way; close the tab, reopen the version page and choose the same
// file; a different file there. S20 (376 MiB, multipart): close mid-way, resume with the same file: only the missing
// parts are sent (A-40, E-27). QA_SKIP_S20=1 leaves the large file out.
import fs from "node:fs";
import * as qa from "./lib/qa.mjs";
import { robFixture, until, finish } from "./QA-S-ROB-lib.mjs";
import { pw } from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-179");
const f = await robFixture({ reuse: true });
const who = f.est;
const ev = {};
const { chromium } = pw();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const base = `${qa.APP}/${f.org.slug}/projects/${f.project.id}/models`;
const versionsOf = (modelId) => qa.rows(`SELECT id, status, coalesce(parse_job_id::text, ''), number FROM model_versions WHERE model_id = ${qa.quote(modelId)} AND deleted_at IS NULL ORDER BY number`);

async function throttled(bytesPerSecond) {
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 20, downloadThroughput: -1, uploadThroughput: bytesPerSecond });
  const puts = [];
  page.on("request", (r) => { if (r.method() === "PUT" && r.url().includes(":8333")) puts.push({ url: r.url(), part: new URL(r.url()).searchParams.get("partNumber"), done: false }); });
  page.on("requestfinished", (r) => { const p = puts.find((x) => x.url === r.url() && !x.done); if (p) p.done = true; });
  return { page, puts };
}

/** Opens the model's page and chooses the file; answers once the version exists and its bytes are on the way. */
async function startUpload(page, puts, modelId, file) {
  const before = versionsOf(modelId).length;
  await page.goto(`${base}/${modelId}`);
  await page.getByTestId(`upload-input-${modelId}`).waitFor({ state: "attached", timeout: 30_000 });
  await page.getByTestId(`upload-input-${modelId}`).setInputFiles(file);
  const row = await until(() => { const v = versionsOf(modelId); return v.length > before ? v[v.length - 1] : null; }, "the version row", 60_000, 300);
  await until(() => puts.length > 0, "the first PUT to storage", 60_000, 200);
  return row[0];
}

const S07 = qa.samplePath("S07"), S08 = qa.samplePath("S08");
const SLOW = 700 * 1024; // 13.6 MB in about 20 s

// ---- 1. reload mid-way
const mA = await qa.createModel(f.lead, f.project.id, `Up179 reload ${qa.RUN}`);
{
  const { page, puts } = await throttled(SLOW);
  const vid = await startUpload(page, puts, mA.id, S07);
  await qa.sleep(4000);
  const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  ev.progressText = text.match(/Uploading[^.]*\d+\s?%/i)?.[0] ?? null;
  t.ok(/\d+\s?%/.test(text), "while uploading, the page shows a percentage", ev.progressText);
  await qa.shot(page, "QA-S-179-uploading");
  let dialog = null;
  page.once("dialog", async (d) => { dialog = d.type(); await d.accept(); });
  await page.reload();
  ev.reloadWarning = dialog;
  await qa.sleep(3000);
  const v = versionsOf(mA.id);
  t.ok(v.length === 1 && v[0][1] === "awaiting_upload" && v[0][2] === "", "after a reload mid-way the version is awaiting_upload with no parse job", v);
  const listText = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  ev.modelPageAfterReload = listText.slice(0, 400);
  await page.goto(`${base}/${mA.id}/versions/${vid}`);
  await page.getByTestId("resume-upload").waitFor({ timeout: 20_000 }).catch(() => {});
  t.ok(await page.getByTestId("resume-upload").count() === 1, "the version page offers to resume by choosing the same file");
  ev.resumeHint = await page.getByTestId("resume-upload").innerText().catch(() => null);
  await qa.shot(page, "QA-S-179-resume-offer");
  // 4. a different file there is refused (other name; and the same name with another size)
  await page.getByTestId(`resume-input-${vid}`).setInputFiles(S08);
  await page.getByTestId("upload-error").waitFor({ timeout: 10_000 }).catch(() => {});
  ev.mismatchOtherName = await page.getByTestId("upload-error").innerText().catch(() => null);
  t.ok(!!ev.mismatchOtherName, "a different file is refused with a message", ev.mismatchOtherName);
  const s08 = fs.readFileSync(S08);
  await page.getByTestId(`resume-input-${vid}`).setInputFiles({ name: qa.SAMPLE.S07, mimeType: "application/x-step", buffer: s08 });
  await qa.sleep(1500);
  ev.mismatchSameNameOtherSize = await page.getByTestId("upload-error").innerText().catch(() => null);
  t.ok(!!ev.mismatchSameNameOtherSize, "the same name with another size is refused", ev.mismatchSameNameOtherSize);
  const still = versionsOf(mA.id);
  t.ok(still.length === 1 && still[0][1] === "awaiting_upload", "after the refusals the version is still awaiting_upload", still);
  await page.close();
}

// ---- 2. Back mid-way
const mB = await qa.createModel(f.lead, f.project.id, `Up179 back ${qa.RUN}`);
{
  const { page, puts } = await throttled(SLOW);
  await page.goto(base);
  await page.waitForLoadState("networkidle").catch(() => {});
  await startUpload(page, puts, mB.id, S07);
  await qa.sleep(4000);
  await page.goBack();
  await qa.sleep(1000);
  ev.afterBackUrl = page.url();
  // The page was not unloaded (client navigation): does the upload go on in the background, or stop?
  const end = Date.now() + 60_000;
  let v;
  for (;;) { v = versionsOf(mB.id); if (v[0][1] !== "awaiting_upload" || Date.now() > end) break; await qa.sleep(1000); }
  ev.afterBack = { status: v[0][1], putsDone: puts.filter((p) => p.done).length };
  t.ok(v.length === 1 && (v[0][1] === "awaiting_upload" ? v[0][2] === "" : ["queued", "processing", "ready"].includes(v[0][1])),
    "after Back mid-way the version is awaiting_upload (no parse job), or the upload finished in the background and it parses", ev.afterBack);
  await page.close();
}

// ---- 3. close the tab, reopen the version page, choose the same file
const mC = await qa.createModel(f.lead, f.project.id, `Up179 close ${qa.RUN}`);
{
  const a = await throttled(SLOW);
  const vid = await startUpload(a.page, a.puts, mC.id, S07);
  await qa.sleep(4000);
  await a.page.close();
  await qa.sleep(2000);
  const v = versionsOf(mC.id);
  t.ok(v.length === 1 && v[0][1] === "awaiting_upload" && v[0][2] === "", "after closing the tab mid-way the version is awaiting_upload with no parse job", v);
  const b = await throttled(-1);
  await b.page.goto(`${base}/${mC.id}/versions/${vid}`);
  await b.page.getByTestId(`resume-input-${vid}`).waitFor({ state: "attached", timeout: 20_000 });
  await b.page.getByTestId(`resume-input-${vid}`).setInputFiles(S07);
  const done = await until(() => { const r = versionsOf(mC.id)[0]; return r[1] !== "awaiting_upload" ? r : null; }, "the resumed upload completes", 120_000);
  ev.resumedSmall = { status: done[1], puts: b.puts.length };
  t.ok(b.puts.length === 1, "a file under 100 MiB is sent whole again (one PUT; known)", b.puts.length);
  const ready = await qa.waitVersion(who, vid, 900_000);
  t.ok(ready.status === "ready", "the resumed version parses to ready", ready.status);
  t.ok(versionsOf(mC.id).length === 1, "the resume made no second version");
  await b.page.goto(`${base}/${mC.id}/versions/${vid}`);
  await b.page.locator(`[data-testid="version-status-${vid}"][data-status="ready"]`).waitFor({ timeout: 30_000 }).catch(() => {});
  t.ok(await b.page.getByTestId("resume-upload").count() === 0, "the ready version no longer offers to resume");
  await b.page.close();
}

// ---- 5. S20, 376 MiB: multipart, closed mid-way, resumed inside the file
if (process.env.QA_SKIP_S20 !== "1" && fs.existsSync(qa.samplePath("S20"))) {
  const S20 = qa.samplePath("S20");
  const size = fs.statSync(S20).size;
  await qa.setOverrides(f.org.id, { maxModelVersionMb: 500 });
  const mL = await qa.createModel(f.lead, f.project.id, `Up179 large ${qa.RUN}`);
  const a = await throttled(24 * 1024 * 1024);
  const t0 = Date.now();
  let vid;
  try { vid = await startUpload(a.page, a.puts, mL.id, S20); } catch (e) { ev.largeStart = { error: e.message, uploadError: await a.page.getByTestId("upload-error").innerText().catch(() => null) }; }
  t.ok(!!vid, "S20 is accepted (the org's file limit raised to 500 MB) and its upload starts", ev.largeStart);
  if (vid) {
    await until(() => a.puts.filter((p) => p.done).length >= 2, "two parts stored", 300_000, 250).catch(() => {});
    const partsTotal = new Set(a.puts.map((p) => p.part)).size;
    ev.large = { sizeBytes: size, multipart: a.puts.every((p) => p.part), partsStartedBeforeClose: a.puts.length, partsDoneBeforeClose: a.puts.filter((p) => p.done).length, msToClose: Date.now() - t0 };
    t.ok(a.puts.length > 0 && a.puts.every((p) => p.part), "S20 is sent in parts (multipart)", ev.large);
    await a.page.close();
    await qa.sleep(2000);
    const v = versionsOf(mL.id);
    t.ok(v.length === 1 && v[0][1] === "awaiting_upload" && v[0][2] === "", "S20 closed mid-way: awaiting_upload, no parse job", v);
    const renewed = await qa.call(who, "POST", `/model-versions/${vid}/upload`);
    const held = renewed.body?.uploadedParts ?? [];
    ev.large.partsTotal = renewed.body?.parts?.length ?? partsTotal;
    ev.large.partSizeBytes = renewed.body?.partSizeBytes;
    ev.large.heldByStorage = held.length;
    t.ok(renewed.status === 200 && held.length >= 1, "storage reports the parts it already holds (renewModelUpload.uploadedParts)", { status: renewed.status, held: held.length, total: ev.large.partsTotal });

    const b = await throttled(-1);
    await b.page.goto(`${base}/${mL.id}/versions/${vid}`);
    await b.page.getByTestId(`resume-input-${vid}`).waitFor({ state: "attached", timeout: 20_000 });
    // a different file first: refused
    await b.page.getByTestId(`resume-input-${vid}`).setInputFiles(S07);
    await b.page.getByTestId("upload-error").waitFor({ timeout: 10_000 }).catch(() => {});
    t.ok(await b.page.getByTestId("upload-error").count() === 1 && b.puts.length === 0, "S20: a different file is refused and nothing is sent", await b.page.getByTestId("upload-error").innerText().catch(() => null));
    const t1 = Date.now();
    await b.page.getByTestId(`resume-input-${vid}`).setInputFiles(S20);
    const done = await until(() => { const r = versionsOf(mL.id)[0]; return r[1] !== "awaiting_upload" ? r : null; }, "the resumed S20 upload completes", 600_000).catch((e) => ({ error: e.message }));
    const resent = new Set(b.puts.map((p) => p.part)).size;
    Object.assign(ev.large, { resumeMs: Date.now() - t1, partsSentOnResume: resent, afterResume: done.error ?? done[1], uploadError: await b.page.getByTestId("upload-error").innerText().catch(() => null) });
    t.ok(!done.error, "S20: the resumed upload completes (the version leaves awaiting_upload)", ev.large);
    t.ok(resent === ev.large.partsTotal - held.length, "S20: only the parts storage did not hold are sent again", { resent, total: ev.large.partsTotal, held: held.length });
    const stored = qa.rows(`SELECT size_bytes, status, coalesce(sha256, '') FROM model_versions WHERE id = ${qa.quote(vid)}`)[0];
    ev.large.stored = stored;
    t.ok(Number(stored[0]) === size, "S20: the stored version has the file's size", stored);
    await qa.shot(b.page, "QA-S-179-s20-resumed");
    await b.page.close();
    // Free the engine: S20's parse is QA-S-187's business, not this script's.
    if (!done.error) {
      const job = qa.sql(`SELECT coalesce(parse_job_id::text, '') FROM model_versions WHERE id = ${qa.quote(vid)}`);
      ev.large.parseJob = job || null;
      if (job && process.env.QA_KEEP_S20_PARSE !== "1") ev.large.cancel = (await qa.call(f.lead, "POST", `/jobs/${job}/cancel`)).status;
    }
  }
} else ev.large = "skipped (QA_SKIP_S20 or the file is absent)";

// nothing half-parsed anywhere
const leftovers = qa.rows(`SELECT v.status, count(*) FROM model_versions v WHERE v.model_id IN (${[mA, mB, mC].map((m) => qa.quote(m.id)).join(",")}) GROUP BY 1`);
ev.finalVersions = leftovers;
t.ok(leftovers.every(([s]) => ["awaiting_upload", "ready", "queued", "processing"].includes(s)), "no version of the three models is failed or half-parsed", leftovers);
const problems = ctx.qa.problems().filter((p) => !/ERR_INTERNET_DISCONNECTED|net::ERR_FAILED|ERR_CONNECTION/.test(p.text) || !p.url.includes(":8333"));
ev.problems = problems.slice(0, 20);
t.ok(problems.filter((p) => p.kind !== "requestfailed").length === 0, "no console error, page error or 5xx on the pages", problems.slice(0, 5));
await qa.evidence("QA-S-179-upload", ev);
await browser.close();
finish(t);
