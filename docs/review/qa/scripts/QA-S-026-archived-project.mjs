// QA-S-026: an archived project is read-only (409 project_archived), with three exceptions (P54 Q42/Q53): the lead
// restores it, the lead or an approver revokes its share links, an owner/admin/library editor promotes a name answer.
// The lead archives P-auth (shared qa-auth-a) and restores it at the end (also on failure).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { shared } from "./QA-S-AUTH-fixture.mjs";

const t = qa.checks("QA-S-026");
const { a } = await shared();
const P = a.project.id;
const boq = await qa.must(a.lead, "GET", `/boqs/${a.boq.id}`);
const rev = boq.currentRevision;
const share = await qa.must(a.lead, "POST", `/boqs/${a.boq.id}/share-links`, { mode: "latest_issued", label: "QA-S-026" });
const qs = await qa.must(a.lead, "GET", `/runs/${a.run.id}/questions`);
const nameQ = qs.find((q) => q.kind === "unknown_name") ?? qs[0];
const dec = (await qa.must(a.lead, "POST", `/projects/${P}/decisions`, { decisions: [{ questionId: nameQ.id, kind: nameQ.kind, answer: "concrete" }] })).decisions[0];
const dict = await qa.must(a.owner, "POST", `/orgs/${a.org.id}/presets`, { kind: "dictionary", name: `QA-S-026 dictionary ${qa.RUN}`, start: { mode: "copy", fromVersionId: a.project.defaults.dictionaryVersionIds[0] } });
await qa.must(a.owner, "POST", `/presets/${dict.id}/publish`, { changeNote: "QA-S-026" });
const line = (await qa.allLines(a.lead, a.run.id))[0];
const KEYS = ["view", "edit", "archive", "manageMembers", "editModels", "editBoqs", "answerQuestions", "editLines", "editPresets", "saveVersion", "approve", "confirm", "reopen", "share", "revokeShares", "seeAudit"];
const browser = await chromium.launch();
let restored = false;
try {
  const arch = await qa.call(a.lead, "POST", `/projects/${P}/archive`);
  t.ok(arch.status === 200 && arch.body?.status === "archived", "the lead archives the project", `${arch.status} ${arch.body?.status}`);
  // permission keys
  for (const [role, who, exceptions] of [["lead", a.lead, { archive: true, revokeShares: true }], ["appr", a.appr, { revokeShares: true }], ["est", a.est, {}]]) {
    const p = (await qa.must(who, "GET", `/projects/${P}`)).permissions;
    const writes = KEYS.filter((k) => !["view", "seeAudit"].includes(k));
    const wrong = writes.filter((k) => p[k] !== (exceptions[k] ?? false)).map((k) => `${k}=${p[k]}`);
    t.ok(wrong.length === 0 && p.view === true, `${role}: every write key false except ${Object.keys(exceptions).join(", ") || "none"}`, wrong);
  }
  // 1. writes as lead and estimator
  for (const [role, who] of [["lead", a.lead], ["est", a.est]]) {
    const ops = [
      ["edit settings", "PATCH", `/projects/${P}`, { name: "P-auth" }],
      ["upload a version", "POST", `/models/${a.model.id}/versions`, { fileName: "S01.ifc", sizeBytes: 1000 }],
      ["generate", "POST", `/revisions/${rev.id}/runs`],
      ["edit a line", "POST", `/boqs/${a.boq.id}/overrides/batch`, { overrides: [{ lineKey: line.key, description: "archived edit" }] }],
      ["answer a question", "POST", `/projects/${P}/decisions`, { decisions: [{ questionId: nameQ.id, kind: nameQ.kind, answer: "brick" }] }],
      ["archive a BoQ", "POST", `/boqs/${a.boq.id}/archive`],
      ["comment on a review", "POST", `/revisions/${rev.id}/comments`, { text: "QA archived comment" }],
      ["create a BoQ", "POST", `/projects/${P}/boqs`, { name: "QA archived" }],
      ["create a share link", "POST", `/boqs/${a.boq.id}/share-links`, { mode: "latest_issued" }],
    ];
    for (const [name, M, p, body] of ops) {
      const r = await qa.call(who, M, p, body);
      // the estimator's role doesn't allow editing settings or archiving a BoQ at all: that refusal (403) comes first
      const roleRefused = role === "est" && ["edit settings", "archive a BoQ"].includes(name);
      t.ok(roleRefused ? r.status === 403 && !!r.body?.details?.required : r.status === 409 && r.body?.code === "project_archived", `${role} ${name} → ${roleRefused ? "403 (not the estimator's right)" : "409 project_archived"}`, `${r.status} ${r.body?.code ?? ""} ${r.body?.details?.required ?? ""}`);
    }
  }
  t.ok(qa.sql(`SELECT count(*) FROM boqs WHERE id = ${qa.quote(a.boq.id)} AND NOT archived`) === "1", "the BoQ is not archived");
  // UI: the lead sees the notice and no write actions on the BoQ
  const ctx = await qa.signedInContext(browser, a.lead);
  const page = await ctx.newPage();
  await page.goto(`${qa.APP}/${a.org.slug}/projects/${P}/boqs/${a.boq.id}`);
  await page.getByTestId("boq-header").waitFor({ timeout: 30000 });
  await page.waitForLoadState("networkidle").catch(() => {});
  const body = await page.locator("body").innerText();
  t.ok(/archived/i.test(body), "the BoQ page says the project is archived", body.match(/[^\n]*archived[^\n]*/i)?.[0]);
  const visible = [];
  for (const id of ["generate", "retry-run", "save-version", "submit-for-review", "share-boq", "confirm-boq", "reopen-boq", "answer-questions"]) {
    if (await page.getByTestId(id).isVisible().catch(() => false)) visible.push(id);
  }
  t.ok(visible.length === 0, "the BoQ header hides generate, save, share, confirm and reopen", visible);
  await qa.shot(page, "QA-S-026-archived-boq");
  await page.goto(`${qa.APP}/${a.org.slug}/projects/${P}`);
  await page.waitForLoadState("networkidle").catch(() => {});
  await qa.sleep(1000);
  const newBoq = await page.getByRole("button", { name: /new boq|create boq/i }).count();
  const upload = await page.getByRole("button", { name: /upload|add model/i }).count();
  t.ok(newBoq === 0 && upload === 0, "the project page offers no new BoQ or upload", { newBoq, upload });
  await qa.shot(page, "QA-S-026-archived-project");
  // 2. the approver revokes the share link
  const revoke = await qa.call(a.appr, "DELETE", `/share-links/${share.id}`);
  t.ok(revoke.status >= 200 && revoke.status < 300 && qa.sql(`SELECT count(*) FROM share_links WHERE id = ${qa.quote(share.id)} AND revoked_at IS NOT NULL`) === "1", "the approver revokes the archived project's share link", revoke.status);
  // 3. the library editor promotes the name answer
  const promote = await qa.call(a.libed, "POST", `/decisions/${dec.id}/promote`, { dictionaryPresetId: dict.id });
  t.ok(promote.status === 200, "the library editor promotes the name answer of the archived project", `${promote.status} ${promote.body?.code ?? ""}`);
  // 4. the lead restores
  const un = await qa.call(a.lead, "POST", `/projects/${P}/unarchive`);
  restored = un.status === 200;
  t.ok(un.status === 200 && un.body?.status === "active", "the lead restores the project", `${un.status} ${un.body?.status}`);
  const after = await qa.call(a.lead, "PATCH", `/projects/${P}`, { name: "P-auth" });
  t.ok(after.status === 200, "writes work again after restoring", after.status);
  t.ok(ctx.qa.problems().filter((p) => !/status of 40[49]/.test(p.text)).length === 0, "no console errors in the archived pages", ctx.qa.problems().map((p) => p.text).slice(0, 3));
} finally {
  if (!restored) await qa.call(a.owner, "POST", `/projects/${P}/unarchive`);
  await browser.close();
}
t.ok(qa.sql(`SELECT status FROM projects WHERE id = ${qa.quote(P)}`) === "active", "P-auth is active again");
process.exit(t.done() === "pass" ? 0 : 1);
