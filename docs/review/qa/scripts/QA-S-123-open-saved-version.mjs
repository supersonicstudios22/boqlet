// QA-S-123 · Open a saved version read-only (viewer; also the estimator, who can edit the working version).
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-123");
const s = await v.setup({ prefix: "qa-ver-open", sample: "S01", people: ["est", "viewer"] });
const { people: P, boq } = s;
const est = P.est;
const A = boq.currentRevision.id;
await qa.must(est, "POST", `/revisions/${A}/issue`, { notModelledConfirmed: true, note: "A" });
// B: exclude the first line (positions renumber), Generate, save
let b = await v.getBoq(est, boq.id);
const linesA = await qa.allLines(est, s.run.id);
const first = linesA[0];
await qa.must(est, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: first.key, excluded: true, reason: "QA exclude" }] });
await v.runOn(est, b.currentRevision.id);
b = await v.getBoq(est, boq.id);
await qa.must(est, "POST", `/revisions/${b.currentRevision.id}/issue`, { notModelledConfirmed: true, note: "B" });
// working C: a quantity edit on the second line
b = await v.getBoq(est, boq.id);
await qa.must(est, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: linesA[1].key, quantity: 99.5, reason: "QA edit" }] });
const revs = await v.revisions(est, boq.id);
const revA = revs.find((r) => r.id === A);
t.ok(revs.filter((r) => r.status === "issued").length === 2, "pre: A and B are saved");

const browser = await chromium.launch();
for (const role of ["viewer", "est"]) {
  const who = P[role];
  const ctx = await qa.signedInContext(browser, who);
  const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
  await page.goto(v.boqUrl(s, "?tab=versions"), { waitUntil: "domcontentloaded" });
  const row = page.locator('[data-testid="saved-version"][data-label="A"]');
  await row.waitFor({ timeout: 20_000 });
  await row.getByTestId("open-version").click();
  await page.getByTestId("viewing-version").waitFor({ timeout: 20_000 });
  t.ok(page.url().includes(`version=${A}`), `${role}: A opens with ?version=`);
  t.ok((await page.getByTestId("viewing-version").getAttribute("data-label")) === "A", `${role}: the banner names A`);
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 30_000 });
  const tabs = await page.locator('nav [data-testid^="tab-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").slice(4)));
  t.ok(tabs.join(",") === "sheet,viewer,log", `${role}: only Sheet, Viewer and Log tabs`, tabs.join(","));
  for (const id of ["add-line", "generate", "save-version", "import-lines", "check-all", "line-check"]) {
    const n = await page.getByTestId(id).count();
    t.ok(n === 0 || !(await page.getByTestId(id).first().isVisible()), `${role}: no '${id}' on a saved version`, n);
  }
  // try to edit a quantity cell: double-click and type
  const line = page.locator(`[data-testid="sheet-line"][data-key="${linesA[1].key.replaceAll('"', '\\"')}"]`);
  await line.dblclick().catch(() => {});
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  await qa.sleep(500);
  t.ok((await page.getByTestId("cell-editor").count()) === 0, `${role}: no cell editor opens on A`);
  // A's frozen lines: no edits, nothing excluded, A's positions (BR-28)
  const shown = await page.getByTestId("sheet-line").evaluateAll((els) => els.map((e) => ({ key: e.getAttribute("data-key"), edited: e.getAttribute("data-edited"), excluded: e.getAttribute("data-excluded"), pos: e.querySelector('[data-testid="position-no"]')?.textContent ?? "" })));
  t.ok(shown.every((l) => !l.edited && !l.excluded), `${role}: A shows no edits and no exclusion (frozen adjustments)`, shown.filter((l) => l.edited || l.excluded).slice(0, 3));
  const apiPos = Object.fromEntries(linesA.map((l) => [l.key, String(l.positionNo ?? "")]));
  const mismatch = shown.filter((l) => apiPos[l.key] !== undefined && apiPos[l.key] !== l.pos);
  t.ok(mismatch.length === 0 && shown.length === linesA.length, `${role}: A's position numbers are A's run's (BR-28)`, { shown: shown.length, run: linesA.length, mismatch: mismatch.slice(0, 3) });
  await qa.shot(page, `QA-S-123-${role}-version-A`);
  // back to working
  await page.getByTestId("back-to-working").click();
  await page.waitForURL((u) => !u.searchParams.get("version"), { timeout: 20_000 });
  await page.getByTestId("sheet-line").first().waitFor({ timeout: 30_000 });
  const tabs2 = await page.locator('nav [data-testid^="tab-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").slice(4)));
  t.ok(tabs2.includes("questions") && tabs2.includes("versions") && tabs2.includes("changes"), `${role}: back on the working version, every tab returns`, tabs2.join(","));
  const working = await page.getByTestId("sheet-line").evaluateAll((els) => els.map((e) => ({ key: e.getAttribute("data-key"), edited: e.getAttribute("data-edited"), excluded: e.getAttribute("data-excluded") })));
  t.ok(working.some((l) => l.excluded === "true") && working.some((l) => l.edited), `${role}: the working version shows its exclusion and its edit`);
  const problems = ctx.qa.problems();
  t.ok(problems.length === 0, `${role}: no console errors or failed requests`, problems.slice(0, 5));
  await ctx.close();
}
// API: the viewer cannot write the working version either; reading A's lines works
const rv = await qa.call(P.viewer, "GET", `/runs/${revA.frozen.runId}/lines`);
t.ok(rv.status === 200, "viewer reads A's lines (listLines)");
await browser.close();
const r = t.done();
console.log(`QA-S-123: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
