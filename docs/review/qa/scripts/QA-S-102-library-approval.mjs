// QA-S-102 · Library approval: submit, approve, return (library_editor submits, admin approves; API + UI Playwright).
// The classification is a made-up code list (rule 8). `libraryApproval` is switched on in this script's own org.
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-102");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-102", "QA LIB 102", { people: ["admin", "libed", "libed2", "member"] });
const orgNow = await qa.must(f.owner, "GET", `/orgs/${f.org.id}`);
const on = await qa.call(f.owner, "PATCH", `/orgs/${f.org.id}`, { settings: { ...orgNow.settings, libraryApproval: true } });
t.ok(on.status === 200 && on.body.settings.libraryApproval === true, "102: libraryApproval switched on", on.status);
const since = new Date(Date.now() - 2000).toISOString();

const codes = lib.madeUpCodes().map(([code, title]) => ({ code, title }));
const { preset: cls, draft: d0 } = await lib.createPreset(f.libed, f.org.id, { kind: "classification", name: "QA 102 items", start: { mode: "empty" } });
let r = await lib.saveDraft(f.libed, cls.id, { ...d0.doc, codeList: { ...d0.doc.codeList, codes } }, d0.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "102: a draft with made-up codes", r.body?.problems);

// Publish is refused with approval on; the permissions say submit, not publish.
const pubTry = await lib.publish(f.libed, cls.id, "direct");
t.ok(pubTry.status === 409 && lib.code(pubTry) === "library_approval_required", "102: publishing directly answers 409 library_approval_required", { status: pubTry.status, code: lib.code(pubTry) });
let p = await qa.must(f.libed, "GET", `/presets/${cls.id}`);
t.ok(p.permissions?.submit === true && p.permissions?.publish !== true, "102: the editor may submit, not publish", p.permissions);

// 1. Submit without a note, then with one.
const noNote = await qa.call(f.libed, "POST", `/presets/${cls.id}/submit`, {});
const blankNote = await qa.call(f.libed, "POST", `/presets/${cls.id}/submit`, { changeNote: "   " });
t.ok(noNote.status === 400 && blankNote.status === 400 && lib.code(blankNote) === "change_note_required", "102: a submission needs a change note (400; blank → change_note_required)", { none: `${noNote.status} ${lib.code(noNote)}`, blank: `${blankNote.status} ${lib.code(blankNote)}` });
const memberSubmit = await qa.call(f.member, "POST", `/presets/${cls.id}/submit`, { changeNote: "member" });
t.ok(memberSubmit.status === 403, "102: a member can't submit", memberSubmit.status);

// The UI: the editor's dialog says "Submit", needs a note, and the page shows the submitted state.
const browser = await chromium.launch();
const ctxE = await qa.signedInContext(browser, f.libed);
const pe = await ctxE.newPage();
await pe.goto(`${qa.APP}/${f.org.slug}/library/classification/${cls.id}`);
await pe.getByTestId("preset-page").waitFor({ timeout: 30_000 });
await pe.getByTestId("publish-open").click();
await pe.getByTestId("publish-dialog").waitFor();
const dialogText = await pe.getByTestId("publish-dialog").innerText();
const disabledEmpty = await pe.getByTestId("publish-confirm").isDisabled();
await pe.getByTestId("publish-note").fill("QA 102: first list for approval");
const enabledWithNote = await pe.getByTestId("publish-confirm").isEnabled();
t.ok(/submit|approval/i.test(dialogText) && disabledEmpty && enabledWithNote, "102: the dialog submits for approval and needs a note", { disabledEmpty, enabledWithNote, text: dialogText.replace(/\s+/g, " ").slice(0, 160) });
await pe.getByTestId("publish-confirm").click();
await pe.getByTestId("draft-submitted").waitFor({ timeout: 15_000 }).catch(() => {});
const submittedUi = await pe.getByTestId("draft-submitted").count();
const editorText = submittedUi ? await pe.getByTestId("draft-submitted").innerText() : "";
await qa.shot(pe, "QA-S-102-submitted-editor");
t.ok(submittedUi && /first list for approval/.test(editorText), "102: the page shows the submitted draft with its note", editorText.replace(/\s+/g, " ").slice(0, 200));
t.ok(!(await pe.getByTestId("preset-approve").count()), "102: the submitter gets no Approve button");
let d = await lib.draftOf(f.libed, cls.id);
t.ok(!!d?.submittedAt || !!(await qa.must(f.libed, "GET", `/presets/${cls.id}`)).draft?.submittedAt, "102: the draft is submitted (API)");

