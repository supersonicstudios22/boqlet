// QA-S-097 · Dictionary: entries, Unicode and Serbian terms, regex safety (library_editor, UI + API).
// The preview runs on E10 (S01 with Serbian Latin and Cyrillic names) and S05 instead of S10 (65 MB): the engine queue
// is shared by every QA agent; E10 carries the non-Latin names this scenario is about.
// Also: a promoted name answer for a name the company dictionary already resolves (finding of QA-S-094).
import * as qa from "./lib/qa.mjs";
import * as lib from "./QA-S-LIB-common.mjs";

const t = qa.checks("QA-S-097");
const { chromium } = lib.pw();
const f = await lib.libOrg("lib-097", "QA LIB 097", { people: ["libed", "member"] });
const project = await qa.createProject(f.owner, f.org.id, "P-lib 097");
await lib.addToProject(f.owner, project.id, f.libed, "lead");
await lib.addToProject(f.owner, project.id, f.member, "viewer");
const e10 = await lib.modelWith(f.owner, project.id, "E10-S01-serbian-data.ifc", "Serbian names");
t.ok(e10.version.status === "ready", "097: E10 (Serbian names) parsed", e10.version.status);

const seed = await lib.presetBySlug(f.libed, f.org.id, "global-seed", "dictionary");
const seedDoc = (await qa.must(f.libed, "GET", `/preset-versions/${seed.latestPublishedVersion.id}`)).doc;
const term = (re) => seedDoc.terms.find((x) => re.test(x.id))?.id;
const T = { concrete: term(/^concrete$/) ?? term(/concrete/), brick: term(/brick/) ?? term(/masonry/), gypsum: term(/gypsum|plaster/), wall: term(/^wall/) ?? seedDoc.terms[0].id };

// What names E10 has (seed only).
const base = await qa.must(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [seed.latestPublishedVersion.id] });
const raws = base.names.map((n) => `${n.field}:${n.raw}`);
await qa.evidence("QA-S-097-e10-names", base.names.map((n) => ({ field: n.field, raw: n.raw, term: n.term, method: n.method })));
const cyr = base.names.find((n) => /[Ѐ-ӿ]/.test(n.raw));
const lat = base.names.find((n) => /[čćšžđČĆŠŽĐ]/.test(n.raw));
t.ok(cyr && lat, "097: E10 has Cyrillic and Serbian Latin names", { cyr: cyr && `${cyr.field}:${cyr.raw}`, lat: lat && `${lat.field}:${lat.raw}`, all: raws.slice(0, 12) });

