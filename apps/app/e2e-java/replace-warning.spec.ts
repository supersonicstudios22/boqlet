import { expect, test } from "./fixtures";
import { apiAs, createOrg, invitationToken, newEmail, newPerson, useSession, waitFor } from "./helpers";

/**
 * Review E-40 (N-53): two people answer one question. The second sees whose answer is replaced before saving
 * (review C-17's dialog), and the first is told under the bell. The API scenario and the unit test of the trigger
 * check the rules; this checks the two browsers. Tag for `BOQLET_BROWSER_SMOKE_FILTER`: `@e9-replace`.
 */
test.describe.configure({ timeout: 600_000 });

type Boq = { id: string; currentRevision: { id: string; currentRun?: { id: string; status: string } } };
type Question = { id: string; kind: string; answer: { kind: string; options?: { value: string }[] }; decision?: unknown };

test("E-40: a colleague's answer replaced: the dialog names her, she is told under the bell @e9-replace", async ({ page, browser }) => {
  const owner = await newPerson("Rita Replacer");
  const org = await createOrg(owner, "Replace Firm");
  // The Duplex sample, imported (P70: a new org starts empty).
  const project = await apiAs<{ id: string; sample?: boolean }>(owner, "POST", `/orgs/${org.id}/projects`, { name: "Duplex (sample)", sample: "duplex" });
  const boq = await waitFor("the sample BoQ", async () => {
    const boqs = await apiAs<Boq[]>(owner, "GET", `/projects/${project.id}/boqs`);
    const status = boqs[0]?.currentRevision.currentRun?.status;
    return status === "complete" || status === "needs_input" ? boqs[0] : undefined;
  });
  // Erin: an estimator on the sample project.
  const email = newEmail("erin");
  const erin = await newPerson("Erin Estimator", email);
  await apiAs(owner, "POST", `/orgs/${org.id}/invitations`, { email, role: "member" });
  await apiAs(erin, "POST", `/invitations/${await invitationToken(email)}/accept`);
  await apiAs(owner, "POST", `/projects/${project.id}/members`, { userId: erin.id, role: "estimator" });

  // An open question with a choice of at least two answers.
  const questions = await apiAs<Question[]>(owner, "GET", `/runs/${boq.currentRevision.currentRun!.id}/questions`);
  const question = questions.find((q) => q.answer.kind === "choice" && (q.answer.options?.length ?? 0) >= 2 && !q.decision)!;
  expect(question, "the sample has an open choice question").toBeTruthy();
  const [first, second] = question.answer.options!.map((o) => o.value);
  const url = `/${org.slug}/projects/${project.id}/boqs/${boq.id}?tab=questions`;
  const row = (p: typeof page) => p.locator(`[data-testid="question-row"][data-question-id="${question.id}"]`);

  // Erin answers in her browser.
  const erinContext = await browser.newContext();
  await useSession(erinContext, erin);
  const erinPage = await erinContext.newPage();
  await erinPage.goto(url, { waitUntil: "domcontentloaded" });
  await expect(row(erinPage)).toBeVisible({ timeout: 60_000 });
  const saved = erinPage.waitForResponse((r) => /\/api\/v1\/projects\/[^/]+\/decisions$/.test(r.url()) && r.request().method() === "POST");
  await row(erinPage).locator(`[data-testid="answer-control"] input[type="radio"][value="${first}"]`).click();
  expect((await saved).ok()).toBe(true);
  const unreadBefore = (await apiAs<{ unreadCount: number }>(erin, "GET", "/notifications")).unreadCount;

  // The owner, in her own browser, answers the same question otherwise: the dialog names Erin first.
  await useSession(page.context(), owner);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.getByTestId("questions-state").selectOption("all");
  await expect(row(page)).toHaveAttribute("data-answered", "true", { timeout: 60_000 });
  await row(page).locator(`[data-testid="answer-control"] input[type="radio"][value="${second}"]`).click();
  const warning = page.getByTestId("reopen-warning");
  await expect(warning).toBeVisible({ timeout: 30_000 });
  await expect(warning.getByTestId("replace-warning")).toContainText("Erin Estimator");
  const replaced = page.waitForResponse((r) => /\/api\/v1\/projects\/[^/]+\/decisions$/.test(r.url()) && r.request().method() === "POST");
  await warning.getByTestId("reopen-confirm").click();
  expect((await replaced).ok()).toBe(true);

  // Erin is told: her bell counts one more, and the notification names the owner.
  await expect.poll(async () => (await apiAs<{ unreadCount: number }>(erin, "GET", "/notifications")).unreadCount, { timeout: 60_000 }).toBe(unreadBefore + 1);
  await erinPage.reload({ waitUntil: "domcontentloaded" });
  await expect(erinPage.getByTestId("notification-count")).toHaveText(String(unreadBefore + 1), { timeout: 60_000 });
  await erinPage.getByTestId("notification-bell").click();
  await expect(erinPage.getByTestId("notification-item").first()).toContainText("Rita Replacer");
  await erinContext.close();
});