// Locked while submitted.
r = await lib.saveDraft(f.libed, cls.id, { ...d.doc, codeList: { ...d.doc.codeList, codes: [...codes, { code: "QA.08", title: "Late change" }] } }, d.etag);
t.ok(r.status === 409 && lib.code(r) === "draft_submitted", "102: a submitted draft can't be saved (409 draft_submitted)", { status: r.status, code: lib.code(r) });
const again = await qa.call(f.libed, "POST", `/presets/${cls.id}/submit`, { changeNote: "twice" });
t.ok(again.status === 409 && lib.code(again) === "draft_submitted", "102: submitting twice answers 409 draft_submitted", { status: again.status, code: lib.code(again) });
const rebase = await qa.call(f.libed, "POST", `/presets/${cls.id}/draft/rebase`, { keep: "mine" });
t.ok(rebase.status === 409, "102: a submitted draft can't be rebased", { status: rebase.status, code: lib.code(rebase) });

// 2. The submitter can't approve their own.
const own = await qa.call(f.libed, "POST", `/presets/${cls.id}/approve`);
t.ok(own.status === 403 && lib.code(own) === "four_eyes", "102: approving one's own submission answers 403 four_eyes", { status: own.status, code: lib.code(own) });
const memberApprove = await qa.call(f.member, "POST", `/presets/${cls.id}/approve`);
t.ok(memberApprove.status === 403, "102: a member can't approve", memberApprove.status);
const notes = await qa.call(f.admin, "GET", `/notifications`);
const told = JSON.stringify(notes.body ?? "").includes("preset.submitted") || JSON.stringify(notes.body ?? "").includes("QA 102 items");
t.ok(told, "102: the admin is told about the submission", notes.status);

// 3. The admin sends it back with a comment (UI); the editor resubmits; the admin approves (UI).
const ctxA = await qa.signedInContext(browser, f.admin);
const pa = await ctxA.newPage();
await pa.goto(`${qa.APP}/${f.org.slug}/library/classification/${cls.id}`);
await pa.getByTestId("draft-submitted").waitFor({ timeout: 30_000 });
t.ok(await pa.getByTestId("preset-approve").count(), "102: the admin sees Approve");
await pa.getByTestId("preset-return-comment").fill("QA 102: please add the late code");
await pa.getByTestId("preset-return").click();
await pa.waitForTimeout(2500);
p = await qa.must(f.libed, "GET", `/presets/${cls.id}`);
t.ok(!p.draft?.submittedAt && p.latestPublishedVersion == null, "102: sent back: an unsubmitted draft again, nothing published", { submittedAt: p.draft?.submittedAt, published: p.latestPublishedVersion?.number });
const ev = qa.rows(`SELECT action, data::text FROM audit_events WHERE org_id = ${qa.quote(f.org.id)} AND action LIKE 'preset.%' AND created_at >= ${qa.quote(since)} ORDER BY created_at`);
t.ok(ev.some(([a, data]) => a === "preset.changes_requested" && /late code/.test(data)), "102: the return and its comment are in the audit", ev.map(([a]) => a));
const libedNotes = await qa.call(f.libed, "GET", `/notifications`);
t.ok(/late code|changes_requested/.test(JSON.stringify(libedNotes.body ?? "")), "102: the submitter is told, with the comment", libedNotes.status);
d = await lib.draftOf(f.libed, cls.id);
r = await lib.saveDraft(f.libed, cls.id, { ...d.doc, codeList: { ...d.doc.codeList, codes: [...codes, { code: "QA.08", title: "Late change" }] } }, d.etag);
t.ok(r.status === 200, "102: the returned draft is editable again", { status: r.status, code: lib.code(r) });
const resub = await qa.call(f.libed, "POST", `/presets/${cls.id}/submit`, { changeNote: "QA 102: with the late code" });
t.ok(resub.status === 200, "102: resubmitted with a note", { status: resub.status, code: lib.code(resub) });
await pa.reload();
await pa.getByTestId("preset-approve").waitFor({ timeout: 30_000 });
await qa.shot(pa, "QA-S-102-approver");
await pa.getByTestId("preset-approve").click();
await pa.waitForTimeout(3000);
p = await qa.must(f.admin, "GET", `/presets/${cls.id}`);
const v1 = p.latestPublishedVersion;
t.ok(v1?.number === 1 && !p.draft, "102: approval publishes version 1", { v: v1?.number, draft: !!p.draft });
const v1full = await qa.must(f.admin, "GET", `/preset-versions/${v1.id}`);
t.ok(v1full.changeNote === "QA 102: with the late code" && v1full.publishedBy?.id === f.admin.id && v1full.doc.codeList.codes.some((c) => c.code === "QA.08"), "102: the version carries the submitter's note and is published by the approver", { note: v1full.changeNote, by: v1full.publishedBy?.name });
const submitter = qa.rows(`SELECT submitted_by FROM preset_versions WHERE id = ${qa.quote(v1.id)}`)[0]?.[0];
const approvedEv = qa.rows(`SELECT data::text FROM audit_events WHERE org_id = ${qa.quote(f.org.id)} AND action = 'preset.approved' AND created_at >= ${qa.quote(since)}`)[0]?.[0] ?? "";
t.ok(submitter === f.libed.id && approvedEv.includes(`QA lib-102 libed`), "102: the version keeps who submitted it (stored, and named in the audit)", { submitter, approvedEv });
const libedNotes2 = await qa.call(f.libed, "GET", `/notifications`);
t.ok(/approved/.test(JSON.stringify(libedNotes2.body ?? "")), "102: the submitter is told it was approved", libedNotes2.status);