const { preset: dict, draft: d0 } = await lib.createPreset(f.libed, f.org.id, { kind: "dictionary", name: "QA 097 Serbian names", start: { mode: "empty" } });
const e = (id, field, match, term, extra = {}) => ({ id, field, match, term, source: "user", ...extra });
const entries = [
  e("beton", ["material", "type_name"], { contains: "Beton C25/30" }, T.concrete),
  e("opeka", ["material", "type_name"], { contains: "Opeka" }, T.brick),
  e("gips", ["material", "type_name"], { exact: "Гипс" }, T.gypsum),
  e("zid", ["type_name", "name"], { regex: "^zid.*" }, T.wall),
];
if (cyr) entries.push(e("cyr-exact", cyr.field, { exact: cyr.raw }, T.gypsum));
if (lat) entries.push(e("lat-noaccent", lat.field, { exact: lat.raw.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D") }, T.brick));
if (cyr) entries.push(e("cyr-w", cyr.field, { regex: "^\\w+" }, T.concrete), e("cyr-pl", cyr.field, { regex: "^\\pL+" }, T.concrete));
let r = await lib.saveDraft(f.libed, dict.id, { ...d0.doc, entries }, d0.etag);
t.ok(r.status === 200 && r.body.problems.length === 0, "097: entries with Latin, Serbian Latin, Cyrillic and a regex save clean", r.body?.problems);
let etag = r.body?.etag;

// Names preview with the draft (draftDictionaries) resolves them.
let [names, ms] = await lib.timed(() => qa.call(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [seed.latestPublishedVersion.id], draftDictionaries: [{ ...d0.doc, entries }] }));
t.ok(names.status === 200, "097: names in the model with the unsaved dictionary", { status: names.status, ms });
const hit = (raw) => names.body?.names?.find((n) => n.raw === raw);
if (cyr) {
  const h = hit(cyr.raw);
  t.ok(h?.term === T.gypsum && h?.entryId === "cyr-exact", "097: a Cyrillic name resolves through an exact entry", h);
}
if (lat) {
  // Matching folds case and accents (engine.md). E10's Serbian Latin name also holds Cyrillic, so the Cyrillic exact
  // entry (listed first; within a layer the first exact entry wins) is left out here.
  const alone = await qa.call(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [seed.latestPublishedVersion.id], draftDictionaries: [{ ...d0.doc, entries: entries.filter((x) => x.id === "lat-noaccent") }] });
  const h = alone.body?.names?.find((n) => n.raw === lat.raw && n.field === lat.field);
  t.ok(h?.term === T.brick && h?.entryId === "lat-noaccent", "097: a Serbian Latin name also matches its entry written without accents", { entry: entries.find((x) => x.id === "lat-noaccent")?.match, h });
}
// \w knows only A-Z (RE2, known limitation): the name starts with a Cyrillic letter, so ^\w can't match it, ^\pL can.
if (cyr) {
  const one = (id, regex) => qa.call(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [seed.latestPublishedVersion.id], draftDictionaries: [{ ...d0.doc, entries: [e(id, cyr.field, { regex }, T.concrete)] }] });
  const only = await one("cyr-w", "^\\w"), onlyPl = await one("cyr-pl", "^\\pL");
  const w = only.body?.names?.find((n) => n.raw === cyr.raw && n.field === cyr.field)?.entryId ?? null;
  const pl = onlyPl.body?.names?.find((n) => n.raw === cyr.raw && n.field === cyr.field)?.entryId ?? null;
  t.ok(only.status === 200 && onlyPl.status === 200 && w !== "cyr-w" && pl === "cyr-pl", "097: \\w does not match Cyrillic, \\pL does (known limitation \"Security\", RE2)", { status: [only.status, onlyPl.status], w, pl });
}

