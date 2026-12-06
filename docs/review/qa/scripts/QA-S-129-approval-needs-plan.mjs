// QA-S-129 · Approval needs the plan feature (approvalWorkflow). Free org: 402; the switch explains the plan.
// Neighbour: a Team org with a version in review that drops to Free is not stuck.
import { chromium } from "playwright";
import * as v from "./QA-S-120-132-ver-lib.mjs";
const { qa } = v;

const t = qa.checks("QA-S-129");
const owner = await qa.person("qa-ver-free-owner", "Free Owner");
const org = await qa.createOrg(owner, `QA Ver Free ${qa.RUN}`, "qa-ver-free");
await qa.finishSetup(owner, org.id);
for (const key of ["approvalRequired", "fourEyes"]) {
  const r = await v.setSettings(owner, org.id, { [key]: true, ...(key === "fourEyes" ? {} : {}) });
  if (key === "approvalRequired") {
    t.ok(r.status === 402 && v.code(r) === "limit_reached", "approvalRequired on Free: 402 limit_reached", `${r.status} ${v.code(r)}`);
    t.ok(JSON.stringify(r.body?.details ?? {}).includes("approvalWorkflow"), "the 402 names the approvalWorkflow feature", r.body?.details);
  } else {
    // fourEyes alone does nothing without approval; record what the API does
    console.log(`INFO fourEyes alone on Free: ${r.status} ${v.code(r)}`);
  }
}
const o = await qa.must(owner, "GET", `/orgs/${org.id}`);
t.ok(o.settings?.approvalRequired !== true, "approval stays off on Free");
// UI: the switch is disabled and explains the plan
const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, owner);
const page = await ctx.newPage(); page.setDefaultTimeout(60_000);
await page.goto(`${qa.APP}/${org.slug}/settings/general`, { waitUntil: "domcontentloaded" });
const toggle = page.locator("#org-approval");
await toggle.waitFor();
t.ok(await toggle.isDisabled(), "UI: the approval switch is disabled on Free");
const hint = page.getByTestId("org-approval-not-in-plan");
t.ok((await hint.count()) === 1 && (await hint.textContent()).trim().length > 0, "UI: the switch explains the plan", (await hint.count()) ? await hint.textContent() : "");
await qa.shot(page, "QA-S-129-free-approval-switch");
const problems = ctx.qa.problems();
t.ok(problems.length === 0, "no console errors or failed requests", problems.slice(0, 5));
await browser.close();

// Neighbour: a Team org in review drops to Free (the feature goes): the version can still be withdrawn and saved
const s = await v.setup({ prefix: "qa-ver-drop", approval: true, sample: "S01", people: ["est", "appr"] });
const R = s.boq.currentRevision.id;
await qa.must(s.people.est, "POST", `/revisions/${R}/submit`, { reviewerIds: [s.people.appr.id], notModelledConfirmed: true });
await qa.setPlan(s.org.id, "free");
const b = await v.getBoq(s.people.est, s.boq.id);
console.log(`INFO after the drop to Free: status ${b.currentRevision.status}, permissions ${JSON.stringify(b.currentRevision.permissions)}`);
const w = await qa.call(s.people.est, "POST", `/revisions/${R}/reopen`);
t.ok(w.status === 200 && w.body.status === "draft", "after the drop to Free the estimator can withdraw the review", `${w.status} ${v.code(w)}`);
const save = await qa.call(s.people.est, "POST", `/revisions/${R}/issue`, { notModelledConfirmed: true });
t.ok(save.status === 200 && save.body.status === "issued", "and save directly (approval no longer applies)", `${save.status} ${v.code(save)}`);
const r = t.done();
console.log(`QA-S-129: ${r.toUpperCase()}`);
process.exit(r === "pass" ? 0 : 1);
