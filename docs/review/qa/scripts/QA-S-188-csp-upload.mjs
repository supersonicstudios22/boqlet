// QA-S-188 (part) · CSP reports from the app's own pages: uploads a model version in the UI and records every
// request the page sends to /csp-report (the body names the directive and the blocked URL).
import * as qa from "./lib/qa.mjs";
import { robFixture, boqUrl, finish } from "./QA-S-ROB-lib.mjs";
import { pw } from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-188-csp");
const f = await robFixture({ reuse: true });
const { chromium } = pw();
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.lead);
const page = await ctx.newPage();
const reports = [];
page.on("request", (r) => { if (/csp-report/.test(r.url())) reports.push({ page: page.url().replace(/[0-9a-f-]{36}/g, "{id}"), body: (r.postData() ?? "").slice(0, 900) }); });
const violations = [];
await page.addInitScript(() => document.addEventListener("securitypolicyviolation", (e) => (window.__csp ??= []).push({ directive: e.effectiveDirective, blocked: e.blockedURI, disposition: e.disposition, source: e.sourceFile, line: e.lineNumber })));
const collect = async (where) => { for (const v of (await page.evaluate(() => window.__csp ?? []).catch(() => []))) violations.push({ where, ...v }); };

await page.goto(`${qa.APP}/${f.org.slug}`, { waitUntil: "load" }); await qa.sleep(3000); await collect("dashboard");
await page.goto(boqUrl(f, f.boq), { waitUntil: "load" }); await qa.sleep(3000); await collect("sheet");
await page.goto(boqUrl(f, f.boq, "?tab=viewer"), { waitUntil: "load" }); await qa.sleep(3000); await qa.sleep(4000); await collect("viewer");
const model = await qa.createModel(f.lead, f.project.id, `CSP upload ${qa.RUN}`);
await page.goto(`${qa.APP}/${f.org.slug}/projects/${f.project.id}/models/${model.id}`, { waitUntil: "load" }); await qa.sleep(3000);
await page.getByTestId(`upload-input-${model.id}`).setInputFiles(qa.samplePath("S01"));
for (let i = 0; i < 60; i++) { const r = qa.rows(`SELECT status FROM model_versions WHERE model_id = ${qa.quote(model.id)}`); if (r.length && !["awaiting_upload"].includes(r[0][0])) break; await qa.sleep(500); }
await qa.sleep(2000); await collect("model page, upload");
const ev = { reports, violations };
t.ok(reports.length === 0 && violations.length === 0, "the app's own pages raise no CSP violation (dashboard, sheet, viewer, upload)", { reports: reports.slice(0, 3), violations: violations.slice(0, 4) });
await qa.evidence("QA-S-188-csp", ev);
await browser.close();
finish(t);
