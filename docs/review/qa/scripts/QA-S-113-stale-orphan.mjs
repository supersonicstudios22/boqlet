// QA-S-113 · Stale and orphan edits after a model change. S05 v1 → v2 made from S05 by this script (IfcOpenShell):
// the three "Foundation - Concrete (435mm)" walls removed (their line vanishes) and one window with its opening
// removed from an exterior brick wall (that wall line's engine quantity moves +4.4 %, > 0.5 %). Quantity edits on both
// lines; use v2, Generate: the wall line is marked stale and a non-blocking `stale_override` question asks whether the
// edit holds (BR-09, D-36), worded right (G-035); "keep" holds until the value moves again; the vanished line's edit is
// an `orphan_override` question; restoring that edit clears it.
import { chromium } from "playwright";
import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as qa from "./lib/qa.mjs";
import { sheetFixture, newBoq, sheetUrl, regenerate } from "./QA-S-sheet-fixture.mjs";

const t = qa.checks("QA-S-113");
const f = await sheetFixture();
const who = f.est;
const dir = path.join(os.tmpdir(), `qa-s-113-${qa.RUN}`);
await mkdir(dir, { recursive: true });
const v2Path = path.join(dir, "S05-v2-qa.ifc");
const py = spawnSync(path.join(qa.ROOT, "engine", ".venv", "Scripts", "python.exe"), ["-I", "-c", `
import sys, ifcopenshell, ifcopenshell.api
f = ifcopenshell.open(sys.argv[1])
for w in [w for w in f.by_type("IfcWall") if "Foundation - Concrete (435mm)" in (w.ObjectType or "")]:
    ifcopenshell.api.run("root.remove_product", f, product=w)
done = False
for w in [w for w in f.by_type("IfcWall") if "Exterior - Brick on Block" in (w.ObjectType or "")]:
    for rel in list(w.HasOpenings):
        op = rel.RelatedOpeningElement
        fills = [r.RelatedBuildingElement for r in op.HasFillings]
        if fills and fills[0].is_a("IfcWindow"):
            ifcopenshell.api.run("root.remove_product", f, product=fills[0])
            ifcopenshell.api.run("root.remove_product", f, product=op)
            done = True
            break
    if done: break
f.write(sys.argv[2])
`, qa.samplePath("S05"), v2Path], { encoding: "utf8" });
t.ok(py.status === 0, "S05 v2 is written (IfcOpenShell)", py.stderr?.slice(-300));

