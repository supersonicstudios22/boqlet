// QA-S-148 … QA-S-153: share links. Create (UI and API) and open as an anonymous visitor (fresh browser context,
// no cookie), "latest saved" links, edit/expire/revive/revoke, public links off, who may share what, the org-wide
// list. Also: the public endpoints can't reach another BoQ's data by changing keys, cursors, models or params.
// Org qa-exp-sh on Team, number format 1.234,56. Run: node docs/review/qa/scripts/QA-S-148-153-shares.mjs
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import * as x from "./QA-S-14x-exp-lib.mjs";

const T = Object.fromEntries([148, 149, 150, 151, 152, 153].map((n) => [n, qa.checks(`QA-S-${n}`)]));
const ev = {};
const near = (a, b) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
const tokenOf = (url) => url.split("/s/")[1];
const inDays = (d) => new Date(Date.now() + d * 86_400_000).toISOString();

const f = await x.fixture({ area: "qa-exp-sh", orgName: "QA Exp Share Firm", numberFormat: { decimal: ",", thousands: "." }, client: "QA Client Ltd" });
const { lead, org, project, people, boqId, savedA } = f;
const { est, appr, viewer } = people;
let boq = await x.boqOf(lead, boqId);
const aRunId = savedA.frozen?.runId ?? savedA.currentRun?.id;
const aLines = (await x.linesOf(lead, aRunId)).items;
// A second project with its own BoQ (S01) and a manual line whose text and key must never leak through Exp A's links.
const SECRET = `QA-SECRET-${qa.RUN}`;
const project2 = await qa.createProject(lead, org.id, `P-exp-2 ${qa.RUN}`);
const m2model = await qa.createModel(lead, project2.id, "Wall");
const m2up = await qa.uploadVersion(lead, m2model.id, qa.samplePath("S01"), qa.SAMPLE.S01);
const m2 = { model: m2model, version: await qa.waitVersion(lead, m2up.version.id, 45 * 60_000) };
const boq2 = await qa.createBoq(lead, project2.id, "Exp Secret");
await qa.must(lead, "POST", `/boqs/${boq2.id}/overrides/batch`, { manualItems: [{ item: { id: SECRET, kind: "other", description: `${SECRET} confidential line`, unit: "m", quantity: 777 } }] });
const run2 = await x.generate(lead, boq2.currentRevision.id);
const secretLink = await qa.must(lead, "POST", `/boqs/${boq2.id}/share-links`, { mode: "pinned", revisionId: boq2.currentRevision.id, include: { lineDetail: true, viewer: true, excel: true } });
console.log(`fixture ready: Exp A ${aLines.length} lines; secret BoQ run ${run2.status}`);

const browser = await chromium.launch();

