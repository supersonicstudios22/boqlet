import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "../../../messages/en/notifications.json";
import { projectPrefix } from "./notification-project";

/**
 * F13 (FE-034): every core notification kind is rendered through the catalogue, never shown as its
 * code. The kinds are F13's "Events" table (docs/product/features-accounts-and-admin.md), as the Java backend sends them.
 */
const kinds = [
  "job.succeeded", "job.failed", "model_version.ready", "run.needs_input",
  "boq.new_version_available", "version.saved", "boq.confirmed", "boq.reopened",
  "revision.review_requested", "revision.changes_requested", "revision.approved", "revision.review_withdrawn",
  "project_member.added", "limit.near", "limit.reached", "plan.ending", "plan.ended", "plan.projects_locked",
  "decision.replaced", "decision.proposed", "decision.proposal_accepted", "decision.proposal_declined",
  "preset.submitted", "preset.approved", "preset.changes_requested",
];

const t = createTranslator({ locale: "en", messages: { notifications: messages }, namespace: "notifications" });
const render = (key: string, values: Record<string, unknown>) => t(key as never, values as never) as string;

const SAMPLE: Record<string, unknown> = { boq: "Tender", model: "Architecture", version: 2, count: 3, type: "run", file: "a.xlsx", label: "A", reason: "Brief", by: "Ana", revision: "B", project: "Duplex", role: "estimator", limit: "seats", current: 4, max: 5, plan: "Team", fallback: "Free", kind: "trial", days: 7, subject: "Air", answer: "air_gap", previous: "insulation", preset: "Firm rules" };

describe("notification kinds (F13)", () => {
  it("knows the kinds", () => {
    expect(kinds).toEqual(expect.arrayContaining(["job.succeeded", "boq.new_version_available", "revision.review_requested", "project_member.added", "limit.near", "limit.reached"]));
  });

  it.each(kinds)("%s has a message that renders with its params", (kind) => {
    const text = (messages.kinds as Record<string, string>)[kind.replaceAll(".", "_")];
    expect(text, `messages/en/notifications.json kinds.${kind.replaceAll(".", "_")}`).toBeTruthy();
    const out = render(`kinds.${kind.replaceAll(".", "_")}`, SAMPLE);
    expect(out).not.toMatch(/[{}]/);
  });

  it("names the limit with the words it is given (the shared limit name, src/i18n/limits.ts)", () => {
    expect(render("kinds.limit_near", { limit: "Active projects", current: 8, max: 10 })).toBe("Your plan is nearly used up: Active projects, 8 of 10");
  });
});

describe("a refused file (review C-40)", () => {
  it("says the file was too big, in decimal MB with one decimal", () => {
    expect(render("kinds.limit_reached_file", { current: 65.1, max: 50 })).toBe("A 65.1 MB file was refused: your plan allows files up to 50 MB.");
  });
});

describe("job notices name what happened to what (review C-49)", () => {
  it("names a failed parse's model, version, file and reason", () => {
    expect(render("kinds.job_failed", { type: "parse", model: "Garage", version: 2, fileName: "S13.ifc", code: "truncated_file", boq: "", file: "" }))
      .toBe("Garage v2 (S13.ifc) could not be processed: file cut short");
    expect(render("kinds.job_failed", { type: "parse", model: "Garage", version: 2, fileName: "S13.ifc", code: "none", boq: "", file: "" }))
      .toBe("Garage v2 (S13.ifc) could not be processed");
    expect(render("kinds.job_failed", { type: "export_xlsx", boq: "Tender", file: "Tender.xlsx", code: "none" })).toBe("Tender: the Excel export Tender.xlsx failed");
  });
});

describe("the project a notice is about (review C-49, G-009)", () => {
  it("prefixes the time with the project on the bell and the notifications page, or nothing", () => {
    expect(projectPrefix({ params: { project: "Duplex", boq: "Tender" } })).toBe("Duplex · ");
    expect(projectPrefix({ params: { boq: "Tender" } })).toBe("");
    expect(projectPrefix({ params: { project: " " } })).toBe("");
    expect(projectPrefix({})).toBe("");
  });
});
