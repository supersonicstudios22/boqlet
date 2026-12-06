// QA-S-196 · Content-Security-Policy reports (report-only in a production build, D101): the header on the pages, the
// report endpoint answers 204 and logs `csp.violation` (masked, rate-limited), the app's own pages cause none.
// The QA app's log isn't readable from here, so the log check runs against a second `next start` of the same QA build
// on port 3107 (stdout to a file; stopped at the end). Page violations are read in the browser
// (`securitypolicyviolation`) by QA-S-189-190-screens.mjs; this script re-reads them on a few pages per browser.
import { chromium, firefox, webkit } from "playwright";
import { spawn } from "node:child_process";
import { readFile, mkdir } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import os from "node:os";
import path from "node:path";
import { uiFixture, screens, openScreen, qa } from "./QA-S-UI-fixture.mjs";

const t = qa.checks("QA-S-196");
const f = await uiFixture();
const list = screens(f);
const url = (n) => list.find((s) => s.name === n).url;

// 1. The headers
const hdr = {};
for (const p of ["/", "/sign-in", url("dashboard"), url("boq-sheet"), new URL(f.sheet.share.url).pathname, "/terms"]) {
  const r = await fetch(qa.APP + p, { headers: { Cookie: f.owner.cookie }, redirect: "manual" });
  const ro = r.headers.get("content-security-policy-report-only") ?? "";
  const enf = r.headers.get("content-security-policy") ?? "";
  hdr[p.slice(0, 40)] = { status: r.status, reportOnly: ro.slice(0, 400), enforced: enf };
  t.ok(/script-src 'self' 'nonce-[^']+' 'strict-dynamic'/.test(ro) && /report-uri \/csp-report/.test(ro), `${p.slice(0, 40)}: Content-Security-Policy-Report-Only with a nonce and report-uri`, ro.slice(0, 120));
  t.ok(/frame-ancestors 'none'/.test(enf), `${p.slice(0, 40)}: frame-ancestors 'none' enforced`, enf);
  t.ok(!/unsafe-eval/.test(ro), `${p.slice(0, 40)}: no 'unsafe-eval' in production`);
}
const n1 = hdr["/"].reportOnly.match(/nonce-([^']+)/)?.[1];
const r2 = await fetch(qa.APP + "/", { redirect: "manual" });
const n2 = (r2.headers.get("content-security-policy-report-only") ?? "").match(/nonce-([^']+)/)?.[1];
t.ok(n1 && n2 && n1 !== n2, "a fresh nonce per response");
await qa.evidence("QA-S-196-headers", hdr);

// 2. The report endpoint on :3000 (answers only)
const sample = { "csp-report": { "document-uri": `${qa.APP}/s/SECRET-TOKEN-123456?x=1`, "violated-directive": "script-src-elem", "effective-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js", "original-policy": "default-src 'self'", disposition: "report" } };
const post = (base, body, type = "application/csp-report") => fetch(base + "/csp-report", { method: "POST", headers: { "Content-Type": type }, body });
for (const [what, body, type] of [["a sample report", JSON.stringify(sample)], ["a Reporting-API batch", JSON.stringify([{ type: "csp-violation", url: `${qa.APP}/x`, body: { documentURL: `${qa.APP}/x`, effectiveDirective: "img-src", blockedURL: "https://x.example/i.png", disposition: "report" } }]), "application/reports+json"], ["not JSON", "hello"], ["empty", ""], ["70 KB", "x".repeat(70_000)]]) {
  const r = await post(qa.APP, body, type);
  t.ok(r.status === 204, `POST /csp-report with ${what}: 204`, r.status);
}
const getR = await fetch(qa.APP + "/csp-report");
t.ok([404, 405].includes(getR.status), "GET /csp-report is not served (405/404)", getR.status);

// 3. The log: a second server of the same build on :3107
const appDir = path.join(qa.ROOT, "apps", "app");
const logDir = path.join(os.tmpdir(), "qa-ui-csp");
await mkdir(logDir, { recursive: true });
const logFile = path.join(logDir, `next-3107-${qa.RUN}.log`);
const out = createWriteStream(logFile);
const nextBin = path.join(qa.ROOT, "node_modules", "next", "dist", "bin", "next");
const child = spawn(process.execPath, [nextBin, "start", "--port", "3107"], { cwd: appDir, env: { ...process.env, NEXT_DIST_DIR: ".next-qa", API_PROXY_TARGET: "http://localhost:8080", NODE_ENV: "production" } });
child.stdout.pipe(out); child.stderr.pipe(out);
try {
  const base = "http://localhost:3107";
  let up = false;
  for (let i = 0; i < 60 && !up; i++) { await qa.sleep(1000); up = await fetch(base + "/robots.txt").then((r) => r.ok).catch(() => false); }
  t.ok(up, "a second server of the QA build answers on :3107");
  if (up) {
    await post(base, JSON.stringify(sample));
    for (let i = 0; i < 69; i++) await post(base, JSON.stringify(sample)); // rate limit: 60 a minute (PER_MINUTE)
    await qa.sleep(1500);
    const log = await readFile(logFile, "utf8");
    const lines = log.split("\n").filter((l) => l.includes("csp.violation"));
    t.ok(lines.length >= 1, "the report is logged as csp.violation", lines[0]?.slice(0, 300));
    t.ok(lines.every((l) => !l.includes("SECRET-TOKEN-123456")), "the share token in the document URL is masked", lines[0]?.slice(0, 300));
    t.ok(lines.length <= 60, "reports are rate-limited (at most 60 lines a minute of 70 posted)", lines.length);
    // The app's own pages on :3107 (with the session): no violation logged by the browsers
    const own = (l) => l.includes("csp.violation") && !l.includes("evil.example") && !l.includes("localhost:8333") && !l.includes("/geometry");
    const before = (await readFile(logFile, "utf8")).split("\n").filter(own).length;
    const seen = {};
    for (const [bn, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
      const browser = await type.launch();
      const ctx = await qa.signedInContext(browser, f.owner);
      await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
      const page = await ctx.newPage();
      seen[bn] = {};
      for (const n of ["landing", "sign-in", "dashboard", "projects", "settings-general", "library", "account", "boq-log", "share", "admin"]) {
        if (n === "admin") continue;
        await page.goto(base + url(n), { waitUntil: "domcontentloaded" }).catch(() => {});
        await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
        const v = await page.evaluate(() => window.__csp ?? []).catch(() => []);
        if (v.length) seen[bn][n] = v.slice(0, 3);
      }
      await ctx.close(); await browser.close();
    }
    await qa.sleep(1500);
    const after = (await readFile(logFile, "utf8")).split("\n").filter(own).length;
    // The model geometry is a same-origin URL that redirects to the object storage, http://localhost:8333 locally: the
    // production build's default storage source is `https:` (BOQLET_STORAGE_ORIGIN unset here), so locally it is
    // reported. Not a finding for the pilot (https storage); listed in the evidence.
    const pageViolations = Object.entries(seen).flatMap(([b, v]) => Object.entries(v).flatMap(([n, x]) => x.filter((y) => !/\/geometry/.test(y)).map((y) => `${b} ${n}: ${y}`)));
    t.ok(pageViolations.length === 0, "the app's own pages (no model viewer) cause no CSP violation", pageViolations.slice(0, 6));
    t.ok(after === before, "no csp.violation logged while browsing (the local storage origin aside)", `${after - before} new lines`);
    await qa.evidence("QA-S-196-pages", { seen, logged: after - before });
  }
} finally {
  child.kill();
}
// 4. The model viewer's geometry: report-only blocks of the storage origin (local: http://localhost:8333)
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.owner);
await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`)); });
const page = await ctx.newPage();
await openScreen(page, url("boq-viewer"));
await page.waitForTimeout(4000);
const v = await page.evaluate(() => window.__csp);
console.log(`viewer on :3000 — CSP report-only events: ${JSON.stringify(v).slice(0, 300)} (local storage is http://localhost:8333; production's default storage source is https:, BOQLET_STORAGE_ORIGIN unset here)`);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
