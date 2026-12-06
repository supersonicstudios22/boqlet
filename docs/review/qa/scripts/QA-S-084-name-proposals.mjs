// QA-S-084 · Name proposals from bSDD and the name suggester (estimator; UI + API). S01's name questions.
// Changes the platform's bsddLookupAllowed and puts it back. The suggester part is blocked unless the API runs with
// BOQLET_NAME_SUGGESTER_URL (no suggester ships, known-limitations "AI name suggestions").
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as run from "./QA-S-069-085-run-lib.mjs";

const t = qa.checks("QA-S-084");
const { owner, org, project, people } = await run.runOrg("s084", ["est"]);
const { est } = people;
const s01 = await run.modelWith(est, project.id, "S01", "Wall");
const boq = await qa.createBoq(est, project.id, "Names", { models: [{ modelId: s01.model.id, modelVersionId: s01.version.id, discipline: "architecture" }] });
const r = await run.generateAndWait(est, boq.currentRevision.id);
const q = (await run.questions(est, r.id)).find((x) => x.kind === "unknown_name");
const original = (await qa.adminCall("GET", "/admin/settings")).body;
const browser = await chromium.launch();
const setPlatform = (allowed) => qa.adminCall("PUT", "/admin/settings", { bsddLookupAllowed: allowed, reason: "QA-S-084" });
try {
  t.ok(original && typeof original.bsddLookupAllowed === "boolean", "the platform settings read", { bsdd: original?.bsddLookupAllowed, ai: original?.nameSuggestionsAllowed });
  if (original.bsddLookupAllowed) await setPlatform(false);
  // 1. Switches off: no "Suggest terms"; the API makes no lookup and says why.
  const ctx = await qa.signedInContext(browser, est);
  const page = await ctx.newPage();
  const tab = `${qa.APP}/${org.slug}/projects/${project.id}/boqs/${boq.id}?tab=questions`;
  await page.goto(tab);
  await page.getByTestId("question-row").first().waitFor({ timeout: 30_000 });
  t.ok(await page.getByTestId("question-suggest").count() === 0, "switches off: no \"Suggest terms\"");
  const off = await qa.call(est, "POST", `/projects/${project.id}/name-proposals`, { field: q.field, raw: q.raw });
  t.ok(off.status === 200 && off.body.proposals.length === 0 && off.body.sources.bsdd === "not_allowed", "switches off: no proposals, bsdd not_allowed", off.body?.sources);
  // 3. The org opts in while the platform disallows it.
  const orgNow = await qa.must(owner, "GET", `/orgs/${org.id}`);
  const refused = await qa.call(owner, "PATCH", `/orgs/${org.id}`, { settings: { ...orgNow.settings, bsddLookup: true } });
  t.ok(refused.status === 409 && refused.body?.code === "not_allowed_by_platform", "opting in while the platform disallows answers 409 not_allowed_by_platform", `${refused.status} ${refused.body?.code} ${JSON.stringify(refused.body?.details ?? {})}`);
  const aiRefused = await qa.call(owner, "PATCH", `/orgs/${org.id}`, { settings: { ...orgNow.settings, aiNameSuggestions: true } });
  t.ok(aiRefused.status === 409 && aiRefused.body?.code === "not_allowed_by_platform", "the same for the name suggester", `${aiRefused.status} ${aiRefused.body?.code}`);
  // 2. The platform allows bSDD; the org opts in; "Suggest terms".
  const allow = await setPlatform(true);
  t.ok(allow.status === 200 && allow.body.bsddLookupAllowed === true, "the platform admin allows bSDD", allow.status);
  const optIn = await qa.call(owner, "PATCH", `/orgs/${org.id}`, { settings: { ...orgNow.settings, bsddLookup: true } });
  t.ok(optIn.status === 200 && optIn.body.settings.bsddLookup === true, "the org opts in", `${optIn.status} ${optIn.body?.code ?? ""}`);
  const before = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  await page.goto(tab);
  const row = page.locator(`[data-question-id="${q.id}"]`);
  await row.getByTestId("question-suggest").waitFor({ timeout: 30_000 });
  await row.getByTestId("question-suggest").click();
  await Promise.race([row.getByTestId("question-proposals").waitFor({ timeout: 45_000 }), row.getByTestId("question-proposals-none").waitFor({ timeout: 45_000 }), page.getByRole("alert").first().waitFor({ timeout: 45_000 })]).catch(() => {});
  const chips = await row.getByTestId("question-proposal").count();
  // "bSDD found nothing that matches." (no chips): read from the page once it is drawn.
  const noneEl = page.getByTestId("question-proposals-none").first();
  const none = chips === 0 && await noneEl.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false) ? await noneEl.innerText() : "";
  const api = await qa.call(est, "POST", `/projects/${project.id}/name-proposals`, { field: q.field, raw: q.raw });
  await qa.shot(page, "QA-S-084-suggest");
  t.ok(api.status === 200 && ["used", "cached", "unavailable"].includes(api.body.sources.bsdd), "the lookup runs (used/cached) or says bSDD didn't answer (unavailable)", api.body?.sources);
  const afterAsk = await qa.must(est, "GET", `/projects/${project.id}/decisions`);
  t.ok(afterAsk.length === before.length, "asking applies nothing", [before.length, afterAsk.length]);
  if (chips > 0) {
    const src = await row.getByTestId("question-proposal-source").first().innerText().catch(() => "");
    t.ok(/bsdd/i.test(src) || (await row.getByTestId("question-proposal-link").count()) > 0, "a chip names its bSDD class", src);
    await row.getByTestId("question-proposal").first().click();
    let saved;
    for (let i = 0; i < 20 && !saved; i++) { saved = (await qa.must(est, "GET", `/projects/${project.id}/decisions`)).find((d) => d.questionId === q.id); if (!saved) await qa.sleep(500); }
    t.ok(saved, "a click on a chip answers the question", saved?.answer);
  } else {
    t.ok(api.body.sources.bsdd === "unavailable" || none.length > 0, "offline (or no class found): the tab says so and applies nothing (review E-29)", { none, sources: api.body.sources });
  }
  t.ok(ctx.qa.problems().filter((p) => !/bsdd|buildingsmart/i.test(p.url)).length === 0, "no console errors, failed requests or 5xx", ctx.qa.problems().slice(0, 5));
  // The suggester: no suggester configured here.
  t.ok(["unconfigured", "not_allowed", "off"].includes(api.body.sources.ai), "the name suggester is not configured (its part is blocked here)", api.body.sources.ai);
  // Rate limit boundary: an empty raw is refused.
  const empty = await qa.call(est, "POST", `/projects/${project.id}/name-proposals`, { field: q.field, raw: "" });
  t.ok(empty.status === 400, "an empty name is refused (400)", empty.status);
  await qa.evidence("QA-S-084", { original: { bsdd: original.bsddLookupAllowed, ai: original.nameSuggestionsAllowed }, off: off.body, refused: refused.body, on: api.body, chips, none });
} catch (e) {
  t.ok(false, "script error", String(e?.stack ?? e).slice(0, 600));
} finally {
  const back = await setPlatform(!!original?.bsddLookupAllowed);
  t.ok(back.status === 200 && back.body.bsddLookupAllowed === !!original?.bsddLookupAllowed, "the platform setting is put back", back.body?.bsddLookupAllowed);
  await browser.close();
}
process.exit(t.done() === "pass" ? 0 : 1);
