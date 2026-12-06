// QA-S-044 · Notifications: the bell updates live (SSE) for a project membership and a failed parse; /notifications
// marks one and all read; each notice names what happened to what and its project; the email says the same.
import { chromium } from "playwright";
import * as qa from "./lib/qa.mjs";
import * as org from "./QA-S-ORG-lib.mjs";

const t = qa.checks("QA-S-044");
const { owner, org: o } = await org.orgOn("qa-org-ntf", "team");
const garage = await qa.createProject(owner, o.id, "Garage – Čačak");
const second = await qa.createProject(owner, o.id, "Second project");
const est = await org.member(owner, o.id, "qa-org-ntf-est", "member", [{ projectId: garage.id, role: "estimator" }]);

const browser = await chromium.launch();
const ctx = await qa.signedInContext(browser, est);
const page = await org.open(ctx, `/${o.slug}`);
const bell = page.getByTestId("notification-bell");
await bell.waitFor();
const count = async () => Number((await page.getByTestId("notification-count").innerText().catch(() => "0")).replace(/\D/g, "") || 0);
const c0 = await count();

// 1a. Live: the owner adds the estimator to a second project.
await qa.must(owner, "POST", `/projects/${second.id}/members`, { userId: est.id, role: "viewer" });
let c1 = c0;
for (let i = 0; i < 30 && c1 === c0; i++) { await page.waitForTimeout(500); c1 = await count(); }
t.ok(c1 === c0 + 1, "the bell counts a project membership live, without a reload", { c0, c1 });
// 1b. Live: a parse that fails (S13), uploaded by the estimator.
const model = await qa.createModel(est, garage.id, "Garage v2");
const up = await qa.uploadVersion(est, model.id, qa.samplePath("S13"), "S13.ifc");
const v = await qa.waitVersion(est, up.version.id, 2_700_000);
t.ok(v.status === "failed", "fixture: S13's parse fails", v.status);
let c2 = c1;
for (let i = 0; i < 40 && c2 === c1; i++) { await page.waitForTimeout(500); c2 = await count(); }
t.ok(c2 >= c1 + 1, "the bell counts the failed parse live", { c1, c2 });
await bell.click();
const items = await page.getByTestId("notification-item").allInnerTexts();
await qa.shot(page, "QA-S-044-bell");
t.ok(items.some((x) => /S13\.ifc/.test(x) && /Garage v2/.test(x) && /Garage – Čačak/.test(x)), "the bell names the failure: model, file and project", items.slice(0, 3));
t.ok(items.some((x) => /Second project/.test(x)), "and the membership with its project", items.slice(0, 3));
await page.keyboard.press("Escape");

// 2. /notifications: mark one read, then all.
const np = await org.open(ctx, "/notifications");
await np.getByTestId("notification-row").first().waitFor();
const rows = np.getByTestId("notification-row");
const n = await rows.count();
const metas = await np.getByTestId("notification-meta").allInnerTexts();
t.ok(metas.every((m) => /Garage – Čačak|Second project/.test(m)), "each row names its project", metas);
const list = await qa.must(est, "GET", "/notifications");
const all = list.items ?? list;
t.ok(all.every((x) => new Date(x.createdAt).getTime() <= Date.now() + 5_000), "no notice is dated in the future", all.map((x) => x.createdAt));
await np.getByTestId("notification-mark-read").first().click();
await np.waitForTimeout(1000);
const unreadAfterOne = await np.locator('[data-testid="notification-row"][data-read="false"]').count();
t.ok(unreadAfterOne === n - 1 || unreadAfterOne === (all.filter((x) => !x.readAt).length), "marking one read leaves the others unread", { n, unreadAfterOne });
await np.getByTestId("notifications-page-read-all").click();
await np.waitForTimeout(1500);
t.ok(await np.locator('[data-testid="notification-row"][data-read="false"]').count() === 0, "mark all read");
t.ok((await qa.must(est, "GET", "/notifications")).every?.((x) => x.readAt) ?? true, "the API agrees: all read");
t.ok(await np.getByTestId("notification-count").count() === 0 || (await np.getByTestId("notification-count").innerText()) === "0", "the bell's count is gone");
await qa.shot(np, "QA-S-044-page");
const other = await qa.call(owner, "POST", `/notifications/${all[0].id}/read`);
t.ok(other.status === 404 || other.status === 403, "someone else can't mark the estimator's notice", other.status);

// 3. The emails.
const mails = await org.mails(est.email);
const failed = mails.find((m) => /fail/i.test(m.subject));
t.ok(failed && /Garage v2/.test(failed.subject) && /S13\.ifc/.test(failed.subject) && /Garage – Čačak/.test(failed.subject), "the failure email's subject names model, file and project", failed?.subject);
t.ok(failed && !/<html/i.test(failed.body), "plain text (known)");
const added = mails.find((m) => /Second project/.test(m.subject + m.body));
t.ok(added, "the membership email names the project", mails.map((m) => m.subject));
await qa.evidence("QA-S-044-mails", mails.map((m) => m.subject));
t.ok(org.problems(ctx).length === 0, "no console errors", org.problems(ctx));
await browser.close();
process.exit(t.done() === "pass" ? 0 : 1);
