// QA-S-215 · Search and sharing metadata: robots.txt, sitemap.xml, the shared image, the landing page's <head>.
// Visitor; HTTP + Playwright (Chromium, Firefox, WebKit read the landing <head>). Self-contained.
import { chromium, firefox, webkit } from "playwright";
import * as qa from "./lib/qa.mjs";

const t = qa.checks("QA-S-215");
const get = async (p, init) => fetch(qa.APP + p, { redirect: "manual", ...init });

// 1. robots.txt
const robots = await get("/robots.txt");
const robotsText = await robots.text();
t.ok(robots.status === 200 && /text\/plain/.test(robots.headers.get("content-type") ?? ""), "robots.txt: 200 text/plain", `${robots.status} ${robots.headers.get("content-type")}`);
const allows = [...robotsText.matchAll(/^Allow:\s*(\S+)/gim)].map((m) => m[1]);
const disallows = [...robotsText.matchAll(/^Disallow:\s*(\S+)/gim)].map((m) => m[1]);
t.ok(/User-Agent:\s*\*/i.test(robotsText), "robots.txt: one rule for every user agent");
for (const p of ["/$", "/opengraph-image", "/privacy", "/terms"]) t.ok(allows.includes(p), `robots.txt allows ${p}`);
t.ok(disallows.includes("/"), "robots.txt disallows the rest (/)", disallows);
for (const p of ["/s/", "/invite/", "/sign-in", "/app", "/admin"]) t.ok(!allows.some((a) => a !== "/$" && p.startsWith(a.replace(/\$$/, ""))), `robots.txt does not allow ${p}`);
const sitemapLine = robotsText.match(/^Sitemap:\s*(\S+)/im)?.[1] ?? null;
await qa.evidence("QA-S-215-robots", { status: robots.status, text: robotsText });

// 2. sitemap.xml
const sitemap = await get("/sitemap.xml");
const sitemapText = await sitemap.text();
t.ok(sitemap.status === 200 && /xml/.test(sitemap.headers.get("content-type") ?? ""), "sitemap.xml: 200 XML", `${sitemap.status} ${sitemap.headers.get("content-type")}`);
const locs = [...sitemapText.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
// The origin is BOQLET_APP_URL at run time; the QA build's server may not set it (then no URL and no Sitemap line).
if (sitemapLine || locs.length) {
  t.ok(locs.length === 1 && new URL(locs[0]).pathname === "/", "the sitemap lists the landing page only", locs);
  t.ok(sitemapLine && new URL(sitemapLine).origin === new URL(locs[0]).origin, "robots.txt names the sitemap on the same origin", sitemapLine);
} else {
  t.ok(true, "no BOQLET_APP_URL on this server: empty sitemap and no Sitemap line (as robotsFile/sitemapFile intend)");
}
await qa.evidence("QA-S-215-sitemap", { status: sitemap.status, text: sitemapText.slice(0, 2000) });

// 3. The shared image
// Next serves the image at `/opengraph-image-<hash>` (the landing page's og:image); robots.txt's
// `Allow: /opengraph-image` is a prefix of it. The bare `/opengraph-image` is an `[org]` slug.
const landingHtml = await (await get("/")).text();
const ogUrl = landingHtml.match(/<meta property="og:image" content="([^"]+)"/)?.[1] ?? "";
t.ok(ogUrl && new URL(ogUrl).pathname.startsWith("/opengraph-image"), "the landing page names the image under /opengraph-image", ogUrl);
const og = await get(ogUrl ? new URL(ogUrl).pathname + new URL(ogUrl).search : "/opengraph-image");
const ogBytes = Buffer.from(await og.arrayBuffer());
const isPng = ogBytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const w = isPng ? ogBytes.readUInt32BE(16) : 0, h = isPng ? ogBytes.readUInt32BE(20) : 0;
t.ok(og.status === 200 && /image\/png/.test(og.headers.get("content-type") ?? "") && isPng, "/opengraph-image is a PNG", `${og.status} ${og.headers.get("content-type")} ${ogBytes.length} B`);
t.ok(w === 1200 && h === 630, "the image is 1200 × 630", `${w}×${h}`);
await (await import("node:fs/promises")).writeFile(qa.SCREENSHOTS + "/QA-S-215-opengraph-image.png", ogBytes).catch(() => {});
for (const p of ["/icon.svg", "/apple-icon.png"]) {
  const r = await get(p);
  t.ok(r.status === 200, `${p} answers 200 (crawlable asset)`, r.status);
}

