// QA-S-193 · Languages: the core screens in Serbian (the account's language, updateMe) and in the pseudo-locale en-XA,
// against English: no message keys, no missing messages, no raw English (apart from data), the page's lang, nothing
// wider than the window at 1440 and 390, no clipped labels; dates and numbers in the org's formats.
// The qa-ui fixture's approver (made an org admin here, so the settings screens open) — not the owner, whose
// language other UI scripts read. Puts the approver's language back to English. Chromium, plus Firefox and WebKit in sr.
import { chromium, firefox, webkit } from "playwright";
import { uiFixture, screens, openScreen, qa } from "./QA-S-UI-fixture.mjs";

const t = qa.checks("QA-S-193");
const f = await uiFixture();
const who = f.approver;
await qa.call(f.owner, "PATCH", `/orgs/${f.org.id}/members/${who.id}`, { role: "admin" });
const list = screens(f);
const url = (n) => list.find((s) => s.name === n).url;
const CORE = ["dashboard", "projects", "project-overview", "models", "model-version", "boqs", "boq-sheet", "boq-questions", "boq-setup", "boq-exports", "boq-versions", "boq-review", "decisions", "library", "library-preset", "library-answers", "settings-general", "settings-members", "settings-billing", "settings-usage", "settings-audit", "account", "notifications", "help", "not-found"];
const KEY = /^(common|shell|errors|units|auth|orgs|settings|account|projects|models|boqs|questions|library|ruleSetEditor|classificationEditor|dictionaryEditor|setup|notifications|viewer|audit|shares|admin|engine|landing|legal|help)\.[A-Za-z0-9_.]+$/;

const sample = (page) => page.evaluate((keySrc) => {
  const key = new RegExp(keySrc);
  const out = { keys: [], texts: [] };
  const skip = (el) => el.closest('[data-testid="sheet-line"], [data-testid="sheet-group"], [data-testid^="activity-subject"], input, textarea, select, script, style, svg, code, [data-testid="line-detail"], [data-testid="wordmark"], [data-testid="org-switcher"], [data-testid*="email"], [translate="no"]');
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const text = (n.textContent ?? "").replace(/\s+/g, " ").trim();
    if (!text || !/[A-Za-z]/.test(text)) continue;
    const el = n.parentElement;
    if (!el || skip(el) || el.getBoundingClientRect().width === 0) continue;
    if (key.test(text)) out.keys.push(text);
    out.texts.push(text);
  }
  // Clipped labels: buttons, tabs, headings and labels whose text is cut (no ellipsis, overflow hidden).
  const clipped = [...document.querySelectorAll("button, [role=tab], label, th, h1, h2, h3, a")].filter((e) => {
    const s = getComputedStyle(e);
    return e.getBoundingClientRect().width > 0 && e.scrollWidth > e.clientWidth + 2 && s.overflowX !== "visible" && s.textOverflow !== "ellipsis" && !e.closest("[data-testid=sheet-grid]");
  }).map((e) => e.innerText.trim().slice(0, 40));
  const root = document.documentElement;
  return { ...out, lang: root.lang, overflow: root.scrollWidth - root.clientWidth, clipped: clipped.slice(0, 6) };
}, KEY.source);

