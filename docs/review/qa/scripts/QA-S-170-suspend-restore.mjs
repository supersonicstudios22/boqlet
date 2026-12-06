// QA-S-170: suspend and restore an org (T ORG1, ORG2). The admin suspends qa-adm-2 with a reason in the console;
// owner and estimator see the banner; every write answers 409 org_suspended; reads, billing and the data export
// keep working (D-48); the app hides write actions (C-46; plan disagreement 7: the script records every button
// that stays visible); restore brings writes back; both audited in the org's log.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { admOrg, dropAdmin, open, ownAdmin } from "./QA-S-ADM-lib.mjs";

const t = qa.checks("QA-S-170");
const admin = await ownAdmin("170");
try {
  const o = await admOrg("2", { plan: "team", withRun: true, people: { est: ["member", "estimator"] } });
  const { org, owner, est, project, boq, rev, run, model, lines } = o;
  const line = lines[0];
  const team = await qa.must(owner, "POST", `/orgs/${org.id}/teams`, { name: `QA ADM team ${qa.RUN}`, defaultRole: "viewer" });

  // the writes to try (who, label, method, path, body); bodies are checked again after the restore
  const writes = (n) => [
    [owner, "rename the org", "PATCH", `/orgs/${org.id}`, { name: `QA ADM 2 renamed ${n}` }],
    [owner, "invite a member", "POST", `/orgs/${org.id}/invitations`, { email: qa.email(`adm-inv${n}`), role: "member", projects: [] }],
    [owner, "create a team", "POST", `/orgs/${org.id}/teams`, { name: `QA ADM team ${n} ${qa.RUN}`, defaultRole: "viewer" }],
    [owner, "rename a team", "PATCH", `/teams/${team.id}`, { name: `QA ADM team r${n} ${qa.RUN}` }],
    [owner, "create a project", "POST", `/orgs/${org.id}/projects`, { name: `QA ADM p${n}` }],
    [owner, "edit the project", "PATCH", `/projects/${project.id}`, { client: `Client ${n}` }],
    [owner, "add a model", "POST", `/projects/${project.id}/models`, { name: `M${n}`, discipline: "structure" }],
    [est, "upload a model version", "POST", `/models/${model.id}/versions`, { fileName: `v${n}.ifc`, sizeBytes: 1000 }],
    [est, "create a BoQ", "POST", `/projects/${project.id}/boqs`, { name: `QA ADM B${n}`, inputs: {} }],
    [est, "edit a line", "POST", `/boqs/${boq.id}/overrides/batch`, { overrides: [{ lineKey: line.key, description: `Suspended edit ${n}` }] }],
    [est, "add a manual line", "POST", `/boqs/${boq.id}/manual-items`, { item: { id: `qa-adm-${n}-${qa.RUN}`, kind: "lump_sum", description: `QA manual ${n}`, unit: "item", quantity: 1 } }],
    [est, "comment", "POST", `/revisions/${rev.id}/comments`, { text: `QA comment ${n}` }],
    [est, "generate a run", "POST", `/revisions/${rev.id}/runs`, undefined],
    [owner, "create a share link", "POST", `/boqs/${boq.id}/share-links`, { mode: "pinned", revisionId: rev.id, label: `QA ${n}` }],
  ];

  const browser = await chromium.launch();
  const pages = (slug) => [
    ["dashboard", `/${slug}`], ["projects", `/${slug}/projects`], ["project", `/${slug}/projects/${project.id}`],
    ["models", `/${slug}/projects/${project.id}/models`], ["model", `/${slug}/projects/${project.id}/models/${model.id}`],
    ["boq", `/${slug}/projects/${project.id}/boqs/${boq.id}`], ["decisions", `/${slug}/projects/${project.id}/decisions`],
    ["project settings", `/${slug}/projects/${project.id}/settings`], ["library", `/${slug}/library`],
    ["org general", `/${slug}/settings/general`], ["members", `/${slug}/settings/members`], ["billing", `/${slug}/settings/billing`],
  ];
  /** Visible, enabled buttons (and button-like links) per page, as label lists. */
  async function controls(ctx, slug) {
    const page = await ctx.newPage();
    const out = {};
    let banner = 0;
    for (const [name, url] of pages(slug)) {
      await open(page, url);
      await page.waitForTimeout(800);
      banner += await page.getByTestId("org-suspended").count();
      out[name] = await page.evaluate(() => {
        const main = document.querySelector("main") ?? document.body;
        const els = [...main.querySelectorAll("button, a[role=button], a[data-slot=button], [contenteditable=true], input:not([type=hidden]), textarea, select")];
        return [...new Set(els.filter((e) => e.offsetParent !== null && !e.disabled && !e.readOnly && e.getAttribute("aria-disabled") !== "true")
          .map((e) => (e.getAttribute("aria-label") || e.innerText || e.getAttribute("placeholder") || e.name || e.tagName).trim().replace(/\s+/g, " ").slice(0, 50)).filter(Boolean))];
      });
    }
    await page.close();
    return { controls: out, banner };
  }
  try {
    const ownerCtx = await qa.signedInContext(browser, owner);
    const estCtx = await qa.signedInContext(browser, est);
    const before = { owner: await controls(ownerCtx, org.slug), est: await controls(estCtx, org.slug) };
    t.ok(before.owner.banner === 0, "no banner while active");

    // ---- 1. the admin suspends the org in the console, with a reason
    const adminCtx = await qa.signedInContext(browser, admin);
    const ap = await adminCtx.newPage();
    await open(ap, `/admin/orgs/${org.id}`);
    await ap.getByTestId("admin-suspend").click();
    t.ok(await ap.getByTestId("admin-suspend-submit").isDisabled(), "Suspend needs a reason (submit disabled while empty)");
    await ap.getByTestId("admin-suspend-reason").fill("QA ADM 170: unpaid invoice");
    await ap.getByTestId("admin-suspend-submit").click();
    await ap.getByTestId("admin-org-suspended").waitFor({ timeout: 10_000 }).catch(() => {});
    t.ok((await ap.getByTestId("admin-org-suspended").count()) === 1, "the console shows the org suspended");
    await qa.shot(ap, "QA-S-170-admin-suspended");
    t.ok(qa.sql(`SELECT status FROM orgs WHERE id = ${qa.quote(org.id)}`) === "suspended", "orgs.status = suspended");
    const listed = await qa.call(admin, "GET", `/admin/orgs?status=suspended&q=${encodeURIComponent(owner.email)}`);
    t.ok(listed.body?.items?.[0]?.id === org.id, "the orgs filter 'suspended' lists it");

    // ---- 2. writes refused, reads / billing / data export kept
    const refused = [];
    for (const [who, label, m, p, b] of writes("s")) {
      const r = await qa.call(who, m, p, b);
      refused.push({ label, status: r.status, code: r.body?.code });
      t.ok(r.status === 409 && r.body?.code === "org_suspended", `suspended: ${label} → 409 org_suspended`, `${r.status} ${r.body?.code ?? ""}`);
    }
    for (const [who, label, p] of [[est, "project", `/projects/${project.id}`], [est, "BoQ", `/boqs/${boq.id}`], [est, "lines", `/runs/${run.id}/lines`], [owner, "members", `/orgs/${org.id}/members`], [owner, "billing", `/orgs/${org.id}/billing`], [owner, "usage", `/orgs/${org.id}/usage`], [owner, "audit", `/orgs/${org.id}/audit`]]) {
      const r = await qa.call(who, "GET", p);
      t.ok(r.status === 200, `suspended: read ${label} → 200`, r.status);
    }
    // an Excel export is a read (its button stays, C-46) but a background job: the banner must not say no job starts
    const xl = await qa.call(est, "POST", `/runs/${run.id}/exports`, { format: "xlsx" });
    t.ok(xl.status === 202 || xl.status === 200 || (xl.status === 409 && xl.body?.code === "org_suspended"), "suspended: Excel export answers (accepted as a read, or refused)", `${xl.status} ${xl.body?.code ?? ""}`);
    const exp = await qa.call(owner, "POST", `/orgs/${org.id}/data-exports`, {});
    t.ok(exp.status === 202, "suspended: the owner starts a data export (D-48)", `${exp.status} ${exp.body?.code ?? ""}`);
    const checkout = await qa.call(owner, "POST", `/orgs/${org.id}/billing/checkout`, { planId: "enterprise", returnUrl: `${qa.APP}/${org.slug}/settings/billing` });
    t.ok(checkout.status === 200, "suspended: billing keeps working (the owner may ask for a plan)", `${checkout.status} ${checkout.body?.code ?? ""}`);

    // ---- UI while suspended
    const during = { owner: await controls(ownerCtx, org.slug), est: await controls(estCtx, org.slug) };
    const bannerText = await (async () => { const p = await ownerCtx.newPage(); await open(p, `/${org.slug}`); const b = await p.getByTestId("org-suspended").innerText().catch(() => ""); await p.close(); return b; })();
    t.ok(!(xl.status < 300 && /no jobs start/i.test(bannerText)), "the banner's words match what happens (it says no jobs start, yet the Excel and data exports start jobs)", bannerText);
    t.ok(during.owner.banner === pages("").length && during.est.banner === pages("").length, "the suspended banner on every org page, for owner and estimator", { owner: during.owner.banner, est: during.est.banner });
    const shotPage = await ownerCtx.newPage();
    await open(shotPage, `/${org.slug}/projects/${project.id}/boqs/${boq.id}`);
    await shotPage.waitForTimeout(1000);
    await qa.shot(shotPage, "QA-S-170-owner-boq-suspended");
    await open(shotPage, `/${org.slug}/settings/members`);
    await qa.shot(shotPage, "QA-S-170-owner-members-suspended");
    // write-looking controls still visible while suspended (plan disagreement 7)
    const WRITE = /^(new|add|invite|upload|generate|save|create|delete|remove|archive|edit|rename|import|replace|share|submit|approve|confirm|answer|apply|publish|copy|duplicate|retry|make|set up|start|change)/i;
    const still = {};
    for (const who of ["owner", "est"]) {
      for (const [name, list] of Object.entries(during[who].controls)) {
        const w = list.filter((l) => WRITE.test(l));
        if (w.length) still[`${who} · ${name}`] = w;
      }
    }
    const hidden = {};
    for (const who of ["owner", "est"]) {
      for (const [name, list] of Object.entries(before[who].controls)) {
        const gone = list.filter((l) => !during[who].controls[name]?.includes(l));
        if (gone.length) hidden[`${who} · ${name}`] = gone;
      }
    }
    await qa.evidence("QA-S-170-controls", { hiddenWhenSuspended: hidden, writeLookingStillVisible: still, refused, before: before.owner.controls, during: during.owner.controls });
    t.ok(Object.keys(still).length === 0, "no write action stays visible while suspended (C-46)", still);
    await ownerCtx.close(); await estCtx.close();

    // ---- 3. restore
    await open(ap, `/admin/orgs/${org.id}`);
    await ap.getByTestId("admin-suspend").click();
    await ap.getByTestId("admin-suspend-reason").fill("QA ADM 170: paid");
    await ap.getByTestId("admin-suspend-submit").click();
    await ap.getByTestId("admin-org-suspended").waitFor({ state: "detached", timeout: 10_000 }).catch(() => {});
    t.ok(qa.sql(`SELECT status FROM orgs WHERE id = ${qa.quote(org.id)}`) === "active", "Reactivate → orgs.status = active");
    await adminCtx.close();
    for (const [who, label, m, p, b] of writes("r")) {
      if (label === "generate a run" || label === "export Excel") continue; // jobs: checked once below, not to load the shared engine twice
      const r = await qa.call(who, m, p, b);
      // a comment needs the revision in review: past the suspension check it answers 409 invalid_transition
      if (label === "comment") { t.ok(r.status === 201 || r.body?.code === "invalid_transition", "restored: comment passes the suspension check", `${r.status} ${r.body?.code ?? ""}`); continue; }
      t.ok(r.status >= 200 && r.status < 300, `restored: ${label} → 2xx`, `${r.status} ${r.body?.code ?? ""}`);
    }
    const gen = await qa.call(est, "POST", `/revisions/${rev.id}/runs`);
    t.ok(gen.status === 201 || gen.status === 200 || gen.status === 202, "restored: generate a run is accepted", `${gen.status} ${gen.body?.code ?? ""}`);
    if (gen.body?.run?.id) await qa.waitRun(est, gen.body.run.id).catch(() => {});

    // ---- audit in the org's own log
    const log = await qa.call(owner, "GET", `/orgs/${org.id}/audit`);
    const items = log.body?.items ?? log.body ?? [];
    const sus = items.find((e) => e.action === "org.suspended");
    const rea = items.find((e) => e.action === "org.reactivated");
    t.ok(sus && rea, "org.suspended and org.reactivated in the org's audit log", items.slice(0, 6).map((e) => e.action));
    t.ok(JSON.stringify(sus ?? {}).includes("unpaid invoice"), "the suspension's reason is in the entry", sus?.data ?? sus);
  } finally {
    await browser.close();
  }
} finally {
  dropAdmin(admin);
}
process.exit(t.done() === "pass" ? 0 : 1);