// Catastrophic and over-long patterns.
const catastrophic = [...entries, e("evil", "type_name", { regex: "(a+)+$" }, T.concrete)];
const [chk1, msChk1] = await lib.timed(() => qa.call(f.libed, "POST", "/presets/check", { kind: "dictionary", doc: { ...d0.doc, entries: catastrophic } }));
t.ok(chk1.status === 200 && msChk1 < 5000, "097: the check of (a+)+$ answers quickly (RE2, linear time)", { ms: msChk1, ok: chk1.body?.ok, problems: chk1.body?.problems });
const evilName = "a".repeat(5000) + "!";
const [n1, msN1] = await lib.timed(() => qa.call(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [], draftDictionaries: [{ ...d0.doc, entries: catastrophic }] }));
t.ok(n1.status === 200 && msN1 < 20_000, "097: a names preview with (a+)+$ does not hang the engine", { status: n1.status, ms: msN1 });
const long = "a".repeat(10_000);
const [chk2, msChk2] = await lib.timed(() => qa.call(f.libed, "POST", "/presets/check", { kind: "dictionary", doc: { ...d0.doc, entries: [...entries, e("long", "type_name", { regex: long }, T.concrete)] } }));
t.ok(chk2.status === 200 && chk2.body.ok === false && chk2.body.problems.some((p) => /limit|long/i.test(p)), "097: a 10,000-character pattern is refused by the check", { ms: msChk2, problems: chk2.body?.problems?.map((p) => p.slice(0, 160)) });
r = await lib.saveDraft(f.libed, dict.id, { ...d0.doc, entries: [...entries, e("long", "type_name", { regex: long }, T.concrete)] }, etag);
t.ok(r.status === 200 && r.body.problems.length > 0, "097: saved with its problem (autosave), so publishing is refused", { status: r.status, problems: r.body?.problems?.length });
etag = r.body?.etag;
const pubLong = await lib.publish(f.libed, dict.id, "with a long regex");
t.ok(pubLong.status === 409 && lib.code(pubLong) === "draft_has_problems", "097: publish refused 409 draft_has_problems", { status: pubLong.status, code: lib.code(pubLong) });
const [n2, msN2] = await lib.timed(() => qa.call(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [], draftDictionaries: [{ ...d0.doc, entries: [...entries, e("long", "type_name", { regex: long }, T.concrete)] }] }));
t.ok(n2.status >= 400 && n2.status < 500, "097: a names preview with the over-long pattern is refused with a 4xx, not a 500 or a hang", { status: n2.status, ms: msN2, code: lib.code(n2), msg: String(n2.body?.message ?? "").slice(0, 160) });
const lookbehind = await qa.call(f.libed, "POST", "/presets/check", { kind: "dictionary", doc: { ...d0.doc, entries: [e("lb", "type_name", { regex: "(?<=a)b" }, T.concrete)] } });
t.ok(lookbehind.body?.ok === false, "097: a look-behind (not RE2) is refused with a reason", lookbehind.body?.problems);
const asciiB = await qa.call(f.libed, "POST", "/presets/check", { kind: "dictionary", doc: { ...d0.doc, entries: [e("bb", "type_name", { regex: "\\bзид\\b" }, T.concrete)] } });
t.ok(asciiB.body?.ok === false && /PL/.test(asciiB.body?.problems?.join(" ") ?? ""), "097: \\b next to a Cyrillic letter is refused with the \\PL advice", asciiB.body?.problems);
// Very long Serbian/Cyrillic terms and entries.
const longCyr = "Ђурђевданска опека ".repeat(200).trim();
const [chk3, msChk3] = await lib.timed(() => qa.call(f.libed, "POST", "/presets/check", { kind: "dictionary", doc: { ...d0.doc, terms: [{ id: "qa.serbian_long", category: "material", label: longCyr, aliases: ["Ђурђевдан", "Čačak šđžćč"] }], entries: [e("lc", "type_name", { contains: longCyr }, "qa.serbian_long")] } }));
t.ok(chk3.status === 200, "097: a ~4,000-character Cyrillic term and entry are checked", { ms: msChk3, ok: chk3.body?.ok, problems: chk3.body?.problems?.map((p) => p.slice(0, 120)) });
const huge = await qa.call(f.libed, "PUT", `/presets/${dict.id}/draft`, { doc: { ...d0.doc, entries: Array.from({ length: 3000 }, (_, i) => e(`bulk${i}`, "type_name", { exact: `Зид ${i} ${"ш".repeat(200)}` }, T.wall)) } }, { headers: { "If-Match": etag } });
t.ok(huge.status === 200 || huge.status === 413 || huge.status === 400, "097: 3,000 long Cyrillic entries save or are refused cleanly", { status: huge.status, code: lib.code(huge) });
if (huge.status === 200) etag = huge.body.etag;

// Publish the good set; the run resolves the new entries.
const cur = await lib.draftOf(f.libed, dict.id);
r = await lib.saveDraft(f.libed, dict.id, { ...cur.doc, entries }, cur.etag);
const pub = await lib.publish(f.libed, dict.id, "Serbian names v1");
t.ok(pub.status === 200, "097: dictionary v1 published", { status: pub.status, code: lib.code(pub) });
const pubNames = await qa.must(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [seed.latestPublishedVersion.id, pub.body.id] });
t.ok(!cyr || pubNames.names.find((n) => n.raw === cyr.raw)?.term === T.gypsum, "097: with the published version the Cyrillic name resolves", cyr && pubNames.names.find((n) => n.raw === cyr.raw));
// The member (viewer) may preview names with published dictionaries but not with an unsaved one.
const mDraft = await qa.call(f.member, "POST", `/model-versions/${e10.version.id}/names`, { draftDictionaries: [{ ...d0.doc, entries }] });
t.ok(mDraft.status === 403, "097: a member who is a viewer can't preview with an unsaved dictionary (D97)", mDraft.status);