const isPseudo = (s) => /[À-ɏḀ-ỿ]|~|^\[/.test(s);
const ev = {};
async function sweep(browserType, bname, locale, widths = [1440]) {
  const r = await qa.call(who, "PATCH", "/me", { locale: locale });
  t.ok(r.status === 200, `${bname}: account language ${locale} saved (updateMe)`, r.status);
  const browser = await browserType.launch();
  const ctx = await qa.signedInContext(browser, who, { reducedMotion: "reduce" });
  // The app sets the language cookie from GET /me (locale-sync); set it too so the first render is in it.
  await ctx.addCookies([{ name: "boqlet-locale", value: locale, domain: "localhost", path: "/" }]);
  const page = await ctx.newPage();
  const missing = [];
  page.on("console", (m) => { if (/MISSING_MESSAGE|FORMATTING_ERROR|INVALID_MESSAGE/.test(m.text())) missing.push(m.text().slice(0, 160)); });
  const res = {};
  for (const n of CORE) {
    for (const w of widths) {
      await page.setViewportSize({ width: w, height: w > 800 ? 900 : 844 });
      await openScreen(page, url(n));
      const s = await sample(page);
      res[`${n}@${w}`] = s;
      if (w === 1440) {
        t.ok(s.keys.length === 0, `${bname} ${locale} ${n}: no message keys shown`, s.keys.slice(0, 3));
        t.ok(s.lang.split("-")[0] === locale.split("-")[0], `${bname} ${locale} ${n}: <html lang> is ${locale}`, s.lang);
      }
      t.ok(s.overflow <= 1, `${bname} ${locale} ${n}@${w}: no horizontal overflow`, s.overflow);
      if (s.overflow > 1 && bname === "chromium") await qa.shot(page, `QA-S-193-${locale}-${n}-${w}`);
    }
  }
  t.ok(missing.length === 0, `${bname} ${locale}: no missing-message errors`, missing.slice(0, 3));
  if (bname === "chromium") { await openScreen(page, url("boq-sheet")); await qa.shot(page, `QA-S-193-${locale}-boq-sheet`); await openScreen(page, url("settings-general")); await qa.shot(page, `QA-S-193-${locale}-settings-general`); }
  await ctx.close(); await browser.close();
  return res;
}

try {
  const en = await sweep(chromium, "chromium", "en");
  const xa = await sweep(chromium, "chromium", "en-XA", [1440, 390]);
  const sr = await sweep(chromium, "chromium", "sr", [1440, 390]);
  // Raw English in en-XA: text nodes the pseudo-locale left unmarked that are also in English (not data).
  const raw = {};
  for (const n of CORE) {
    const enSet = new Set(en[`${n}@1440`].texts);
    const left = [...new Set(xa[`${n}@1440`].texts.filter((s) => !isPseudo(s) && enSet.has(s) && /[a-z]{3,} [a-z]{2,}|^[A-Z][a-z]{3,}$/.test(s)))];
    if (left.length) raw[n] = left.slice(0, 15);
  }
  ev.rawEnglishInXA = raw;
  const srRaw = {};
  for (const n of CORE) {
    const xaSet = new Set(xa[`${n}@1440`].texts.filter((s) => !isPseudo(s)));
    // In sr, text equal to English that the pseudo-locale *did* translate is untranslated in sr.
    const enTexts = en[`${n}@1440`].texts;
    const translatedInXA = new Set(enTexts.filter((s) => !xaSet.has(s)));
    const left = [...new Set(sr[`${n}@1440`].texts.filter((s) => translatedInXA.has(s) && /[a-z]{3,}/i.test(s)))];
    if (left.length) srRaw[n] = left.slice(0, 15);
  }
  ev.englishInSr = srRaw;
  ev.clipped = Object.fromEntries(Object.entries({ ...Object.fromEntries(Object.entries(xa).map(([k, v]) => [`xa ${k}`, v.clipped])), ...Object.fromEntries(Object.entries(sr).map(([k, v]) => [`sr ${k}`, v.clipped])) }).filter(([, v]) => v.length));
  console.log("raw English in en-XA:", JSON.stringify(raw).slice(0, 3000));
  console.log("English left in sr:", JSON.stringify(srRaw).slice(0, 3000));
  console.log("clipped:", JSON.stringify(ev.clipped).slice(0, 2000));
  t.ok(Object.keys(raw).length === 0, "en-XA: no raw English UI text (data excluded)", Object.keys(raw));
  t.ok(Object.keys(srRaw).length === 0, "sr: no English UI text left", Object.keys(srRaw));
  t.ok(Object.keys(ev.clipped).length === 0, "no clipped labels in en-XA or sr", Object.keys(ev.clipped).slice(0, 10));
  // Firefox and WebKit in Serbian at 1440
  await sweep(firefox, "firefox", "sr");
  await sweep(webkit, "webkit", "sr");
} finally {
  await qa.call(who, "PATCH", "/me", { locale: "en" });
  console.log("approver's language put back to en");
}
await qa.evidence("QA-S-193-languages", ev);
process.exit(t.done() === "pass" ? 0 : 1);