// =====================================================================================  QA-S-148
let uiToken;
{
  const t = T[148];
  // 1. UI: the lead shares the working version (pinned) with sheet, explanations, 3D and download, 30 days
  const ctx = await qa.signedInContext(browser, lead);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}?tab=sheet`);
  await page.getByTestId("share-boq").click();
  await page.getByTestId("share-dialog").waitFor();
  await page.getByTestId("share-mode-pinned").check();
  for (const k of ["lineDetail", "viewer", "excel"]) { const c = page.getByTestId(`share-include-${k}`); if (await c.count()) await c.check(); }
  await page.getByTestId("share-expiry").selectOption("30");
  await page.getByTestId("share-label").fill("For the client (UI)");
  await page.getByTestId("share-create").click();
  await page.getByTestId("share-url").waitFor({ timeout: 30_000 });
  const url = await page.getByTestId("share-url").inputValue();
  uiToken = tokenOf(url);
  await qa.shot(page, "QA-S-148-share-dialog");
  t.ok(/\/s\/[A-Za-z0-9_-]{43}$/.test(url), "the dialog shows the full link once", url.replace(/[A-Za-z0-9_-]{43}$/, "<token>"));
  const listed = await qa.must(lead, "GET", `/boqs/${boqId}/share-links`);
  const uiLink = listed.find((l) => l.label === "For the client (UI)");
  t.ok(uiLink && uiLink.mode === "pinned" && uiLink.include.lineDetail && uiLink.include.viewer && uiLink.include.excel && uiLink.expiresAt, "listShareLinks: pinned, with detail, 3D and Excel, an expiry", uiLink && { include: uiLink.include, expiresAt: uiLink.expiresAt });
  const days = uiLink?.expiresAt ? (new Date(uiLink.expiresAt) - Date.now()) / 86_400_000 : 0;
  t.ok(days > 29 && days <= 30.01, "expires in 30 days", days.toFixed(2));
  t.ok(!JSON.stringify(listed).includes(uiToken), "the list never carries the token");
  const hashed = qa.rows(`SELECT encode(token_hash,'hex'), length(token_hash) FROM share_links WHERE id = ${qa.quote(uiLink.id)}`)[0];
  const raw = qa.sql(`SELECT count(*) FROM share_links WHERE options::text LIKE ${qa.quote(`%${uiToken}%`)} OR coalesce(label,'') LIKE ${qa.quote(`%${uiToken}%`)} OR encode(token_hash,'escape') LIKE ${qa.quote(`%${uiToken}%`)}`);
  t.ok(hashed && hashed[1] === "32" && raw === "0", "the token is stored hashed (32-byte digest, no plaintext)", hashed?.[1]);
  const p1 = ctx.qa.problems();
  t.ok(p1.length === 0, "no console or network problems while sharing", p1.slice(0, 4));
  await ctx.close();
}
// The A link (pinned to saved version A) through the API, all includes
const aLink = await qa.must(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, include: { lineDetail: true, viewer: true, excel: true, excelProfile: "issue" }, label: "Version A", expiresAt: inDays(30) });
const aToken = tokenOf(aLink.url);
{
  const t = T[148];
  t.ok(aLink.revisionLabel === "A" && aLink.runId === aRunId, "a pinned link to A pins A's run", { label: aLink.revisionLabel, run: aLink.runId === aRunId });
  // 2. The visitor's page
  const vctx = await qa.signedInContext(browser, null, { acceptDownloads: true });
  const vp = await vctx.newPage();
  const resp = await vp.goto(`${qa.APP}/s/${aToken}`);
  const h = resp.headers();
  await vp.getByTestId("public-share").waitFor({ timeout: 60_000 });
  await vp.waitForFunction(() => document.querySelectorAll('[data-testid="share-line"]').length > 5, null, { timeout: 60_000 });
  await qa.shot(vp, "QA-S-148-visitor");
  const robots = await vp.locator('meta[name="robots"]').getAttribute("content").catch(() => null);
  t.ok(/noindex/.test(robots ?? "") || /noindex/.test(h["x-robots-tag"] ?? ""), "the page is noindex", { meta: robots, header: h["x-robots-tag"] });
  t.ok(h["referrer-policy"] === "no-referrer", "the page answers Referrer-Policy: no-referrer", h["referrer-policy"]);
  t.ok((await vp.getByTestId("share-version").textContent())?.includes("A"), "the page names version A");
  const uiLines = await vp.$$eval('[data-testid="share-line"]', (els) => els.map((e) => ({ key: e.getAttribute("data-key"), pos: e.querySelector('[data-testid="share-position"]')?.textContent?.trim(), qty: e.querySelector('[data-testid="share-quantity"]')?.textContent?.trim(), excluded: !!e.querySelector('[data-testid="share-excluded"]'), edited: !!e.querySelector('[data-testid="share-edited"]') })));
  t.ok(uiLines.length === aLines.length, "the visitor's sheet lists every line of A", { page: uiLines.length, api: aLines.length });
  const editedUi = uiLines.find((l) => l.key === f.editedKey);
  t.ok(editedUi?.edited, "the edited line is marked edited", editedUi);
  t.ok(uiLines.find((l) => l.key === f.excludedKey)?.excluded, "the excluded line is marked excluded");
  t.ok(await vp.getByTestId("share-legend").count() === 1, "a legend explains the status marks (C-26)");
  const posBad = uiLines.filter((l) => { const a = aLines.find((x2) => x2.key === l.key); return a && !a.excluded && a.positionNo && l.pos !== a.positionNo; });
  t.ok(posBad.length === 0, "line numbers equal the app's positions", posBad.slice(0, 4));
  // numbers in the firm's format (1.234,56): a decimal comma
  const dec = uiLines.map((l) => l.qty).filter((q) => q && /\d[.,]\d/.test(q));
  t.ok(dec.length > 0 && dec.every((q) => /,\d/.test(q) && !/\d\.\d{1,2}$/.test(q.split(/\s/)[0])), "quantities use the firm's decimal comma", dec.slice(0, 5));
  const pageText = await vp.locator("body").innerText();
  t.ok(!pageText.includes("Lena Lead") && !pageText.includes(lead.email) && !pageText.includes(x.SECRET_REASON), "no member name, email or edit reason on the page (BR-56)");
  // search
  await vp.getByTestId("share-search").fill("Foundation");
  await vp.waitForTimeout(600);
  const found = await vp.locator('[data-testid="share-line"]').count();
  const expected = aLines.filter((l) => /foundation/i.test(l.description) || Object.values(l.codes ?? {}).some((c) => /foundation/i.test(`${c.title} ${c.text ?? ""}`))).length;
  t.ok(found > 0 && found < uiLines.length, "search narrows the sheet", { found, expectedAbout: expected });
  await vp.getByTestId("share-search").fill("");
  // detail by mouse
  const lineRow = vp.locator(`[data-testid="share-line"][data-key="${f.editedKey.replaceAll('"', '\\"')}"]`);
  await lineRow.locator("button").first().click();
  const detail = vp.getByTestId("share-detail");
  const opened = await detail.waitFor({ timeout: 15_000 }).then(() => true, () => false);
  t.ok(opened, "a line's detail opens by mouse");
  if (opened) {
    const dt = await detail.innerText();
    t.ok(!dt.includes(x.SECRET_REASON) && !dt.includes("Lena Lead"), "the detail shows no reason and no member name");
    await qa.shot(vp, "QA-S-148-detail");
    await vp.keyboard.press("Escape");
  }
  // detail by keyboard: focus another line's button and press Enter
  const other = aLines.find((l) => l.source === "measured" && l.key !== f.editedKey && !l.excluded);
  const btn = vp.locator(`[data-testid="share-line"][data-key="${other.key.replaceAll('"', '\\"')}"] button`).first();
  await btn.focus();
  await vp.keyboard.press("Enter");
  const kbOpened = await vp.getByTestId("share-detail").waitFor({ timeout: 10_000 }).then(() => true, () => false);
  t.ok(kbOpened, "a line's detail opens from the keyboard (Enter)");
  // 3D: a canvas that turns
  const canvas = vp.locator("canvas").first();
  const hasCanvas = await canvas.waitFor({ timeout: 60_000 }).then(() => true, () => false);
  t.ok(hasCanvas, "the 3D view is shown");
  if (hasCanvas) {
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const before = await canvas.screenshot();
    await vp.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await vp.mouse.down(); await vp.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2 + 40, { steps: 12 }); await vp.mouse.up();
    await vp.waitForTimeout(800);
    const after = await canvas.screenshot();
    t.ok(!before.equals(after), "dragging turns the 3D view");
    await qa.shot(vp, "QA-S-148-3d");
  }
  // download
  const [dl] = await Promise.all([vp.waitForEvent("download", { timeout: 120_000 }), vp.getByTestId("share-excel").click()]);
  const file = path.join(x.TMP, "share-A.xlsx");
  await dl.saveAs(file);
  const w = x.readXlsx(file);
  // The public workbook has no line keys (no firm's ids, E-28): compare by Ref, quantity and unit.
  const pubTable = x.boqTable(w.sheets.find((s) => s.title === "BoQ"));
  const byRef = new Map(pubTable.body.filter((r) => r.Ref && r.Unit).map((r) => [String(r.Ref), r]));
  const cmp = { issues: [] };
  for (const l of aLines.filter((a) => !a.excluded)) {
    const r = byRef.get(String(l.positionNo));
    if (!r) cmp.issues.push({ ref: l.positionNo, what: "missing" });
    else if ((l.quantity ?? null) !== (r.Quantity ?? null) || r.Unit !== l.unit) cmp.issues.push({ ref: l.positionNo, excel: [r.Quantity, r.Unit], api: [l.quantity, l.unit] });
  }
  if (byRef.size !== aLines.filter((a) => !a.excluded).length) cmp.issues.push({ what: "row count", excel: byRef.size, api: aLines.filter((a) => !a.excluded).length });
  t.ok(cmp.issues.length === 0, "the share page's Excel equals A's lines (quantities, units, Refs)", cmp.issues.slice(0, 5));
  const wText = JSON.stringify(w.sheets.filter((s) => s.state === "visible").map((s) => s.rows));
  t.ok(!wText.includes(x.SECRET_REASON) && !wText.includes("Lena Lead"), "the share's Excel carries no reason or member name");
  t.ok(w.sheets.filter((s) => s.state === "visible").map((s) => s.title).every((n) => ["Cover", "BoQ", "Calculation"].includes(n)), "the share's Excel is the issue workbook", w.sheets.map((s) => s.title));
  const vprob = vctx.qa.problems().filter((p) => !/favicon/.test(p.url));
  t.ok(vprob.length === 0, "no console or network problems for the visitor", vprob.slice(0, 5));
  await vctx.close();
  // 3–4. API: headers, totals, nothing private
  const g = await x.pub(aToken);
  t.ok(g.status === 200 && g.headers.get("referrer-policy") === "no-referrer" && /no-store/.test(g.headers.get("cache-control") ?? ""), "getPublicShare: 200, no-referrer, no-store", { status: g.status, rp: g.headers.get("referrer-policy"), cc: g.headers.get("cache-control") });
  const lines = await x.pub(aToken, "/lines");
  const pl = lines.body.items;
  const qtyBad = aLines.filter((a) => { const p = pl.find((l) => l.key === a.key); return !p || (a.quantity ?? null) !== (p.quantity ?? null) || !!a.excluded !== !!p.excluded; });
  t.ok(pl.length === aLines.length && qtyBad.length === 0, "public lines equal A's lines (quantities, excluded)", qtyBad.slice(0, 4).map((l) => l.key));
  const sum = (ls) => ls.filter((l) => !l.excluded && typeof l.quantity === "number").reduce((m, l) => ((m[l.unit] = (m[l.unit] ?? 0) + l.quantity), m), {});
  t.ok(JSON.stringify(sum(pl)) === JSON.stringify(sum(aLines)), "totals per unit equal the app's", sum(pl));
  const ed = pl.find((l) => l.key === f.editedKey);
  t.ok(ed?.overridden && typeof ed.overridden.engineQuantity === "number" && !("reason" in ed.overridden), "the edited quantity shows as edited, with the engine's value, no reason (TF-086)", ed?.overridden);
  const detailRes = await x.pub(aToken, `/lines/by-key?key=${encodeURIComponent(f.editedKey)}`);
  const blob = JSON.stringify([g.body, lines.body, detailRes.body]);
  const leaks = [x.SECRET_REASON, "Lena Lead", lead.email, est.email, "decision", "questionId", org.id, project.id, boqId, savedA.id, aRunId, f.version.id].filter((s) => blob.includes(s));
  t.ok(leaks.length === 0, "no member names, emails, reasons, decisions or the firm's ids in the public answers (BR-56, E-28)", leaks.map((s) => s.slice(0, 20)));
  t.ok(pl.every((l) => Array.isArray(l.notes) && l.notes.length === 0), "no team notes on public lines");
  ev[148] = { headers: { referrer: h["referrer-policy"], robots }, lines: pl.length, sum: sum(pl) };

  // Isolation: changing ids/keys/cursors/models never reaches another BoQ
  const iso = [];
  const secretKey = await x.pub(aToken, `/lines/by-key?key=${encodeURIComponent(SECRET)}`);
  iso.push(["another BoQ's line key on this token", secretKey.status, secretKey.status === 404]);
  const secretSearch = await x.pub(aToken, `/lines?q=${encodeURIComponent(SECRET)}`);
  iso.push(["search for another BoQ's text", secretSearch.status, secretSearch.status === 200 && secretSearch.body.items.length === 0]);
  const params = await x.pub(aToken, `/lines?runId=${run2.id}&boqId=${boq2.id}&revisionId=${boq2.currentRevision.id}&projectId=${project2.id}`);
  iso.push(["foreign runId/boqId/revisionId params ignored", params.status, params.status === 200 && !JSON.stringify(params.body).includes(SECRET) && params.body.items.length === aLines.length]);
  const own = await x.pub(tokenOf(secretLink.url), "/lines");
  const ownCursor = await x.pub(tokenOf(secretLink.url), "/lines?limit=1");
  for (const cur of [ownCursor.body?.nextCursor, Buffer.from(JSON.stringify({ runId: run2.id, offset: 0 })).toString("base64url"), run2.id, "0", "-1", "999999", "' OR 1=1 --"].filter(Boolean)) {
    const r = await x.pub(aToken, `/lines?cursor=${encodeURIComponent(cur)}`);
    iso.push([`cursor ${String(cur).slice(0, 18)}`, r.status, (r.status === 200 || r.status === 400 || r.status === 404) && !JSON.stringify(r.body).includes(SECRET)]);
  }
  for (const m of ["2", "0", "-1", "abc", "1.5", "99999999999"]) {
    const sc = await x.pub(aToken, `/scene?model=${m}`);
    iso.push([`scene?model=${m}`, sc.status, [400, 404].includes(sc.status)]);
    const ge = await x.pub(aToken, `/geometry/${m}`);
    iso.push([`geometry/${m}`, ge.status, [400, 404].includes(ge.status) && !(ge.headers.get("location") ?? "").length]);
  }
  for (const k of [SECRET.toLowerCase(), `${f.editedKey}' OR '1'='1`, "%", "../../runs", "a".repeat(5000)]) {
    const r = await x.pub(aToken, `/lines/by-key?key=${encodeURIComponent(k)}`);
    iso.push([`by-key ${k.slice(0, 14)}`, r.status, [400, 404, 414].includes(r.status) && !JSON.stringify(r.body ?? "").includes(SECRET)]);
  }
  const geo1 = await x.pub(aToken, "/geometry/1");
  const loc = geo1.headers.get("location") ?? "";
  iso.push(["geometry/1 redirects to a signed URL of this share's model only", geo1.status, geo1.status === 302 && !loc.includes(m2.version.id)]);
  const geoOther = await x.pub(tokenOf(secretLink.url), "/geometry/1");
  const loc2 = geoOther.headers.get("location") ?? "";
  if (loc && loc2) {
    // Swap the signed URL's object key to the other share's: the signature must not let it through
    const u1 = new URL(loc), u2 = new URL(loc2);
    const forged = `${u1.origin}${u2.pathname}${u1.search}`;
    const fr = await fetch(forged, { redirect: "manual" });
    iso.push(["signed geometry URL with another object's path", fr.status, fr.status === 403 || fr.status === 404 || fr.status === 400]);
  }
  const bad = iso.filter((i) => !i[2]);
  t.ok(bad.length === 0, "the public endpoints can't reach another BoQ's data (keys, search, params, cursors, models, signed URLs)", bad);
  ev.isolation = iso.map(([w2, s, ok]) => `${ok ? "ok" : "LEAK?"} ${w2}: ${s}`);
  t.ok(own.status === 200 && own.body.items.some((l) => l.key === SECRET), "(control) the secret BoQ's own link shows its line");
  // A link without detail/viewer/excel: those endpoints answer 404
  const bare = await qa.must(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, include: { lineDetail: false, viewer: false, excel: false, log: false }, label: "bare" });
  const bt = tokenOf(bare.url);
  const bareRes = await Promise.all([x.pub(bt, `/lines/by-key?key=${encodeURIComponent(f.editedKey)}`), x.pub(bt, "/scene"), x.pub(bt, "/geometry/1"), x.pub(bt, "/export")]);
  t.ok(bareRes.every((r) => r.status === 404), "without detail, 3D or Excel, those endpoints answer 404", bareRes.map((r) => r.status));
  const bareLines = await x.pub(bt, "/lines");
  t.ok(bareLines.status === 200 && bareLines.body.items.every((l) => !l.trace?.elements?.length || l.trace.elements.every((e) => Object.keys(e).every((k) => ["guid", "quantity", "model"].includes(k)))), "the bare link's lines carry no element names");
  const views = (await qa.must(lead, "GET", `/boqs/${boqId}/share-links`)).find((l) => l.id === aLink.id);
  t.ok(views.views > 0, "views are counted", views.views);
}

// =====================================================================================  QA-S-149
{
  const t = T[149];
  const latest = await qa.must(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "latest_issued", include: { lineDetail: true }, label: "Latest saved" });
  const lt = tokenOf(latest.url);
  const before = await x.pub(lt);
  t.ok(before.status === 200 && before.body.revisionLabel === "A" && before.body.revisionStatus === "issued", "a latest-saved link shows A", { label: before.body.revisionLabel, status: before.body.revisionStatus });
  boq = await x.boqOf(lead, boqId);
  const savedB = await qa.must(lead, "POST", `/revisions/${boq.currentRevision.id}/issue`, { label: "B", notModelledConfirmed: true });
  const after = await x.pub(lt);
  t.ok(after.status === 200 && after.body.revisionLabel === "B", "after saving B the same link shows B (latest_issued)", after.body.revisionLabel);
  const bRun = savedB.frozen?.runId ?? savedB.currentRun?.id;
  const bLines = (await x.linesOf(lead, bRun)).items;
  const pubB = (await x.pub(lt, "/lines")).body.items;
  t.ok(pubB.length === bLines.length && bLines.every((l) => pubB.find((p) => p.key === l.key)?.quantity === l.quantity), "its lines are B's");
  const ctx = await qa.signedInContext(browser, null);
  const vp = await ctx.newPage();
  await vp.goto(`${qa.APP}/s/${lt}`);
  await vp.getByTestId("public-share").waitFor({ timeout: 60_000 });
  t.ok((await vp.getByTestId("share-version").textContent())?.includes("B"), "the page names B");
  t.ok((await vp.getByTestId("public-share").getAttribute("data-working")) === "false" && (await vp.getByTestId("share-working").count()) === 0, "a saved version has no working note");
  // A working version shown through a pinned link says so
  boq = await x.boqOf(lead, boqId);
  await x.generate(lead, boq.currentRevision.id);
  const work = await qa.must(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: boq.currentRevision.id, include: { lineDetail: true }, label: "Working" });
  await vp.goto(`${qa.APP}/s/${tokenOf(work.url)}`);
  await vp.getByTestId("public-share").waitFor({ timeout: 60_000 });
  t.ok((await vp.getByTestId("share-working").count()) === 1, "a working version shown through a link says so in a note");
  await qa.shot(vp, "QA-S-149-working-note");
  const pr = ctx.qa.problems();
  t.ok(pr.length === 0, "no console or network problems", pr.slice(0, 3));
  await ctx.close();
  ev[149] = { before: before.body.revisionLabel, after: after.body.revisionLabel };
}

// =====================================================================================  QA-S-150
{
  const t = T[150];
  const leadLink = await qa.must(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, label: "Lead's", expiresAt: inDays(10) });
  const estLink = await qa.call(est, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, label: "Estimator's" });
  t.ok(estLink.status === 201, "an estimator creates a link of a saved version (J15)", estLink.status);
  // 1. edit label and includes; a past expiry
  const ed = await qa.call(lead, "PATCH", `/share-links/${leadLink.id}`, { label: "Lead's edited", include: { lineDetail: false, viewer: true, excel: true } });
  t.ok(ed.status === 200 && ed.body.label === "Lead's edited" && ed.body.include.lineDetail === false && ed.body.include.excel === true, "label and includes are edited", ed.status);
  const past = await qa.call(lead, "PATCH", `/share-links/${leadLink.id}`, { expiresAt: new Date(Date.now() - 3600_000).toISOString() });
  t.ok(past.status === 400 && past.body?.code === "invalid_body", "a past expiry answers 400 invalid_body (TF-038)", { status: past.status, code: past.body?.code });
  const pastCreate = await qa.call(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, expiresAt: new Date(Date.now() - 3600_000).toISOString() });
  t.ok(pastCreate.status === 400, "creating with a past expiry answers 400 too", pastCreate.status);
  // 2. expire it in the database
  const lt = tokenOf(leadLink.url);
  qa.sql(`UPDATE share_links SET expires_at = now() - interval '1 minute' WHERE id = ${qa.quote(leadLink.id)}`);
  const expired = await x.pub(lt);
  const unknown = await x.pub("A".repeat(43));
  t.ok(expired.status === 404, "an expired link answers 404", expired.status);
  const st = (await qa.must(lead, "GET", `/boqs/${boqId}/share-links`)).find((l) => l.id === leadLink.id);
  t.ok(st.status === "expired", "it is listed as expired", st.status);
  const ctx = await qa.signedInContext(browser, null);
  const vp = await ctx.newPage();
  await vp.goto(`${qa.APP}/s/${lt}`);
  const gone = await vp.getByTestId("share-gone").waitFor({ timeout: 30_000 }).then(() => true, () => false);
  const goneText = gone ? await vp.getByTestId("share-gone").innerText() : await vp.locator("body").innerText();
  t.ok(gone && /no longer available/i.test(goneText), "the page says 'This link is no longer available'", goneText.slice(0, 120));
  await qa.shot(vp, "QA-S-150-gone");
  // UI: can the lead revive the expired link (edit its expiry) from the share dialog?
  const lctx = await qa.signedInContext(browser, lead);
  const lp = await lctx.newPage();
  await lp.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}?tab=sheet`);
  await lp.getByTestId("share-boq").click();
  await lp.getByTestId("share-dialog").waitFor();
  const row = lp.locator(`[data-testid="share-link"][data-label="Lead's edited"]`);
  await row.waitFor({ timeout: 20_000 });
  const editVisible = await row.getByTestId("share-edit").count();
  t.ok(editVisible > 0, "the share dialog offers to edit an expired link's expiry (revive it, Q46)", { editButtons: editVisible, status: await row.getAttribute("data-status") });
  await qa.shot(lp, "QA-S-150-expired-row");
  await lctx.close();
  // 3. revive by API
  const revive = await qa.call(lead, "PATCH", `/share-links/${leadLink.id}`, { expiresAt: inDays(30) });
  t.ok(revive.status === 200 && revive.body.status === "active", "editing the expiry to next month revives it (Q46)", { status: revive.status, link: revive.body?.status });
  const back = await x.pub(lt);
  t.ok(back.status === 200, "the revived link opens", back.status);
  // 4. approver revokes the estimator's link; the estimator can't revoke the lead's
  const estRevokesLead = await qa.call(est, "DELETE", `/share-links/${leadLink.id}`);
  t.ok(estRevokesLead.status === 403, "an estimator can't revoke the lead's link (J16)", estRevokesLead.status);
  const estSecond = await qa.must(est, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, label: "Estimator's second" });
  const estOwn = await qa.call(est, "DELETE", `/share-links/${estSecond.id}`);
  t.ok(estOwn.status === 204, "an estimator revokes a link they created (F18: revoke a link one created)", estOwn.status);
  const viewerRevoke = await qa.call(viewer, "DELETE", `/share-links/${estLink.body.id}`);
  t.ok(viewerRevoke.status === 403, "a viewer can't revoke", viewerRevoke.status);
  const viewerEdit = await qa.call(viewer, "PATCH", `/share-links/${estLink.body.id}`, { label: "viewer" });
  t.ok(viewerEdit.status === 403, "a viewer can't edit a link", viewerEdit.status);
  const apprRevokes = await qa.call(appr, "DELETE", `/share-links/${estLink.body.id}`);
  t.ok(apprRevokes.status === 204, "the approver revokes the estimator's link", apprRevokes.status);
  const revokedPub = await x.pub(tokenOf(estLink.body.url));
  t.ok(revokedPub.status === 404, "a revoked link answers 404", revokedPub.status);
  // 5. editing a revoked link
  const editRevoked = await qa.call(lead, "PATCH", `/share-links/${estLink.body.id}`, { label: "again" });
  t.ok(editRevoked.status === 409 && editRevoked.body?.code === "invalid_transition", "editing a revoked link answers 409 invalid_transition", { status: editRevoked.status, code: editRevoked.body?.code });
  const reviveRevoked = await qa.call(lead, "PATCH", `/share-links/${estLink.body.id}`, { expiresAt: inDays(5) });
  t.ok(reviveRevoked.status === 409, "a revoked link can't be revived by an expiry", reviveRevoked.status);
  // 6. revoke an expired link
  qa.sql(`UPDATE share_links SET expires_at = now() - interval '1 minute' WHERE id = ${qa.quote(leadLink.id)}`);
  const revokeExpired = await qa.call(lead, "DELETE", `/share-links/${leadLink.id}`);
  t.ok(revokeExpired.status === 204, "an expired link can be revoked", revokeExpired.status);
  const twice = await qa.call(lead, "DELETE", `/share-links/${leadLink.id}`);
  t.ok([204, 409].includes(twice.status), "revoking twice is harmless", twice.status);
  // every unknown, expired or revoked token answers the same 404
  const all404 = [unknown, expired, revokedPub, await x.pub(lt)];
  const bodies = all404.map((r) => JSON.stringify({ s: r.status, c: r.body?.code, m: r.body?.message, t: r.body?.title }));
  t.ok(new Set(bodies).size === 1 && all404.every((r) => r.status === 404), "unknown, expired and revoked tokens answer the same 404 (BR-56)", [...new Set(bodies)]);
  const pr = ctx.qa.problems().filter((p) => !/status of 404/.test(p.text)); // the browser logs the expected 404 itself
  t.ok(pr.length === 0, "the gone page has no console errors beyond the expected 404", pr.slice(0, 3));
  await ctx.close();
  ev[150] = { gone: goneText.slice(0, 80), bodies: [...new Set(bodies)] };
}