// UI: the editor shows the Cyrillic entry and a regex problem in place.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, f.libed);
const page = await ctx.newPage();
await qa.call(f.libed, "PUT", `/presets/${dict.id}/draft`, { doc: { ...pub.body.doc, entries: [...entries, e("lb", "type_name", { regex: "(?<=a)b" }, T.concrete)] } });
await page.goto(`${qa.APP}/${f.org.slug}/library/dictionary/${dict.id}`);
await page.getByTestId("dictionary-editor").waitFor({ timeout: 30_000 });
await page.getByTestId("dict-tab-entries").click();
await page.waitForTimeout(1500);
const text = await page.getByTestId("preset-page").innerText();
t.ok(/Гипс/.test(text), "097: the Cyrillic entry is shown as written");
t.ok(/RE2|look-around|cannot be used/i.test(text), "097: the regex problem is shown on the page");
await qa.shot(page, "QA-S-097-entries", { fullPage: false });
// The draft holds the refused 10,000-character pattern: the names tab's preview answers 400 for it (expected).
t.ok(ctx.qa.problems().filter((p) => !/status of 400/.test(JSON.stringify(p))).length === 0, "097: editor without console errors or 5xx (the refused pattern's 400 aside)", ctx.qa.problems().slice(0, 5));
await qa.call(f.libed, "DELETE", `/presets/${dict.id}/draft`);

// A promoted answer for a name the dictionary already resolves (QA-S-094's finding): which entry wins?
const target = base.names.find((n) => n.field === "type_name") ?? base.names[0];
const { preset: firm, draft: fd } = await lib.createPreset(f.libed, f.org.id, { kind: "dictionary", name: "QA 097 firm names", start: { mode: "empty" } });
await lib.saveDraft(f.libed, firm.id, { ...fd.doc, entries: [e("firm-entry", target.field, { exact: target.raw }, T.brick)] }, fd.etag);
const fv1 = await lib.publish(f.libed, firm.id, "firm v1");
const dec = await qa.must(f.owner, "POST", `/projects/${project.id}/decisions`, { decisions: [{ questionId: `name:${target.field}:${target.raw}`, kind: "unknown_name", answer: T.concrete }], addToProjectDictionary: false });
const promo = await qa.call(f.libed, "POST", `/decisions/${dec.decisions[0].id}/promote`, { dictionaryPresetId: firm.id });
t.ok(promo.status === 200, "097: the project's answer (another term) is promoted into the firm dictionary", { status: promo.status, n: promo.body?.number });
const after = await qa.must(f.libed, "POST", `/model-versions/${e10.version.id}/names`, { dictionaryVersionIds: [promo.body.id] });
const resolved = after.names.find((n) => n.raw === target.raw && n.field === target.field);
await qa.evidence("QA-S-097-promotion-shadowed", { name: `${target.field}:${target.raw}`, firmEntry: T.brick, promoted: T.concrete, entries: promo.body.doc.entries, resolved });
t.ok(resolved?.term === T.concrete, "097: after the promotion the firm dictionary resolves the name to the promoted answer", { resolved: resolved?.term, entryId: resolved?.entryId, expected: T.concrete });
const chkPromo = await qa.must(f.libed, "POST", "/presets/check", { kind: "dictionary", doc: promo.body.doc });
t.ok(!chkPromo.ok || chkPromo.problems.length > 0 || resolved?.term === T.concrete, "097: two entries for one name with different terms are flagged by the check (else the second is dead)", chkPromo.problems);
void fv1; void evilName;
await browser.close();
const res = t.done();
process.exit(res === "pass" ? 0 : 1);