const { boq, run } = await newBoq(f, "Stale", who);
const lines = await qa.allLines(who, run.id);
const wall = lines.find((l) => l.key === "walls | Exterior - Brick on Block | True |  | m2");
const gone = lines.find((l) => l.key === "walls | Foundation - Concrete (435mm) | True |  | m2");
await qa.must(who, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [
  { lineKey: wall.key, quantity: 270, reason: "QA: wall measured on site" },
  { lineKey: gone.key, quantity: 13, reason: "QA: foundation checked" },
] });
// v2 of the fixture's model (waits for the shared parse queue)
const up = await qa.uploadVersion(f.owner, f.model.id, v2Path, "S05-v2-qa.ifc");
const v2 = await qa.waitVersion(f.owner, up.version.id, 2_400_000);
t.ok(v2.status === "ready", "v2 is parsed", v2.status);
const rev = (await qa.must(who, "GET", `/boqs/${boq.id}`)).currentRevision;
const upd = await qa.call(who, "PATCH", `/revisions/${rev.id}`, { inputs: { models: [{ modelId: f.model.id, modelVersionId: v2.id, discipline: "architecture" }] } });
t.ok(upd.status === 200, "the BoQ uses v2", { status: upd.status, code: upd.body?.code });
let run2 = await regenerate(who, boq.id);
let l2 = await qa.allLines(who, run2.id);
let qs = await qa.must(who, "GET", `/runs/${run2.id}/questions`);
const w2 = l2.find((l) => l.key === wall.key);
t.ok(w2?.quantity === 270 && w2?.overridden?.stale === true && w2.overridden.engineQuantity > wall.quantity * 1.005, "the edited wall line keeps its edit and is marked stale (engine moved > 0.5 %)", w2?.overridden);
const stale = qs.find((q) => q.kind === "stale_override");
t.ok(!!stale && stale.blocking === false, "a non-blocking stale_override question asks whether the edit holds", stale && { id: stale.id, blocking: stale.blocking });
t.ok(!!stale && /267\.16/.test(stale.message) && /278\.86|278\.9/.test(stale.message) && /270/.test(stale.message) && /still applies/.test(stale.message), "its wording names the engine's value then and now and the edit (G-035)", stale?.message);
const orphan = qs.find((q) => q.kind === "orphan_override");
t.ok(!!orphan && JSON.stringify(orphan).includes("Foundation - Concrete (435mm)"), "the vanished line's edit is an orphan_override question", orphan?.message);
t.ok(!l2.some((l) => l.key === gone.key), "the vanished line is not in the run (no ghost line)");
// UI: the sheet marks the stale line; the Questions tab words both
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, who);
const page = await ctx.newPage();
await page.goto(sheetUrl(f, boq));
await page.getByTestId("sheet-grid").waitFor({ timeout: 60_000 });
const row = page.locator(`[data-testid="sheet-line"][data-key="${wall.key}"]`);
await row.waitFor({ timeout: 30_000 });
const rowHtml = await row.evaluate((r) => ({ edited: r.getAttribute("data-edited"), stale: r.getAttribute("data-stale"), text: r.innerText.replace(/\s+/g, " ") }));
t.ok(rowHtml.stale === "true" || /stale|moved|changed/i.test(await row.innerHTML()), "the sheet marks the stale line", rowHtml);
await qa.shot(page, "QA-S-113-stale-line");
await page.getByTestId("tab-questions").click();
await page.waitForTimeout(2500);
const qtext = (await page.locator("main").innerText()).replace(/\s+/g, " ");
t.ok(/Exterior - Brick on Block/.test(qtext) && /Foundation - Concrete \(435mm\)/.test(qtext), "the Questions tab lists both", qtext.slice(0, 300));
t.ok(!/walls \| Foundation/.test(qtext), "the orphan question names the line, not its raw key", (qtext.match(/.{60}walls \| Foundation.{60}/) ?? [""])[0]);
await qa.shot(page, "QA-S-113-questions");
// "keep": answered, the next run doesn't ask; the edit stays
await qa.must(who, "POST", `/projects/${f.project.id}/decisions`, { decisions: [{ questionId: stale.id, kind: "stale_override", answer: "keep" }] });
run2 = await regenerate(who, boq.id);
l2 = await qa.allLines(who, run2.id);
qs = await qa.must(who, "GET", `/runs/${run2.id}/questions`);
const kept = qs.find((q) => q.kind === "stale_override" && q.id === stale.id);
t.ok((!kept || kept.answer?.value === "keep" || kept.decision) && l2.find((l) => l.key === wall.key)?.quantity === 270 && !l2.find((l) => l.key === wall.key)?.overridden?.stale, "after \"keep\" the edit holds and the line is no longer stale", { kept: kept && { decision: !!kept.decision }, ov: l2.find((l) => l.key === wall.key)?.overridden });
// 3. restore the other line: the orphan question goes
const o = (await qa.must(who, "GET", `/boqs/${boq.id}/overrides`)).find((x) => x.lineKey === gone.key);
await qa.must(who, "POST", `/boqs/${boq.id}/overrides/batch`, { removeOverrideLineKeys: [gone.key] });
run2 = await regenerate(who, boq.id);
qs = await qa.must(who, "GET", `/runs/${run2.id}/questions`);
t.ok(!!o && !qs.some((q) => q.kind === "orphan_override"), "restoring the vanished line's edit clears the orphan question");
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 4));
await qa.evidence("QA-S-113-questions", { stale: stale && { id: stale.id, message: stale.message }, orphan: orphan && { id: orphan.id, message: orphan.message } });
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
