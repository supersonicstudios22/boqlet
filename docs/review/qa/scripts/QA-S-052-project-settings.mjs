// QA-S-052 · Project settings: edit, default presets, newer-version badge.
// A lead edits the general settings (saved, audited); the project's default rule set has a newer published version:
// the badge offers "Use version 2" (BR-07, never automatic); a default classification whose preset is archived is
// warned about; the estimator sees the settings read-only (S17).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-052");
const { owner, org } = await prj.teamOrg("qa-prj-052");
const lead = await prj.member(owner, org.id, "qa-prj-052-lead", "member");
const est = await prj.member(owner, org.id, "qa-prj-052-est", "member");

// company rule set v1 and a company classification (copies of system presets)
const asModelled = await prj.presetVid(owner, org.id, "rule_set", "as-modelled");
const rs = await qa.must(owner, "POST", `/orgs/${org.id}/presets`, { kind: "rule_set", name: `QA052 rules ${qa.RUN}`, start: { mode: "copy", fromVersionId: asModelled } });
await qa.must(owner, "POST", `/presets/${rs.id}/publish`, { changeNote: "v1" });
const v1 = (await qa.must(owner, "GET", `/presets/${rs.id}`)).latestPublishedVersion.id;
const sysClass = (await qa.must(owner, "GET", `/orgs/${org.id}/presets?kind=classification`)).find((p) => p.layer === "system" && p.latestPublishedVersion);
const cl = await qa.must(owner, "POST", `/orgs/${org.id}/presets`, { kind: "classification", name: `QA052 codes ${qa.RUN}`, start: { mode: "copy", fromVersionId: sysClass.latestPublishedVersion.id } });
await qa.must(owner, "POST", `/presets/${cl.id}/publish`, { changeNote: "v1" });
const clV1 = (await qa.must(owner, "GET", `/presets/${cl.id}`)).latestPublishedVersion.id;

const project = await qa.createProject(lead, org.id, `QA-S-052 ${qa.RUN}`, { defaults: { ruleSetVersionId: v1, classificationVersionIds: [clV1] } });
await prj.toProject(lead, project.id, est, "estimator");
t.ok(project.defaults.ruleSetVersionId === v1, "project made with the company rule set v1", project.defaults.ruleSetVersionId);

// v2 of the rule set (a draft from v1 with a changed description), and the classification archived
const v1doc = (await qa.must(owner, "GET", `/preset-versions/${v1}`)).doc;
const draft = await qa.call(owner, "PUT", `/presets/${rs.id}/draft`, { doc: { ...v1doc, meta: { ...v1doc.meta, description: "QA v2" } } });
t.ok(draft.status === 200, "v2 draft saved", draft.status);
const pub2 = await qa.call(owner, "POST", `/presets/${rs.id}/publish`, { changeNote: "v2" });
t.ok(pub2.status < 300, "v2 published", pub2.status);
const v2 = (await qa.must(owner, "GET", `/presets/${rs.id}`)).latestPublishedVersion.id;
await qa.must(owner, "POST", `/presets/${cl.id}/archive`);

const p1 = await qa.must(lead, "GET", `/projects/${project.id}`);
t.ok(p1.defaults.ruleSetVersionId === v1, "the project default stays on v1 after v2 is published (BR-07)", p1.defaults.ruleSetVersionId);
const info = (p1.defaultPresets ?? []).find((x) => x.presetId === rs.id);
t.ok(info?.newerVersionAvailable === 2 && info?.latestVersionId === v2, "defaultPresets says version 2 is newer", info);
t.ok((p1.defaultPresets ?? []).find((x) => x.presetId === cl.id)?.archived === true, "defaultPresets marks the archived classification");

const browser = await chromium.launch();
// lead: edit general settings
const ctx = await qa.signedInContext(browser, lead);
const page = await ctx.newPage();
const url = `${qa.APP}/${org.slug}/projects/${project.id}/settings`;
let text = await prj.open(page, url, /version 2 is published/);
t.ok(/version 2 is published \(this uses version 1\)/.test(text), "the newer-version badge shows", (text.match(/[^.]*version 2 is published[^.)]*\)/) ?? [""])[0]);
t.ok(/is archived\. It keeps working; choose another one\./.test(text), "the archived default classification is warned about");
await qa.shot(page, "QA-S-052-badge", { fullPage: true });
const NEW = `QA-S-052 renamed Đurđevdan ${qa.RUN}`;
await page.fill('[data-testid="project-settings-name"]', NEW);
await page.fill("#p-code", "P-052");
await page.fill("#p-client", "Klijent d.o.o.");
await page.selectOption("#p-units", "imperial");
await page.click('[data-testid="project-settings-save"]');
await page.waitForTimeout(2000);
const p2 = await qa.must(lead, "GET", `/projects/${project.id}`);
t.ok(p2.name === NEW && p2.code === "P-052" && p2.client === "Klijent d.o.o." && p2.unitSystem === "imperial", "general settings saved", { name: p2.name, code: p2.code, client: p2.client, unitSystem: p2.unitSystem });
// use version 2
const useBtn = page.getByRole("button", { name: "Use version 2" });
t.ok(await useBtn.isVisible(), "'Use version 2' offered to the lead");
await useBtn.click();
await page.waitForTimeout(2500);
const p3 = await qa.must(lead, "GET", `/projects/${project.id}`);
t.ok(p3.defaults.ruleSetVersionId === v2, "'Use version 2' moves the default to v2", p3.defaults.ruleSetVersionId);
t.ok(p3.defaults.classificationVersionIds?.includes(clV1), "moving the rule set leaves the classification as it was", p3.defaults.classificationVersionIds);
text = await prj.open(page, url, /\S/);
t.ok(!/version 2 is published/.test(text), "the badge goes once v2 is used");
const audit = await qa.must(lead, "GET", `/projects/${project.id}/audit?limit=50`);
const actions = (audit.items ?? audit).map((a) => a.action);
t.ok(actions.filter((a) => a === "project.updated").length >= 2, "the edits are audited (project.updated)", actions.slice(0, 10));
const leadProblems = ctx.qa.problems();
t.ok(leadProblems.length === 0, "lead: no console errors, failed requests or 5xx", leadProblems.slice(0, 5));

// estimator: read-only
const ectx = await qa.signedInContext(browser, est);
const epage = await ectx.newPage();
await prj.open(epage, url, /\S/);
await epage.waitForSelector('[data-testid="project-settings-name"]');
t.ok(await epage.locator('[data-testid="project-settings-name"]').isDisabled(), "estimator: name field disabled");
t.ok((await epage.locator('[data-testid="project-settings-save"]').count()) === 0, "estimator: no Save button");
t.ok((await epage.getByRole("button", { name: /Use version/ }).count()) === 0, "estimator: no 'Use version' button");
t.ok((await epage.locator('[data-testid="archive-toggle"]').count()) === 0, "estimator: no archive button");
await qa.shot(epage, "QA-S-052-estimator", { fullPage: true });
const denied = await qa.call(est, "PATCH", `/projects/${project.id}`, { name: "hijack" });
t.ok(denied.status === 403, "estimator PATCH project answers 403", denied.status);
const eProblems = ectx.qa.problems();
t.ok(eProblems.length === 0, "estimator: no console errors, failed requests or 5xx", eProblems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-052-settings", { defaultPresets: p1.defaultPresets, after: p3.defaults, actions: actions.slice(0, 12), denied: denied.body });
process.exit(t.done() === "pass" ? 0 : 1);