// =====================================================================================  QA-S-151
{
  const t = T[151];
  const live = await qa.must(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, label: "Suspend me" });
  const willExpire = await qa.must(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id, label: "Expires while off", expiresAt: inDays(3) });
  const lt = tokenOf(live.url);
  t.ok((await x.pub(lt)).status === 200, "the link opens before");
  const orgBefore = await qa.must(lead, "GET", `/orgs/${org.id}`);
  const off = await qa.call(lead, "PATCH", `/orgs/${org.id}`, { settings: { publicLinksAllowed: false } });
  t.ok(off.status === 200, "the owner turns public links off", off.status);
  const orgOff = await qa.must(lead, "GET", `/orgs/${org.id}`);
  t.ok(JSON.stringify(orgOff.settings?.numberFormat) === JSON.stringify(orgBefore.settings?.numberFormat), "a partial settings PATCH keeps the other settings (number format)", { before: orgBefore.settings?.numberFormat, after: orgOff.settings?.numberFormat });
  const susp = await x.pub(lt);
  t.ok(susp.status === 404, "the link answers 404 while public links are off", susp.status);
  const listed = (await qa.must(lead, "GET", `/boqs/${boqId}/share-links`)).find((l) => l.id === live.id);
  t.ok(listed.status === "suspended", "it is listed as suspended (SL4)", listed.status);
  const create = await qa.call(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id });
  t.ok(create.status === 409 && create.body?.code === "public_links_off", "creating answers 409 public_links_off", { status: create.status, code: create.body?.code });
  const ctx = await qa.signedInContext(browser, null);
  const vp = await ctx.newPage();
  await vp.goto(`${qa.APP}/s/${lt}`);
  t.ok(await vp.getByTestId("share-gone").waitFor({ timeout: 30_000 }).then(() => true, () => false), "the visitor's page says the link is not available");
  await ctx.close();
  // the UI share dialog while off
  const lctx = await qa.signedInContext(browser, lead);
  const lp = await lctx.newPage();
  await lp.goto(`${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boqId}?tab=sheet`);
  await lp.getByTestId("share-boq").click();
  await lp.getByTestId("share-dialog").waitFor();
  await qa.shot(lp, "QA-S-151-dialog-off");
  const createBtn = lp.getByTestId("share-create");
  const offered = (await createBtn.count()) > 0 && (await createBtn.isEnabled());
  let uiMsg = "";
  if (offered) { await createBtn.click(); await lp.waitForTimeout(1500); uiMsg = (await lp.locator('[role="alert"]').allInnerTexts()).join(" "); await qa.shot(lp, "QA-S-151-create-while-off"); }
  t.ok(!offered || /off|not allowed|turned off|disabled/i.test(uiMsg), "the dialog says public links are off (no silent failure)", offered ? uiMsg.slice(-200) : "create hidden/disabled");
  await lctx.close();
  // an expiry passes while off
  qa.sql(`UPDATE share_links SET expires_at = now() - interval '1 minute' WHERE id = ${qa.quote(willExpire.id)}`);
  const on = await qa.call(lead, "PATCH", `/orgs/${org.id}`, { settings: { publicLinksAllowed: true } });
  t.ok(on.status === 200, "public links on again", on.status);
  t.ok((await x.pub(lt)).status === 200, "the link works again (SL5)");
  t.ok((await x.pub(tokenOf(willExpire.url))).status === 404, "a link that expired meanwhile stays gone");
  const st = (await qa.must(lead, "GET", `/boqs/${boqId}/share-links`)).find((l) => l.id === willExpire.id);
  t.ok(st.status === "expired", "and is listed expired", st.status);
  const nonAdmin = await qa.call(est, "PATCH", `/orgs/${org.id}`, { settings: { publicLinksAllowed: false } });
  t.ok([403, 404].includes(nonAdmin.status), "a member can't switch public links off", nonAdmin.status);
}

