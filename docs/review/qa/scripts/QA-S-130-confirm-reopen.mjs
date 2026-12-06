// QA-S-130 · Confirm and reopen; a confirmed BoQ refuses every write (sweep of the BoQ's write operations of
// packages/api/openapi.yaml); saved versions, exports and share links keep working; archive and restore a confirmed BoQ.
// Approval off (qa-ver-off), then approval on (an approver confirms, footnote ²).
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-130");
const s = await v.setup({ prefix: "qa-ver-cf", sample: "S01", people: ["lead", "est", "appr", "viewer"] });
const { owner, people: P, boq, project } = s;
const est = P.est;
// A saved, then a changed working version (edit + Generate), a manual line, a share link of A and an export
const A = boq.currentRevision.id;
await qa.must(est, "POST", `/revisions/${A}/issue`, { notModelledConfirmed: true, note: "A" });
const lines = await qa.allLines(est, s.run.id);
const edited = await qa.must(est, "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: lines[0].key, quantity: 5.5, reason: "QA" }] });
const overrideId = edited.overrides[0].id;
const manual = await qa.must(est, "POST", `/boqs/${boq.id}/manual-items`, { item: { id: "qa-prelims", description: "Preliminaries", unit: "item", quantity: 1, kind: "preliminary" } });
let b = await v.getBoq(est, boq.id);
const W = b.currentRevision.id;
await v.runOn(est, W);
b = await v.getBoq(est, boq.id);
t.ok((b.currentRevision.pendingChanges ?? []).length === 0, "pre: the working version B has a finished run and nothing pending");
const share = await qa.must(est, "POST", `/boqs/${boq.id}/share-links`, { mode: "pinned", revisionId: A, label: "A for client" });
const shareLatest = await qa.must(est, "POST", `/boqs/${boq.id}/share-links`, { mode: "latest_issued", label: "latest" });
const token = share.url.split("/s/")[1];
const tokenLatest = shareLatest.url.split("/s/")[1];
const frozenA = (await v.revisions(est, boq.id)).find((r) => r.id === A).frozen.exportIds[0];
await v.waitExport(est, frozenA);
const xlsx = await v.runXlsx(est, b.currentRevision.currentRun.id);

// 1. Confirm: who may
for (const role of ["est", "appr", "viewer"]) {
  const r = await qa.call(P[role], "POST", `/boqs/${boq.id}/confirm`, { notModelledConfirmed: true });
  t.ok(r.status === 403, `${role} cannot confirm (approval off)`, `${r.status} ${v.code(r)}`);
  const perm = (await v.getBoq(P[role], boq.id)).currentRevision.permissions.confirm;
  t.ok(perm === false, `${role}'s confirm permission is false`, perm);
}
const noTick = await qa.call(P.lead, "POST", `/boqs/${boq.id}/confirm`, {});
t.ok(noTick.status === 400, "confirm of a changed version without the tick: 400", `${noTick.status} ${v.code(noTick)}`);
// The lead confirms in the UI
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, P.lead);
const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
await page.goto(v.boqUrl(s), { waitUntil: "domcontentloaded" });
await page.getByTestId("boq-header").waitFor();
if (await page.getByTestId("confirm-boq").count() === 0 || !(await page.getByTestId("confirm-boq").first().isVisible())) {
  await page.getByTestId("boq-menu").click();
}
await page.getByTestId("confirm-boq").first().click();
const dlg = page.getByTestId("save-version-dialog");
await dlg.waitFor();
t.ok((await dlg.getAttribute("data-mode")) === "confirm", "the confirm dialog opens");
await dlg.getByTestId("version-note").fill("Final for tender");
await dlg.getByTestId("save-not-modelled-tick").check();
await dlg.getByTestId("save-version-submit").click();
await dlg.waitFor({ state: "hidden" });
b = await v.getBoq(owner, boq.id);
const revs = await v.revisions(owner, boq.id);
t.ok(b.status === "confirmed" && b.confirmedBy?.id === P.lead.id, "the BoQ is confirmed by the lead", b.status);
const final = revs.find((r) => r.id === W);
t.ok(final?.status === "issued" && final.label === "B" && final.issueNote === "Final for tender", "confirm saved the changed working version first as B", { status: final?.status, label: final?.label });
t.ok(revs.every((r) => r.status === "issued"), "no new working version is opened by confirming (BR-21)", revs.map((r) => `${r.label}:${r.status}`));
t.ok(b.currentRevision.id === W && b.latestIssuedRevisionId === W, "the BoQ shows B");
t.ok(v.audit(project.id, "boq.confirmed").length === 1, "boq.confirmed audited");
t.ok((await v.notifications(est)).some((n) => n.kind === "boq.confirmed"), "members are told");
await page.reload({ waitUntil: "domcontentloaded" });
await page.getByTestId("boq-header").waitFor();
t.ok(await page.getByTestId("reopen-boq").isVisible(), "UI: the lead sees Reopen");
t.ok((await page.getByTestId("generate").count()) === 0 && (await page.getByTestId("save-version").count()) === 0, "UI: no Generate or Save on a confirmed BoQ");
await qa.shot(page, "QA-S-130-confirmed");