// Another library editor (not only admins) may approve: a second round, approved by libed2.
d = await lib.draftOf(f.libed, cls.id);
const d2 = await qa.call(f.libed, "PUT", `/presets/${cls.id}/draft`, { doc: { ...v1full.doc, codeList: { ...v1full.doc.codeList, codes: [...v1full.doc.codeList.codes, { code: "QA.09", title: "Second round" }] } } });
await qa.must(f.libed, "POST", `/presets/${cls.id}/submit`, { changeNote: "QA 102: second round" });
const byLibed2 = await qa.call(f.libed2, "POST", `/presets/${cls.id}/approve`);
t.ok(d2.status === 200 && byLibed2.status === 200 && byLibed2.body.number === 2, "102: another library editor approves (version 2)", { draft: d2.status, status: byLibed2.status, code: lib.code(byLibed2) });

// The submitter withdraws their own submission.
await qa.must(f.libed, "PUT", `/presets/${cls.id}/draft`, { doc: byLibed2.body.doc });
await qa.must(f.libed, "POST", `/presets/${cls.id}/submit`, { changeNote: "QA 102: to withdraw" });
const withdraw = await qa.call(f.libed, "POST", `/presets/${cls.id}/return`, {});
p = await qa.must(f.libed, "GET", `/presets/${cls.id}`);
t.ok(withdraw.status === 200 && !p.draft?.submittedAt, "102: the submitter withdraws their own submission", { status: withdraw.status });

// 4. Approve something not submitted; return something not submitted; submit with approval off.
const notSub = await qa.call(f.admin, "POST", `/presets/${cls.id}/approve`);
t.ok(notSub.status === 409 && lib.code(notSub) === "not_submitted", "102: approving a draft that isn't submitted answers 409 not_submitted", { status: notSub.status, code: lib.code(notSub) });
const notSubRet = await qa.call(f.admin, "POST", `/presets/${cls.id}/return`, {});
t.ok(notSubRet.status === 409 && lib.code(notSubRet) === "not_submitted", "102: returning a draft that isn't submitted answers 409 not_submitted", { status: notSubRet.status, code: lib.code(notSubRet) });
const off = await qa.call(f.owner, "PATCH", `/orgs/${f.org.id}`, { settings: { ...on.body.settings, libraryApproval: false } });
t.ok(off.status === 200 && off.body.settings.libraryApproval === false, "102: libraryApproval switched off", off.status);
const offSubmit = await qa.call(f.libed, "POST", `/presets/${cls.id}/submit`, { changeNote: "approval off" });
t.ok(offSubmit.status === 409 && lib.code(offSubmit) === "library_approval_off", "102: submitting with approval off answers 409 library_approval_off", { status: offSubmit.status, code: lib.code(offSubmit) });
const offPub = await lib.publish(f.libed, cls.id, "QA 102: published directly with approval off");
t.ok(offPub.status === 200 && offPub.body.number === 3, "102: with approval off the editor publishes directly", { status: offPub.status, code: lib.code(offPub) });

t.ok(ctxE.qa.problems().length === 0 && ctxA.qa.problems().length === 0, "102: screens without console errors or 5xx", [...ctxE.qa.problems(), ...ctxA.qa.problems()].slice(0, 5));
await browser.close();
const result = t.done();
process.exit(result === "pass" ? 0 : 1);
