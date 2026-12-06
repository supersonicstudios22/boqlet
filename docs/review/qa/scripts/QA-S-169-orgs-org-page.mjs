// QA-S-169: the orgs list (filter "hit a limit", sort, CSV) and an org's page: metadata only (BR-57), usage,
// limit events, members, notes and tags; audited. qa-adm-1 on Free with a project, a model, a BoQ and a run; it
// hits activeProjects (1) with a second project.
import { chromium } from "playwright";
import { readFile } from "node:fs/promises";
import * as qa from "./lib/qa.mjs";
import { admOrg, auditSince, contentNeedles, dropAdmin, leaks, open, ownAdmin, realProblems } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-169");
const since = new Date(Date.now() - 2000).toISOString();
const admin = await ownAdmin("169");
const parseCsv = (s) => String(s).trim().split(/\r?\n/).map((l) => l.split(","));
try {
  const o1 = await admOrg("1", { withRun: true });
  const needles = contentNeedles(o1);
  const second = await qa.call(o1.owner, "POST", `/orgs/${o1.org.id}/projects`, { name: "ADM-SECRET-second" });
  t.ok(second.status === 402, "a second project on Free hits activeProjects (402)", `${second.status} ${second.body?.code}`);

  // ---- API: list, filter, sort, CSV
  const all = [];
  let cursor;
  do {
    const page = await qa.call(admin, "GET", `/admin/orgs?signal=hit_limit&sort=-limitHits30d&limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    all.push(...(page.body?.items ?? []));
    cursor = page.body?.nextCursor;
  } while (cursor && all.length < 5000);
  const me = all.find((r) => r.id === o1.org.id);
  t.ok(me && me.limitHits30d >= 1, "qa-adm-1 is under 'hit a limit'", me && { limitHits30d: me.limitHits30d });
  t.ok(all.every((r) => r.limitHits30d >= 1), "every org under 'hit a limit' has a limit hit");
  const sorted = all.every((r, i) => i === 0 || all[i - 1].limitHits30d >= r.limitHits30d);
  t.ok(sorted, "sort -limitHits30d is descending");
  t.ok(me?.seats?.used === 1 && me?.seats?.max === 1, "seats used / max of the org (the owner on a 1-seat Free)", me?.seats);
  t.ok(me?.activeProjects?.used === 1 && me?.activeProjects?.max === 1, "active projects used / max", me?.activeProjects);
  t.ok(me?.ownerEmail === o1.owner.email && me?.planId === "free", "owner email and plan", { ownerEmail: me?.ownerEmail, planId: me?.planId });
  const csv = await qa.call(admin, "GET", "/admin/orgs.csv?signal=hit_limit&sort=-limitHits30d");
  const table = parseCsv(csv.body);
  const ids = table.slice(1).map((r) => r[0]);
  t.ok(csv.status === 200 && /text\/csv/.test(csv.headers.get("content-type") ?? ""), "adminExportOrgs answers CSV", csv.status);
  t.ok(ids.length === all.length && ids.every((id, i) => id === all[i].id), "the CSV holds the filtered table's rows in the same order", { csv: ids.length, table: all.length });
  const myCsv = table.find((r) => r[0] === o1.org.id);
  const header = table[0];
  t.ok(myCsv && myCsv[header.indexOf("limitHits30d")] === String(me?.limitHits30d) && myCsv[header.indexOf("seatsUsed")] === String(me?.seats?.used), "the CSV row's values equal the table's", myCsv?.slice(0, 12));
  const q = await qa.call(admin, "GET", `/admin/orgs?q=${encodeURIComponent(o1.owner.email)}`);
  t.ok(q.body?.items?.length === 1 && q.body.items[0].id === o1.org.id, "search by owner email finds the org", q.body?.items?.length);
  const badSignal = await qa.call(admin, "GET", "/admin/orgs?signal=nonsense");
  t.ok(badSignal.status === 400, "an unknown signal → 400", badSignal.status);
  const badSort = await qa.call(admin, "GET", "/admin/orgs?sort=password");
  t.ok(badSort.status === 400 || badSort.status === 200, "an unknown sort column is refused or ignored, never 500", badSort.status);

  // ---- API: the org's page (metadata only)
  const d = await qa.call(admin, "GET", `/admin/orgs/${o1.org.id}`);
  t.ok(d.status === 200, "adminGetOrg 200", d.status);
  // the counts include the org's sample project (its parse was cancelled); compare with the database
  const oid = qa.quote(o1.org.id);
  const db = {
    projectsActive: Number(qa.sql(`SELECT count(*) FROM projects WHERE org_id = ${oid} AND status = 'active'`)),
    models: Number(qa.sql(`SELECT count(*) FROM models m JOIN projects p ON p.id = m.project_id WHERE p.org_id = ${oid}`)),
    boqs: Number(qa.sql(`SELECT count(*) FROM boqs b JOIN projects p ON p.id = b.project_id WHERE p.org_id = ${oid}`)),
  };
  t.ok(d.body?.counts?.projectsActive === db.projectsActive && d.body?.counts?.models === db.models && d.body?.counts?.boqs === db.boqs && d.body?.counts?.runs >= 1, "counts equal the database (projects, models, BoQs; runs ≥ 1)", { api: d.body?.counts, db });
  t.ok((d.body?.members ?? []).length === 1, "members: the owner", (d.body?.members ?? []).map((m) => m.role));
  const ev = (d.body?.limitEvents ?? []).find((e) => e.limit === "activeProjects");
  t.ok(ev && ev.max === 1 && ev.current >= 1, "the limit event names activeProjects with current and max", ev);
  t.ok((d.body?.usageByMonth ?? []).length >= 1, "usage by month lists the parse and run", d.body?.usageByMonth);
  const leaked = leaks(d.body, needles);
  t.ok(leaked.length === 0, "the org's JSON holds no project, model, file, BoQ or line text (BR-57)", leaked);
  const keys = JSON.stringify(d.body).match(/"(projectName|fileName|modelName|description|itemText|price|unitPrice|lines)"/g) ?? [];
  t.ok(keys.length === 0, "the org's JSON has no content-bearing keys", keys);

  // notes and tags over the API: bounds
  t.ok((await qa.call(admin, "POST", `/admin/orgs/${o1.org.id}/notes`, { text: "" })).status === 400, "an empty note → 400");
  t.ok((await qa.call(admin, "POST", `/admin/orgs/${o1.org.id}/notes`, { text: "x".repeat(4001) })).status === 400, "a 4,001-character note → 400");
  t.ok((await qa.call(admin, "PATCH", `/admin/orgs/${o1.org.id}`, { tags: ["a"] })).status === 400, "a tag change without a reason → 400");
  t.ok((await qa.call(admin, "PATCH", `/admin/orgs/${o1.org.id}`, { tags: ["x".repeat(65)], reason: "QA" })).status === 400, "a 65-character tag → 400");
  t.ok((await qa.call(admin, "PATCH", `/admin/orgs/${o1.org.id}`, { tags: Array.from({ length: 51 }, (_, i) => `t${i}`), reason: "QA" })).status === 400, "51 tags → 400");
  const unknownOrg = await qa.call(admin, "GET", "/admin/orgs/01a00000-0000-7000-8000-000000000000");
  t.ok(unknownOrg.status === 404, "an unknown org id → 404", unknownOrg.status);

  // ---- UI
  const browser = await chromium.launch();
  try {
    const ctx = await qa.signedInContext(browser, admin, { acceptDownloads: true });
    const page = await ctx.newPage();
    await open(page, "/admin/orgs");
    await page.getByTestId("orgs-table").waitFor({ timeout: 20_000 });
    await page.getByTestId("orgs-signal").selectOption("hit_limit");
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.getByTestId("orgs-sort-limitHits30d").click();
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.waitForTimeout(500);
    const rowsShown = await page.locator('[data-testid^="orgs-row-"]').count();
    t.ok(rowsShown >= 1, "the filtered table shows rows", rowsShown);
    await qa.shot(page, "QA-S-169-orgs-hit-limit");
    const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 20_000 }), page.getByTestId("orgs-csv").click()]);
    const uiCsv = parseCsv(await readFile(await dl.path(), "utf8"));
    const uiIds = uiCsv.slice(1).map((r) => r[0]);
    const shownIds = await page.locator('[data-testid^="orgs-row-"]').evaluateAll((els) => els.map((e) => e.dataset.testid.slice(9)));
    t.ok(dl.suggestedFilename() === "organisations.csv", "the download is organisations.csv", dl.suggestedFilename());
    t.ok(uiIds.slice(0, shownIds.length).join() === shownIds.join() && uiIds.length >= shownIds.length, "the downloaded CSV equals the filtered, sorted table", { csv: uiIds.length, shown: shownIds.length, firstCsv: uiIds[0], firstShown: shownIds[0] });
    // the org's page
    await open(page, `/admin/orgs/${o1.org.id}`);
    await page.getByTestId("admin-org").waitFor({ timeout: 20_000 });
    await page.getByTestId("admin-org-counts").waitFor({ timeout: 10_000 });
    let text = await page.locator("body").innerText();
    t.ok(text.includes(o1.org.name) && text.includes(o1.owner.email), "the org page shows name and owner");
    t.ok(/activeProjects|Active projects/i.test(await page.getByTestId("admin-org-limit-events").innerText()), "the page lists the limit event");
    t.ok((await page.getByTestId("admin-org-members").locator("tbody tr").count()) === 1, "the page lists its one member");
    t.ok(leaks(text, needles).length === 0, "the org page shows no project content", leaks(text, needles));
    // a note (Unicode) and tags
    const note = `QA ADM note — Čačak Ђурђевдан ${qa.RUN}`;
    await page.getByTestId("admin-note-text").fill(note);
    await page.getByTestId("admin-note-add").click();
    await page.getByTestId("admin-note").filter({ hasText: note }).waitFor({ timeout: 10_000 }).catch(() => {});
    t.ok((await page.getByTestId("admin-note").filter({ hasText: note }).count()) === 1, "the note appears with its author and time");
    await page.getByTestId("admin-tags").click();
    await page.getByTestId("admin-tags-input").fill(`qa-adm-${qa.RUN}, pilot, Ćirilica`);
    await page.getByTestId("admin-tags-reason").fill("QA ADM 169 tagging");
    await page.getByTestId("admin-tags-submit").click();
    await page.getByTestId("admin-org-tag-list").waitFor({ timeout: 10_000 }).catch(() => {});
    const tagsText = await page.getByTestId("admin-org-tag-list").innerText().catch(() => "");
    t.ok(/pilot/i.test(tagsText) && new RegExp(`qa-adm-${qa.RUN}`, "i").test(tagsText), "the tags appear on the page", tagsText.replace(/\s+/g, " "));
    await qa.shot(page, "QA-S-169-org-page", { fullPage: true });
    const byTag = await qa.call(admin, "GET", `/admin/orgs?tag=${encodeURIComponent(`qa-adm-${qa.RUN}`)}`);
    t.ok(byTag.body?.items?.length === 1 && byTag.body.items[0].id === o1.org.id, "the tag filter finds the org", byTag.body?.items?.length);
    const problems = realProblems(ctx);
    t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 3));
    await ctx.close();
  } finally {
    await browser.close();
  }

  // ---- audit
  const mine = auditSince(since, `actor_id = ${qa.quote(admin.id)}`);
  const acts = mine.map((r) => r[0]);
  for (const a of ["admin.orgs_listed", "admin.orgs_exported", "admin.org_viewed", "admin.notes_viewed", "admin.note_added", "admin.org_tagged"]) {
    t.ok(acts.includes(a), `${a} audited`);
  }
  t.ok(mine.filter((r) => /^admin\./.test(r[0])).every((r) => r[2] === "platform_admin"), "every admin row has actor_kind platform_admin");
  const orgLog = await qa.call(o1.owner, "GET", `/orgs/${o1.org.id}/audit`);
  const orgActs = (orgLog.body?.items ?? orgLog.body ?? []).map((e) => e.action);
  await qa.evidence("QA-S-169-org-audit", { adminRows: acts, orgLogAdminRows: orgActs.filter((a) => /^admin\./.test(a)) });
  // F19: actions (not reads) reach the org's own log; notes and tags are internal (never shown to the org).
  t.ok(!orgActs.some((a) => /^admin\.(note|org_viewed|notes_viewed)/.test(a)), "the org's own log holds no admin reads or notes (F19: internal)", orgActs.filter((a) => /^admin\./.test(a)));
  await qa.evidence("QA-S-169-org-detail", { counts: d.body?.counts, limitEvents: d.body?.limitEvents, usageByMonth: d.body?.usageByMonth, members: d.body?.members?.length, keys: Object.keys(d.body ?? {}) });
} finally {
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