// 2. Every write refused: the sweep (as the lead, the estimator and the owner)
const qs = await v.questions(est, b.currentRevision.currentRun.id);
const decisionsBefore = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
const writes = (rev) => [
  ["applyLineEdits", "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: lines[1].key, quantity: 2, reason: "x" }] }],
  ["applyLineEdits(remove)", "POST", `/boqs/${boq.id}/overrides/batch`, { removeOverrideLineKeys: [lines[0].key] }],
  ["setOverride", "POST", `/boqs/${boq.id}/overrides`, { lineKey: lines[1].key, description: "renamed" }],
  ["removeOverride", "DELETE", `/overrides/${overrideId}`, undefined],
  ["addManualItem", "POST", `/boqs/${boq.id}/manual-items`, { item: { id: "qa-extra", description: "Extra", unit: "item", quantity: 1, kind: "other" } }],
  ["updateManualItem", "PATCH", `/manual-items/${manual.id}`, { item: { id: "qa-prelims", description: "Prelims changed", unit: "item", quantity: 2, kind: "preliminary" } }],
  ["removeManualItem", "DELETE", `/manual-items/${manual.id}`, undefined],
  ["updateRevisionInputs", "PATCH", `/revisions/${rev}`, { inputs: { dictionaryVersionIds: [] } }],
  ["generateRun", "POST", `/revisions/${rev}/runs`, undefined],
  ["submitRevision", "POST", `/revisions/${rev}/submit`, { reviewerIds: [P.lead.id], notModelledConfirmed: true }],
  ["issueRevision", "POST", `/revisions/${rev}/issue`, { notModelledConfirmed: true }],
  ["reopenRevision", "POST", `/revisions/${rev}/reopen`, undefined],
  ["addReviewComment", "POST", `/revisions/${rev}/comments`, { text: "x" }],
  ["buildLineImport", "POST", `/boqs/${boq.id}/line-import/build`, { rows: [["Desc", "Unit", "Qty"], ["Fence", "m", "12"]], headerRow: 0, description: 0, unit: 1, quantity: 2 }],
  ["updateBoq(rename)", "PATCH", `/boqs/${boq.id}`, { name: "Renamed while confirmed" }],
  ["updateBoq(description)", "PATCH", `/boqs/${boq.id}`, { description: "changed" }],
  ["confirmBoq(again)", "POST", `/boqs/${boq.id}/confirm`, { notModelledConfirmed: true }],
];
const sweep = {};
const refused = (st) => st === 409 || st === 403;
async function multipart(who, route, bytes, name) {
  const form = new FormData(); form.append("file", new Blob([bytes]), name);
  const r = await fetch(`${qa.API}${route}`, { method: "POST", headers: { Cookie: who.cookie, Origin: qa.APP }, body: form });
  const text = await r.text(); let body = {}; try { body = JSON.parse(text); } catch { /* */ }
  return { status: r.status, body };
}
async function sweepAs(role, who, rev, tag) {
  for (const [op, m, route, body] of writes(rev)) {
    const r = await qa.call(who, m, route, body);
    sweep[`${tag} ${role} ${op}`] = `${r.status} ${v.code(r) ?? ""}`;
    t.ok(refused(r.status), `${tag}: ${role} ${op} is refused`, `${r.status} ${v.code(r) ?? ""}`);
    if (role !== "est" || !["confirmBoq(again)", "updateBoq(rename)", "updateBoq(description)"].includes(op)) {
      if (r.status === 409 && !["confirmBoq(again)"].includes(op)) t.ok(v.code(r) === "boq_confirmed" || v.code(r) === "revision_locked", `${tag}: ${role} ${op} names the confirmed BoQ`, v.code(r));
    }
  }
  const imp = await v.importEdits(who, rev, xlsx);
  sweep[`${tag} ${role} importBoqEdits`] = `${imp.status} ${imp.body?.code ?? ""}`;
  t.ok(refused(imp.status), `${tag}: ${role} importBoqEdits is refused`, `${imp.status} ${imp.body?.code}`);
  const csv = Buffer.from("Description;Unit;Quantity\nFence;m;12\n");
  const rd = await multipart(who, `/boqs/${boq.id}/line-import/read`, csv, "lines.csv");
  sweep[`${tag} ${role} readLineImportFile`] = `${rd.status} ${rd.body?.code ?? ""}`;
  t.ok(refused(rd.status), `${tag}: ${role} readLineImportFile is refused`, `${rd.status} ${rd.body?.code}`);
}
for (const [role, who] of [["lead", P.lead], ["est", est], ["owner", owner]]) await sweepAs(role, who, W, "confirmed");
// An answer is project-wide (decisions are the project's): record what happens, and that the confirmed BoQ is unchanged
const ans = await v.answer(est, project.id, qs.filter((q) => q.blocking).slice(0, 1), { addToProjectDictionary: false });
sweep["confirmed est upsertDecisions"] = `${ans.status} ${v.code(ans) ?? ""}`;
b = await v.getBoq(owner, boq.id);
t.ok(b.status === "confirmed" && b.currentRevision.id === W && b.currentRevision.status === "issued", "an answer in the project leaves the confirmed BoQ as it is");
t.ok(b.name === "Ver A", "the name is unchanged");
const overrides = await qa.must(est, "GET", `/boqs/${boq.id}/overrides`);
const manuals = await qa.must(est, "GET", `/boqs/${boq.id}/manual-items`);
t.ok(overrides.length === 1 && overrides[0].quantity === 5.5 && manuals.length === 1 && manuals[0].item.description === "Preliminaries", "line edits and manual lines are unchanged");
// Reads and non-edits keep working on a confirmed BoQ
const sh = await qa.call(null, "GET", `/public/shares/${token}`);
t.ok(sh.status === 200, "the share link of A keeps working", sh.status);
const shl = await qa.call(null, "GET", `/public/shares/${tokenLatest}`);
t.ok(shl.status === 200, "the latest-saved link keeps working", shl.status);
const shl2 = await qa.call(null, "GET", `/public/shares/${tokenLatest}/lines`);
const latestRun = shl.body?.run?.id ?? shl.body?.runId;
console.log(`INFO latest_issued link answers run ${latestRun} (B's run ${final.frozen?.runId})`);
t.ok(shl2.status === 200, "the latest-saved link's lines load", shl2.status);
const dl = await v.downloadBytes(P.viewer, frozenA);
t.ok(dl && dl.length > 1000, "A's frozen Excel downloads");
const finalExport = final.frozen?.exportIds?.[0];
const fe = finalExport ? await v.waitExport(owner, finalExport) : null;
t.ok(fe && ["ready", "succeeded", "complete"].includes(fe.status), "B's frozen Excel was written", fe?.status);
const newShare = await qa.call(P.lead, "POST", `/boqs/${boq.id}/share-links`, { mode: "pinned", revisionId: W });
sweep["confirmed lead createShareLink(B)"] = `${newShare.status} ${v.code(newShare) ?? ""}`;
t.ok(newShare.status === 201 || newShare.status === 200, "a share link of the confirmed version can still be made (sharing is not an edit)", `${newShare.status} ${v.code(newShare)}`);
const lr = await qa.call(P.viewer, "GET", `/runs/${final.frozen.runId}/lines`);
t.ok(lr.status === 200, "the viewer reads the confirmed lines");

// 4. Reopen: lead only, with a reason
for (const role of ["est", "appr", "viewer"]) {
  const r = await qa.call(P[role], "POST", `/boqs/${boq.id}/reopen`, { reason: "x" });
  t.ok(r.status === 403, `${role} cannot reopen`, `${r.status} ${v.code(r)}`);
}
for (const body of [{}, { reason: "" }, { reason: "   " }]) {
  const r = await qa.call(P.lead, "POST", `/boqs/${boq.id}/reopen`, body);
  t.ok(r.status === 400, `reopen with ${JSON.stringify(body)}: 400`, `${r.status} ${v.code(r)}`);
}
const re = await qa.call(P.lead, "POST", `/boqs/${boq.id}/reopen`, { reason: "Client asked for the fence — ograda" });
t.ok(re.status === 200 && re.body.status === "working", "the lead reopens with a reason", `${re.status} ${v.code(re)}`);
const nw = re.body.currentRevision;
t.ok(nw.status === "draft" && nw.label === "C" && nw.basedOnRevisionId === W, "a new working version C from the last saved B", { label: nw.label, based: nw.basedOnRevisionId === W });
t.ok(nw.currentRun?.id === final.frozen.runId, "C starts from B's run");
const norm = (i) => JSON.stringify({ ...i, models: (i?.models ?? []).map(({ newerVersionAvailable, ...m }) => m) });
t.ok(norm(nw.inputs) === norm(final.inputs), "C has B's inputs");
const ra = v.audit(project.id, "boq.reopened");
t.ok(ra.length === 1 && ra[0][3].includes("ograda"), "boq.reopened audited with the reason");
t.ok((await v.notifications(est)).some((n) => n.kind === "boq.reopened" && (n.params?.reason ?? "").includes("ograda")), "members told, with the reason");
const reAgain = await qa.call(P.lead, "POST", `/boqs/${boq.id}/reopen`, { reason: "again" });
t.ok(reAgain.status === 409 && v.code(reAgain) === "invalid_transition", "reopen a working BoQ: 409 invalid_transition", `${reAgain.status} ${v.code(reAgain)}`);
t.ok(nw.permissions?.editLines === true || (await v.getBoq(est, boq.id)).currentRevision.permissions.editLines === true, "the estimator may edit lines again after reopening");

// The project-wide answer made while confirmed is a pending change of C: clear it so C is unchanged
for (const d of ans.body?.decisions ?? []) await qa.call(est, "DELETE", `/decisions/${d.id}`);
const pendC = (await v.getBoq(est, boq.id)).currentRevision.pendingChanges ?? [];
console.log(`INFO C's pending changes after clearing the answer: ${JSON.stringify(pendC)}`);
// 5. Confirm again with nothing changed (no new save), then archive and restore the confirmed BoQ
const c2 = await qa.call(P.lead, "POST", `/boqs/${boq.id}/confirm`, {});
const revs2 = await v.revisions(owner, boq.id);
t.ok(c2.status === 200 && c2.body.status === "confirmed" && revs2.filter((r) => r.status === "issued").length === 2, "confirm with nothing changed saves no new version", `${c2.status} ${v.code(c2)} ${revs2.map((r) => `${r.label}:${r.status}`)}`);
const orphan = revs2.find((r) => r.status !== "issued");
if (orphan) {
  // the unchanged working version C still exists beside the confirmed B: every write to it must be refused too
  for (const [op, m, route, body] of writes(orphan.id).filter(([op]) => ["updateRevisionInputs", "generateRun", "submitRevision", "issueRevision", "addReviewComment"].includes(op))) {
    const r = await qa.call(P.lead, m, route, body);
    sweep[`orphan lead ${op}`] = `${r.status} ${v.code(r) ?? ""}`;
    t.ok(refused(r.status), `the working version C beside a confirmed BoQ: ${op} is refused`, `${r.status} ${v.code(r)}`);
  }
  const imp = await v.importEdits(P.lead, orphan.id, xlsx);
  t.ok(refused(imp.status), "the working version C beside a confirmed BoQ: importBoqEdits is refused", `${imp.status} ${imp.body?.code}`);
}
const ea = await qa.call(est, "POST", `/boqs/${boq.id}/archive`);
t.ok(ea.status === 403, "the estimator cannot archive", `${ea.status} ${v.code(ea)}`);
const ar = await qa.call(P.lead, "POST", `/boqs/${boq.id}/archive`);
t.ok(ar.status === 200 && ar.body.archived === true && ar.body.status === "confirmed", "the lead archives the confirmed BoQ (P54 Q54)", `${ar.status} ${v.code(ar)}`);
for (const [op, m, route, body] of writes(W).slice(0, 2)) {
  const r = await qa.call(P.lead, m, route, body);
  t.ok(r.status === 409 && v.code(r) === "boq_archived", `archived: ${op} answers 409 boq_archived`, `${r.status} ${v.code(r)}`);
}
const rearch = await qa.call(P.lead, "POST", `/boqs/${boq.id}/reopen`, { reason: "x" });
t.ok(rearch.status === 409 && v.code(rearch) === "boq_archived", "archived: reopen answers 409 boq_archived", `${rearch.status} ${v.code(rearch)}`);
const rest = await qa.call(P.lead, "PATCH", `/boqs/${boq.id}`, { archived: false });
t.ok(rest.status === 200 && rest.body.archived === false && rest.body.status === "confirmed", "the lead restores it, still confirmed", `${rest.status} ${v.code(rest)} ${rest.body?.status}`);
const after = await qa.call(P.lead, "POST", `/boqs/${boq.id}/overrides/batch`, writes(W)[0][3]);
t.ok(after.status === 409 && v.code(after) === "boq_confirmed", "restored: writes answer 409 boq_confirmed again", `${after.status} ${v.code(after)}`);
const re2 = await qa.call(P.lead, "POST", `/boqs/${boq.id}/reopen`, { reason: "one more change" });
t.ok(re2.status === 200, "reopened once more", `${re2.status} ${v.code(re2)}`);
if (re2.status === 200) {
  const okEdit = await v.editLine(est, boq.id, re2.body.currentRevision.currentRun.id, 6.6);
  t.ok(okEdit.status === 200, "edits work again after reopening", `${okEdit.status} ${v.code(okEdit)}`);
}
await qa.evidence("QA-S-130-sweep", sweep);
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 5));
await browser.close();
const r130off = t.done();

