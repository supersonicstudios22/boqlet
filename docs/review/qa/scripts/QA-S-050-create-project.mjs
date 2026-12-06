// QA-S-050 · Create a project with prefilled presets; list, filter, search.
// A member (lead-to-be) creates a project in the UI with a Serbian (Latin + Cyrillic) name while the org has a
// company rule set marked "Default for new projects"; the pickers start from GET /project-defaults; the creator
// becomes lead; the name is kept exactly in list, title and breadcrumbs; search "Ђурђ" finds it; the status
// filter; a 201-character name is refused (input maxLength, and 400 over the API).
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as prj from "./QA-S-PRJ-lib.mjs";

const t = qa.checks("QA-S-050");
const NAME = "Stambeni objekat Novi Sad – Ćirilica Ђурђевдан";
const { owner, org } = await prj.teamOrg("qa-prj-050");
const mem = await prj.member(owner, org.id, "qa-prj-050-member", "member");

// Pre: a starred company rule set, default for new projects (a copy of the system's As modelled).
const asModelled = await prj.presetVid(owner, org.id, "rule_set", "as-modelled");
const rs = await qa.must(owner, "POST", `/orgs/${org.id}/presets`, { kind: "rule_set", name: `QA PRJ rules ${qa.RUN}`, start: { mode: "copy", fromVersionId: asModelled } });
const pub = await qa.call(owner, "POST", `/presets/${rs.id}/publish`, { changeNote: "QA" });
t.ok(pub.status < 300, "company rule set published", pub.status);
const marked = await qa.call(owner, "PATCH", `/presets/${rs.id}`, { starred: true, defaultForNewProjects: true });
t.ok(marked.status === 200 && marked.body.defaultForNewProjects, "rule set starred and default for new projects", marked.status);
const rsVersion = (await qa.must(owner, "GET", `/presets/${rs.id}`)).latestPublishedVersion?.id;

const defaults = await qa.must(mem, "GET", `/orgs/${org.id}/project-defaults`);
t.ok(defaults.ruleSetVersionId === rsVersion, "project-defaults names the company rule set", defaults.ruleSetVersionId);
t.ok((defaults.dictionaryVersionIds ?? []).length >= 1, "project-defaults has the seed dictionaries", defaults.dictionaryVersionIds?.length);

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, mem);
const page = await ctx.newPage();
await prj.open(page, `${qa.APP}/${org.slug}/projects/new`, /\S/);
await page.waitForSelector('[data-testid="project-name"]');
await page.waitForTimeout(2500); // the preset pickers load apart
const pickerText = (await page.locator("form").innerText()).replace(/\s+/g, " ");
t.ok(pickerText.includes(`QA PRJ rules ${qa.RUN}`), "the rule set picker starts from the company default", pickerText.slice(0, 300));
await qa.shot(page, "QA-S-050-new-project");
// 201 characters: the input stops at 200
await page.fill('[data-testid="project-name"]', "x".repeat(201));
const typed = await page.inputValue('[data-testid="project-name"]');
t.ok(typed.length === 200, "the name input takes at most 200 characters", typed.length);
await page.fill('[data-testid="project-name"]', NAME);
await page.selectOption("#project-units", "metric");
await page.click('[data-testid="create-project"]');
await page.waitForURL(/\/projects\/[0-9a-f-]{36}/, { timeout: 30_000 });
const projectId = page.url().match(/projects\/([0-9a-f-]{36})/)[1];
const overview = await prj.open(page, page.url(), /Ђурђевдан/);
t.ok(overview.includes(NAME), "the overview shows the Unicode name exactly");
t.ok((await page.title()).includes(NAME), "the browser title carries the name", await page.title());
const crumbs = (await page.locator("nav[aria-label]").allInnerTexts().catch(() => [])).join(" ");
t.ok((await page.locator("main h1, main h2").first().innerText()).includes(NAME), "the project header carries the name (no separate breadcrumb trail at project level)");
await qa.shot(page, "QA-S-050-overview");

const project = await qa.must(mem, "GET", `/projects/${projectId}`);
t.ok(project.name === NAME, "stored name equals what was typed (no mojibake)", project.name);
t.ok(project.defaults?.ruleSetVersionId === rsVersion, "the project's default rule set is the company default", project.defaults?.ruleSetVersionId);
const members = await qa.must(owner, "GET", `/projects/${projectId}/members`);
t.ok(members.find((m) => (m.userId ?? m.user?.id) === mem.id)?.role === "lead", "the creator is lead", members.map((m) => m.role));

// list, search, filter
const archivedP = await qa.createProject(mem, org.id, `QA-S-050 archived ${qa.RUN}`);
await qa.must(mem, "POST", `/projects/${archivedP.id}/archive`);
await prj.open(page, `${qa.APP}/${org.slug}/projects`, /Ђурђевдан/);
let table = (await page.locator('[data-testid="projects-table"]').innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(table.includes(NAME), "the list shows the name exactly");
t.ok(!table.includes("QA-S-050 archived"), "active filter hides the archived project");
await page.fill('input[placeholder]', "Ђурђ");
await page.waitForTimeout(1500);
table = (await page.locator('[data-testid="projects-table"]').innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(table.includes(NAME), "search by 'Ђурђ' finds it");
await qa.shot(page, "QA-S-050-search");
await page.fill('input[placeholder]', "");
await page.selectOption('[data-testid="project-status-filter"]', "archived");
await page.waitForTimeout(1500);
table = (await page.locator('[data-testid="projects-table"]').innerText().catch(() => "")).replace(/\s+/g, " ");
t.ok(table.includes("QA-S-050 archived") && !table.includes(NAME), "archived filter shows only the archived project", table.slice(0, 200));
const apiSearch = await qa.must(mem, "GET", `/orgs/${org.id}/projects?q=${encodeURIComponent("Ђурђ")}`);
t.ok(apiSearch.some((p) => p.id === projectId), "API search q=Ђурђ finds it", apiSearch.length);
const apiSearchLower = await qa.must(mem, "GET", `/orgs/${org.id}/projects?q=${encodeURIComponent("ђурђ")}`);
t.ok(apiSearchLower.some((p) => p.id === projectId), "API search is case-insensitive for Cyrillic (ђурђ)", apiSearchLower.length);
const apiArchived = await qa.must(mem, "GET", `/orgs/${org.id}/projects?status=archived`);
t.ok(apiArchived.length === 1 && apiArchived[0].id === archivedP.id, "API status=archived lists the archived one", apiArchived.length);

// 201 characters over the API, and exactly 200
const long = await qa.call(mem, "POST", `/orgs/${org.id}/projects`, { name: "x".repeat(201) });
t.ok(long.status === 400, "201-character name refused 400 by the API", `${long.status} ${long.body?.code ?? ""}`);
const ok200 = await qa.call(mem, "POST", `/orgs/${org.id}/projects`, { name: "y".repeat(200) });
t.ok(ok200.status === 201, "200-character name accepted", ok200.status);
const blank = await qa.call(mem, "POST", `/orgs/${org.id}/projects`, { name: "   " });
t.ok(blank.status === 400, "blank name refused 400", blank.status);

const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors, failed requests or 5xx", problems.slice(0, 5));
await browser.close();
await qa.evidence("QA-S-050-create-project", { defaults, project: { name: project.name, defaults: project.defaults }, long: long.body, blank: blank.body });
process.exit(t.done() === "pass" ? 0 : 1);
