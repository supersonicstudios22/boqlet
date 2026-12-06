// QA-S-135 · Non-blocking overlaps by the federation preset (library_editor, estimator; UI Playwright).
// A library editor publishes a federation preset with overlapBlocking off; in a copy of "Fed F01" (same project, so the
// same answers: every duplicate and the alignment answered) the estimator chooses it in the Setup tab and generates.
// Expected: the run is complete; the open overlap is listed to check (BR-31), never hidden; no quantity moves.
import * as fed from "./QA-S-133-139-fed-lib.mjs";
const { qa } = fed;

const t = qa.checks("QA-S-135");
const { chromium } = fed.pw();
const f = await fed.fedOrg();
await fed.seed(f);
const { est } = f;
const libed = await fed.libEditor(f);
const P = await fed.fedProject(f, "Fed F01 overlaps", [["S07", "architecture", "S07 ARC"], ["S08", "structure", "S08 STR"]]);

// ---------------------------------------------------------- "Fed F01" with every duplicate and the alignment answered
const A = await qa.createBoq(est, P.project.id, "Fed F01");
const runA1 = await fed.generate(est, A.currentRevision.id);
const qA1 = await fed.questions(est, runA1.id);
const pick = (q) => q.kind === "duplicate_conflict" ? "structure" : q.kind === "alignment" ? "align"
  : q.suggestion ?? q.answer?.options?.find((o) => o.recommended)?.value ?? q.candidates?.[0] ?? "unspecified";
const toAnswer = qA1.filter((q) => q.kind === "duplicate_conflict" || q.kind === "alignment" || q.blocking);
const up = await fed.decide(est, P.project.id, qA1, Object.fromEntries(toAnswer.map((q) => [q.id, pick(q)])));
t.ok(up.status === 200, `the ${qA1.filter((q) => q.kind === "duplicate_conflict").length} duplicates, the alignment and the other blocking questions answered`, up.status);
const runA2 = await fed.generate(est, A.currentRevision.id);
const qA2 = await fed.questions(est, runA2.id);
const overlapA = qA2.filter((q) => q.kind === "overlap");
t.ok(runA2.status === "needs_input" && overlapA.length > 0 && overlapA.every((q) => q.blocking), "Fed F01 with the default federation settings: the overlap blocks (needs_input)", { status: runA2.status, overlaps: overlapA.map((q) => [q.id, q.blocking]) });

// ------------------------------------------------------------------- the library editor's federation preset
const list = await qa.must(libed, "GET", `/orgs/${f.org.id}/presets?kind=federation`);
const sys = (list.items ?? list).find((p) => p.slug === "federation-default");
t.ok(!!sys?.latestPublishedVersion, "the system federation preset is listed for the library editor", sys?.slug);
const preset = await qa.must(libed, "POST", `/orgs/${f.org.id}/presets`, { kind: "federation", name: `QA FED non-blocking overlaps ${qa.RUN}`, start: { mode: "copy", fromVersionId: sys.latestPublishedVersion.id } });
const pinfo = await qa.must(libed, "GET", `/presets/${preset.id}`);
const draftRes = await qa.call(libed, "GET", `/preset-versions/${pinfo.draft.id}`);
const doc = draftRes.body.doc;
t.ok(doc && doc.overlapBlocking !== false, "the copied draft blocks on overlaps (the default)", doc?.overlapBlocking);
const etag = draftRes.headers.get("etag");
const saved = await qa.call(libed, "PUT", `/presets/${preset.id}/draft`, { doc: { ...doc, overlapBlocking: false } }, etag ? { headers: { "If-Match": etag } } : {});
t.ok(saved.status === 200, "the draft with overlapBlocking false is saved", `${saved.status} ${fed.code(saved)}`);
const pub = await qa.call(libed, "POST", `/presets/${preset.id}/publish`, { changeNote: "overlaps do not block" });
t.ok(pub.status === 200, "the library editor publishes it", `${pub.status} ${fed.code(pub)}`);
const published = (await qa.must(libed, "GET", `/presets/${preset.id}`)).latestPublishedVersion;