// =====================================================================================  QA-S-152
{
  const t = T[152];
  await qa.must(lead, "PATCH", `/orgs/${org.id}`, { settings: { approvalRequired: true } });
  boq = await x.boqOf(lead, boqId);
  const working = boq.currentRevision;
  const estRev = await qa.must(est, "GET", `/boqs/${boqId}`);
  t.ok(estRev.currentRevision.permissions?.shareWorking === false, "the estimator's revision permissions say shareWorking false", estRev.currentRevision.permissions?.shareWorking);
  const e1 = await qa.call(est, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: working.id });
  t.ok(e1.status === 403 && e1.body?.code === "approval_required_for_share" && e1.body?.details?.required === "approver", "estimator sharing the working version: 403 approval_required_for_share (required: approver)", { status: e1.status, code: e1.body?.code, details: e1.body?.details });
  const a1 = await qa.call(appr, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: working.id, label: "approver working" });
  t.ok(a1.status === 201, "the approver shares the working version", a1.status);
  const l1 = await qa.call(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: working.id });
  t.ok(l1.status === 201, "the lead shares the working version", l1.status);
  const eA = await qa.call(est, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id });
  const eL = await qa.call(est, "POST", `/boqs/${boqId}/share-links`, { mode: "latest_issued" });
  t.ok(eA.status === 201 && eL.status === 201, "the estimator shares saved A and 'latest saved'", [eA.status, eL.status]);
  const v1 = await qa.call(viewer, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id });
  t.ok(v1.status === 403, "a viewer can't share (J15)", v1.status);
  // shareOnlySavedVersions
  await qa.must(lead, "PATCH", `/orgs/${org.id}`, { settings: { shareOnlySavedVersions: true } });
  const so = await Promise.all([lead, est, appr].map((who) => qa.call(who, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: working.id })));
  t.ok(so.every((r) => r.status === 403 && r.body?.code === "saved_versions_only"), "with shareOnlySavedVersions anyone sharing the working version: 403 saved_versions_only", so.map((r) => `${r.status} ${r.body?.code}`));
  const soA = await qa.call(est, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned", revisionId: savedA.id });
  t.ok(soA.status === 201, "saved A still shares", soA.status);
  const noRevision = await qa.call(lead, "POST", `/boqs/${boqId}/share-links`, { mode: "pinned" });
  t.ok(noRevision.status === 403 || noRevision.status === 400 || noRevision.status === 409, "a pinned link without revisionId (defaults to the working version) is refused too", { status: noRevision.status, code: noRevision.body?.code });
  t.ok((await x.pub(tokenOf(a1.body.url))).status === 200, "links made before the switch keep working (known limitation)");
  await qa.must(lead, "PATCH", `/orgs/${org.id}`, { settings: { shareOnlySavedVersions: false, approvalRequired: false } });
  // a BoQ without a run
  const noRun = await qa.createBoq(lead, project.id, "No run yet");
  const nr = await qa.call(lead, "POST", `/boqs/${noRun.id}/share-links`, { mode: "pinned", revisionId: noRun.currentRevision.id });
  t.ok(nr.status === 409 && nr.body?.code === "no_run", "sharing a version without a run: 409 no_run", { status: nr.status, code: nr.body?.code });
  const nrLatest = await qa.call(lead, "POST", `/boqs/${noRun.id}/share-links`, { mode: "latest_issued" });
  t.ok(nrLatest.status === 201, "a 'latest saved' link of a BoQ with nothing saved is allowed (shows nothing until saved)", nrLatest.status);
  if (nrLatest.status === 201) {
    const pg = await x.pub(tokenOf(nrLatest.body.url));
    t.ok(pg.status === 200 && pg.body.revisionLabel === null, "…and its page says nothing is saved yet", { status: pg.status, label: pg.body?.revisionLabel });
    const pgl = await x.pub(tokenOf(nrLatest.body.url), "/lines");
    t.ok([200, 404].includes(pgl.status) && (pgl.status === 404 || (pgl.body.items ?? []).length === 0), "…and lists no lines", pgl.status);
  }
  // an archived BoQ
  const arch = await qa.createBoq(lead, project.id, "To archive");
  await x.generate(lead, arch.currentRevision.id);
  const archLink = await qa.must(lead, "POST", `/boqs/${arch.id}/share-links`, { mode: "pinned", revisionId: arch.currentRevision.id, label: "before archive" });
  const ar = await qa.call(lead, "POST", `/boqs/${arch.id}/archive`, {});
  t.ok(ar.status < 300, "the BoQ is archived", ar.status);
  const ac = await qa.call(lead, "POST", `/boqs/${arch.id}/share-links`, { mode: "latest_issued" });
  t.ok(ac.status === 409 && ac.body?.code === "boq_archived", "creating on an archived BoQ: 409 boq_archived", { status: ac.status, code: ac.body?.code });
  const ae = await qa.call(lead, "PATCH", `/share-links/${archLink.id}`, { label: "edited" });
  t.ok(ae.status === 409 && ae.body?.code === "boq_archived", "editing its link: 409 boq_archived", { status: ae.status, code: ae.body?.code });
  const arv = await qa.call(appr, "DELETE", `/share-links/${archLink.id}`);
  t.ok(arv.status === 204, "revoking its link works (D100)", arv.status);
}

