// QA-S-159 · Company presets per kind on Free (`libraryOrgPresets` 1 per kind): the second rule set 402, the first
// classification allowed; also archive/unarchive around the limit.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import { open, problems } from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-159");
const q = qa.quote;
const owner = await qa.person("qa-plan-lib-owner", "QA Plan Owner");
const org = await qa.createOrg(owner, `QA Plan Free Library ${qa.RUN}`, "qa-plan-free");
await qa.cancelSampleParse(owner, org.id);
await qa.finishSetup(owner, org.id);
const orgPresets = (kind) => qa.sql(`SELECT count(*) FROM presets WHERE org_id = ${q(org.id)} AND layer = 'org' AND kind = '${kind}' AND NOT archived`);
t.ok(orgPresets("rule_set") === "0", "a fresh Free org has no company rule set", orgPresets("rule_set"));

const shipped = (await qa.must(owner, "GET", `/orgs/${org.id}/presets?kind=rule_set`));
const source = (shipped.items ?? shipped).find((p) => p.layer !== "org" && p.latestPublishedVersion?.id);
const make = (kind, name, fromVersionId) => qa.call(owner, "POST", `/orgs/${org.id}/presets`, { kind, name, start: fromVersionId ? { mode: "copy", fromVersionId } : { mode: "empty" } });

// Exactly at the limit: the first company rule set.
const a = await make("rule_set", "Our rules", source.latestPublishedVersion.id);
t.ok(a.status === 201, "at the limit: the first company rule set is created (1 of 1)", { status: a.status, code: a.body?.code });
// One above.
const b = await make("rule_set", "Our second rules", source.latestPublishedVersion.id);
t.ok(b.status === 402 && b.body?.details?.limit === "libraryOrgPresets" && b.body?.details?.current === 1 && b.body?.details?.max === 1,
  "the second company rule set: 402 libraryOrgPresets (1 of 1)", b.body);
const b2 = await make("rule_set", "Empty rules");
t.ok(b2.status === 402, "an empty second rule set too", b2.status);
// Per kind: the first classification is allowed, the second refused.
const c1 = await make("classification", "Our codes");
t.ok(c1.status === 201, "the first classification is allowed (per kind)", { status: c1.status, code: c1.body?.code });
const c2 = await make("classification", "Our second codes");
t.ok(c2.status === 402 && c2.body?.details?.limit === "libraryOrgPresets", "the second classification: 402", c2.body);
// A project preset is not a company preset.
const project = await qa.createProject(owner, org.id, "Library project");
const pp = await qa.call(owner, "POST", `/orgs/${org.id}/presets`, { kind: "rule_set", name: "Project rules", projectId: project.id, start: { mode: "copy", fromVersionId: source.latestPublishedVersion.id } });
t.ok(pp.status === 201, "a project rule set doesn't count against the company limit", { status: pp.status, code: pp.body?.code });

// Archive and unarchive around the limit.
await qa.must(owner, "POST", `/presets/${a.body.id}/archive`).catch(async () => qa.must(owner, "PATCH", `/presets/${a.body.id}`, { archived: true }));
const afterArchive = await make("rule_set", "Our new rules", source.latestPublishedVersion.id);
t.ok(afterArchive.status === 201, "an archived company preset doesn't count: a new one fits", afterArchive.status);
const un = await qa.call(owner, "POST", `/presets/${a.body.id}/unarchive`);
const active = orgPresets("rule_set");
t.ok(un.status === 402 && active === "1", "unarchiving the old one while the new one fills the place is refused (402), staying at 1 of 1", { status: un.status, code: un.body?.code, activeCompanyRuleSets: active });
await qa.evidence("QA-S-159", { second: b.body, classification2: c2.body, unarchive: { status: un.status, body: un.body }, active });

// UI: the second rule set from Library › New.
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await open(ctx, `/${org.slug}/library/classification/new`);
await page.getByTestId("preset-name-input").waitFor({ timeout: 15_000 });
await page.getByTestId("preset-name-input").fill("Third codes (UI)");
if (await page.getByTestId("start-empty").count()) await page.getByTestId("start-empty").check();
if (await page.getByTestId("licence-ok").count()) await page.getByTestId("licence-ok").check().catch(() => {});
await page.getByTestId("create-preset-submit").click();
const dialog = page.getByTestId("limit-dialog");
const shown = await dialog.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false);
const dtext = shown ? (await dialog.innerText()).replace(/\s+/g, " ") : (await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 300);
t.ok(shown && /Company presets: 1 of 1 in use/.test(dtext), "the UI shows the limit dialog: Company presets 1 of 1", dtext);
await qa.shot(page, "QA-S-159-limit-dialog");
const probs = problems(ctx).filter((p) => !/402/.test(p));
t.ok(probs.length === 0, "no console errors other than the deliberate 402", probs);
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