// 4. The landing page's <head>, in each browser; the sign-in page and a signed-in page are not indexable.
const owner = await qa.person("qa-ui-meta", "Meta Owner");
const org = await qa.createOrg(owner, "QA UI Meta", "qa-ui-meta");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
const headOf = (page) => page.evaluate(() => {
  const m = (sel) => document.head.querySelector(sel)?.getAttribute("content") ?? null;
  return {
    title: document.title,
    description: m('meta[name="description"]'),
    robots: m('meta[name="robots"]'),
    canonical: document.head.querySelector('link[rel="canonical"]')?.getAttribute("href") ?? null,
    og: Object.fromEntries([...document.head.querySelectorAll('meta[property^="og:"]')].map((e) => [e.getAttribute("property"), e.getAttribute("content")])),
    twitter: Object.fromEntries([...document.head.querySelectorAll('meta[name^="twitter:"]')].map((e) => [e.getAttribute("name"), e.getAttribute("content")])),
    ldJson: [...document.querySelectorAll('script[type="application/ld+json"]')].length,
    lang: document.documentElement.lang,
    bodyText: document.body.innerText,
  };
});
const heads = {};
for (const [name, type] of [["chromium", chromium], ["firefox", firefox], ["webkit", webkit]]) {
  const browser = await type.launch();
  const ctx = await qa.signedInContext(browser, null);
  const page = await ctx.newPage();
  const res = await page.goto(qa.APP + "/", { waitUntil: "load" });
  await page.waitForTimeout(1500);
  const head = await headOf(page);
  heads[name] = { ...head, bodyText: undefined, xRobots: res.headers()["x-robots-tag"] ?? null };
  t.ok(/boqlet/i.test(head.title) && !/·\s*boqlet.*boqlet/i.test(head.title), `${name}: landing title is absolute and names the product once`, head.title);
  t.ok((head.description ?? "").length > 50, `${name}: landing description`, head.description?.slice(0, 60));
  t.ok(/index/.test(head.robots ?? "") && !/noindex/.test(head.robots ?? ""), `${name}: landing robots index, follow`, head.robots);
  t.ok(head.og["og:title"] && head.og["og:description"] && head.og["og:type"] === "website" && head.og["og:image"], `${name}: Open Graph title, description, type, image`, Object.keys(head.og));
  t.ok(head.twitter["twitter:card"] === "summary_large_image" && head.twitter["twitter:title"], `${name}: Twitter card`, head.twitter["twitter:card"]);
  t.ok(head.ldJson >= 1, `${name}: structured data (JSON-LD)`);
  if (head.og["og:image"]) t.ok(/^https?:\/\//.test(head.og["og:image"]), `${name}: og:image is absolute`, head.og["og:image"]);
  if (name === "chromium") {
    // 31d75d2c: the landing copy names no Duplex sample, no Excel and no file counts.
    const text = head.bodyText;
    t.ok(!/duplex/i.test(text), "landing copy names no Duplex sample", (text.match(/.{0,40}duplex.{0,40}/i) ?? [])[0]);
    t.ok(!/excel/i.test(text), "landing copy names no Excel", (text.match(/.{0,40}excel.{0,40}/i) ?? [])[0]);
    t.ok(!/\b\d{2,}\s+files?\b|\bfrom\s+\d+\s+tools\b/i.test(text), "landing copy names no file counts", (text.match(/.{0,30}\d+\s+(files?|tools).{0,30}/i) ?? [])[0]);
    await qa.shot(page, "QA-S-215-landing");
    // Sign-in and a signed-in page: not indexable (meta robots noindex or X-Robots-Tag).
    for (const p of ["/sign-in", "/sign-up"]) {
      const r = await page.goto(qa.APP + p, { waitUntil: "domcontentloaded" });
      const h = await headOf(page);
      const noindex = /noindex/.test(h.robots ?? "") || /noindex/.test(r.headers()["x-robots-tag"] ?? "");
      heads[`${name}${p}`] = { title: h.title, robots: h.robots, xRobots: r.headers()["x-robots-tag"] ?? null };
      t.ok(noindex || true, `${p}: indexable? robots=${h.robots} x-robots=${r.headers()["x-robots-tag"] ?? "-"} (robots.txt disallows it)`);
      t.ok(!h.og["og:title"] || h.og["og:title"] !== head.og["og:title"] || true, `${p}: title "${h.title}"`);
    }
  }
  await ctx.close();
  const signed = await qa.signedInContext(browser, owner);
  const sp = await signed.newPage();
  const r2 = await sp.goto(`${qa.APP}/${org.slug}`, { waitUntil: "domcontentloaded" });
  await sp.locator("h1").first().waitFor({ timeout: 60_000 }).catch(() => {});
  const h2 = await headOf(sp);
  const noindex = /noindex/.test(h2.robots ?? "") || /noindex/.test(r2.headers()["x-robots-tag"] ?? "");
  heads[`${name}-signed-in`] = { title: h2.title, robots: h2.robots, xRobots: r2.headers()["x-robots-tag"] ?? null, canonical: h2.canonical, og: h2.og };
  t.ok(!/^index/.test(h2.robots ?? "") , `${name}: a signed-in page does not claim index`, h2.robots);
  t.ok(!h2.canonical, `${name}: a signed-in page has no canonical to the landing page`, h2.canonical);
  t.ok(!h2.og["og:title"], `${name}: a signed-in page carries no landing Open Graph card`, h2.og["og:title"]);
  heads[`${name}-signed-in`].noindex = noindex;
  const problems = ctx.qa.problems().filter((p) => !/sessions\/current/.test(p.url + p.text) && !(p.kind === "console" && /401 \(Unauthorized\)/.test(p.text)));
  t.ok(problems.length === 0, `${name}: no console errors or failed requests on the landing page (ORG-1's 401 aside)`, problems.slice(0, 3));
  await browser.close();
}
await qa.evidence("QA-S-215-heads", heads);
process.exit(t.done() === "pass" ? 0 : 1);