// =====================================================================================  QA-S-153
{
  const t = T[153];
  const p2link = await qa.must(lead, "POST", `/boqs/${boq2.id}/share-links`, { mode: "pinned", revisionId: boq2.currentRevision.id, label: "P2 link", expiresAt: inDays(7) });
  const admin = await x.member(lead, org.id, null, "qa-exp-sh-admin", null, "admin");
  const all = await qa.must(admin, "GET", `/orgs/${org.id}/share-links`);
  const mine = await qa.must(lead, "GET", `/orgs/${org.id}/share-links`);
  const expectedCount = Number(qa.sql(`SELECT count(*) FROM share_links s JOIN boqs b ON b.id = s.boq_id JOIN projects p ON p.id = b.project_id WHERE p.org_id = ${qa.quote(org.id)}`));
  t.ok(all.length === expectedCount && mine.length === expectedCount, "every share link of the org's BoQs is listed (owner and admin)", { admin: all.length, owner: mine.length, db: expectedCount });
  const projects = new Set(all.map((l) => l.projectId));
  t.ok(projects.size >= 2 && all.every((l) => l.boqName && l.projectName && l.createdBy?.name && l.status && "expiresAt" in l), "each with its project, BoQ, creator, expiry and state", { projects: projects.size, sample: { boq: all[0]?.boqName, by: all[0]?.createdBy?.name, status: all[0]?.status } });
  const estList = await qa.call(est, "GET", `/orgs/${org.id}/share-links`);
  t.ok([403, 404].includes(estList.status), "a member (estimator) can't list the org's links", estList.status);
  const outsider = await qa.person("qa-exp-sh-out");
  const outList = await qa.call(outsider, "GET", `/orgs/${org.id}/share-links`);
  t.ok([403, 404].includes(outList.status), "another org's user can't list them", outList.status);
  // UI: the admin revokes the P2 link from /{org}/settings/shares
  const ctx = await qa.signedInContext(browser, admin);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${org.slug}/settings/shares`);
  await page.getByTestId("org-share-links").waitFor({ timeout: 60_000 });
  await page.locator('[data-testid="share-link"]').first().waitFor({ timeout: 30_000 });
  const rowsUi = await page.locator('[data-testid="share-link"]').count();
  t.ok(rowsUi === expectedCount, "the page lists every link", { ui: rowsUi, db: expectedCount });
  const row = page.locator('[data-testid="share-link"][data-label="P2 link"]');
  const rowText = await row.innerText();
  t.ok(rowText.includes("Exp Secret") && rowText.includes("Lena Lead"), "a row names its BoQ and creator", rowText.replace(/\s+/g, " ").slice(0, 160));
  await qa.shot(page, "QA-S-153-org-links");
  await row.getByTestId("share-revoke").click();
  await page.getByTestId("share-revoke-confirm").click();
  await page.waitForFunction(() => document.querySelector('[data-testid="share-link"][data-label="P2 link"]')?.getAttribute("data-status") === "revoked", null, { timeout: 15_000 }).catch(() => {});
  const status = (await qa.must(lead, "GET", `/boqs/${boq2.id}/share-links`)).find((l) => l.id === p2link.id).status;
  t.ok(status === "revoked", "revoking from the org page works", status);
  t.ok((await x.pub(tokenOf(p2link.url))).status === 404, "the revoked link answers 404");
  const audit = await qa.must(lead, "GET", `/projects/${project2.id}/audit`);
  const hit = (audit.items ?? audit).find((a) => /share_link\.revoked/.test(a.action) && (a.subjectId === p2link.id || JSON.stringify(a).includes(p2link.id)));
  t.ok(!!hit, "the revocation is audited (share_link.revoked)", (audit.items ?? audit).map((a) => a.action).slice(0, 6));
  const pr = ctx.qa.problems();
  t.ok(pr.length === 0, "no console or network problems on the org's share links page", pr.slice(0, 3));
  await ctx.close();
}

await browser.close();
ev.rateLimited = x.rateLimited.count;
await qa.evidence("QA-S-148-153-shares", ev);
let failed = false;
for (const id of [148, 149, 150, 151, 152, 153]) if (T[id].done() === "fail") failed = true;
process.exit(failed ? 1 : 0);