// With approval on: an approver confirms (footnote ²) once the approved version is saved
const u = qa.checks("QA-S-130b");
const o = await v.setup({ prefix: "qa-ver-cfa", approval: true, sample: "S01", people: ["est", "appr", "appr2"] });
const R = o.boq.currentRevision.id;
const e1 = await qa.call(o.people.est, "POST", `/boqs/${o.boq.id}/confirm`, {});
u.ok(e1.status === 403, "approval on: the estimator cannot confirm", `${e1.status} ${v.code(e1)}`);
const a0 = await qa.call(o.people.appr, "POST", `/boqs/${o.boq.id}/confirm`, {});
u.ok(a0.status === 409 && v.code(a0) === "not_saved", "approval on, nothing saved: 409 not_saved", `${a0.status} ${v.code(a0)}`);
await v.submit(o.people.est, R, [o.people.appr.id]);
const a1 = await qa.call(o.people.appr, "POST", `/boqs/${o.boq.id}/confirm`, {});
u.ok(a1.status === 409 && v.code(a1) === "revision_in_review", "in review: 409 revision_in_review", `${a1.status} ${v.code(a1)}`);
await qa.must(o.people.appr, "POST", `/revisions/${R}/approve`, {});
await qa.must(o.people.appr2, "POST", `/revisions/${R}/issue`, {});
const a2 = await qa.call(o.people.appr, "POST", `/boqs/${o.boq.id}/confirm`, {});
u.ok(a2.status === 200 && a2.body.status === "confirmed", "the approver confirms once the approved version is saved", `${a2.status} ${v.code(a2)}`);
const a3 = await qa.call(o.people.appr, "POST", `/boqs/${o.boq.id}/reopen`, { reason: "x" });
u.ok(a3.status === 403, "the approver cannot reopen (lead only)", `${a3.status} ${v.code(a3)}`);
const r130on = u.done();
const r = r130off === "pass" && r130on === "pass" ? "pass" : "fail";
console.log(`QA-S-130: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