// ------------------------------------------------------------------ the copy: chosen in the Setup tab, Generate
const B = await qa.createBoq(est, P.project.id, "Fed F01 non-blocking");
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await ctx.newPage();
page.setDefaultTimeout(60_000);
const url = (q = "") => `${qa.APP}/${f.org.slug}/projects/${P.project.id}/boqs/${B.id}${q}`;
await page.goto(url("?tab=setup"), { waitUntil: "domcontentloaded" });
await page.getByTestId("setup-advanced").waitFor();
await page.getByTestId("setup-advanced").locator("summary").click();
const fedSelect = page.getByTestId("setup-advanced").locator("select").first();
const opts = await fedSelect.locator("option").evaluateAll((os) => os.map((o) => ({ v: o.value, l: o.textContent })));
const mine = opts.find((o) => o.l?.includes(`QA FED non-blocking overlaps ${qa.RUN}`));
t.ok(!!mine, "the Setup tab offers the new federation preset", opts.map((o) => o.l));
await fedSelect.selectOption(mine.v);
await page.waitForTimeout(2500);
let b = await fed.getBoq(est, B.id);
t.ok(b.currentRevision.inputs.federationVersionId === published.id, "the copy's working version uses the preset's published version", b.currentRevision.inputs.federationVersionId);
await qa.shot(page, "QA-S-135-setup-federation");
await page.goto(url(), { waitUntil: "domcontentloaded" });
await page.getByTestId("generate").click();
const until = Date.now() + fed.RUN_TIMEOUT;
let runB;
for (;;) {
  b = await fed.getBoq(est, B.id);
  runB = b.currentRevision.currentRun;
  if (runB && !["queued", "running"].includes(runB.status)) break;
  if (Date.now() > until) throw new Error("run B did not finish");
  await qa.sleep(2000);
}
t.ok(runB.status === "complete", "1: with overlapBlocking off the run is complete", runB.status);
const qB = await fed.questions(est, runB.id);
const overlapB = qB.filter((q) => q.kind === "overlap");
t.ok(overlapB.length === overlapA.length && overlapB.every((q) => !q.blocking && !q.decision), "1: the same overlap is still asked, not blocking and unanswered (never hidden)", overlapB.map((q) => [q.id, q.blocking]));
const wB = await fed.warnings(est, runB.id);
const overlapW = wB.filter((w) => w.code === "federation_overlap");
t.ok(overlapW.length === overlapB.length, "1: a federation_overlap warning flags the possible double count", overlapW.map((w) => w.message));

// 2. The header
await page.goto(url(), { waitUntil: "domcontentloaded" });
await page.getByTestId("current-run").waitFor();
await page.waitForTimeout(1500);
const header = (await page.getByTestId("boq-header").innerText()).replace(/\s+/g, " ");
await qa.shot(page, "QA-S-135-header");
const complete = await page.getByTestId("run-complete").count();
const toCheck = page.getByTestId("models-to-check");
const toCheckText = (await toCheck.count()) ? (await toCheck.textContent()) : null;
t.ok(complete === 1, "2: the header says complete", header.slice(0, 200));
t.ok(!!toCheckText, "2: the header lists the open questions left to check (link to the questions)", toCheckText);
// Is the overlap itself named in the header, or among the sheet's warnings at the top?
const namesOverlap = /overlap|counted twice|IfcSlab/i.test(header);
console.log(`INFO header text: ${header.slice(0, 400)}`);
await page.goto(url("?tab=sheet"), { waitUntil: "domcontentloaded" });
await page.getByTestId("sheet-line").first().waitFor({ timeout: 120_000 });
const bar = page.getByTestId("warnings-bar");
let warnText = "";
let warnBarText = "";
if (await bar.count()) {
  // Closed, the warnings are one button ("18 warnings") in the tabs row; open, the list shows above the sheet.
  warnBarText = (await bar.innerText()).replace(/\s+/g, " ");
  await bar.click();
  await page.getByTestId("warnings-list").waitFor();
  warnText = (await page.getByTestId("warning-message").allInnerTexts()).join(" | ");
}
console.log(`INFO warnings toggle: ${warnBarText}`);
await qa.shot(page, "QA-S-135-sheet-warnings");
t.ok(namesOverlap || /counted twice/i.test(warnText), "2: the open overlap is shown to check (named in the header or the warnings at the top of the sheet)", { header: namesOverlap, warnings: warnText.slice(0, 300) });
console.log(`INFO overlap named in the header itself: ${namesOverlap}; warnings bar: ${warnText.slice(0, 300)}`);
// The Questions tab, filtered to the overlap
await page.goto(url("?tab=questions"), { waitUntil: "domcontentloaded" });
await page.getByTestId("questions-tab").waitFor();
await page.getByTestId("questions-kind").selectOption("overlap");
await page.waitForTimeout(800);
const shownOverlap = await page.locator("[data-testid=question-row]").evaluateAll((rs) => rs.map((r) => r.getAttribute("data-question-id")));
t.ok(overlapB.every((q) => shownOverlap.includes(q.id)), "2: the Questions tab lists the open overlap", shownOverlap);
await qa.shot(page, "QA-S-135-questions-overlap");

// Quantities: the setting changes only whether the question blocks
const la = fed.lineMap(await fed.runLines(est, runA2.id)), lb = fed.lineMap(await fed.runLines(est, runB.id));
const d = fed.diffLines(la, lb);
t.ok(d.added.length + d.removed.length + d.changed.length === 0, "no line differs between the blocking and the non-blocking run", d);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, page errors, failed requests or 5xx", problems.slice(0, 5));
await qa.evidence("QA-S-135-nonblocking", { runA2: runA2.status, runB: runB.status, overlaps: overlapB.map((q) => ({ id: q.id, blocking: q.blocking })), header, toCheckText, warnText: warnText.slice(0, 500) });
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
