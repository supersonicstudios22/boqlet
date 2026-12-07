import { createTranslator } from "use-intl/core";
import { describe, expect, it } from "vitest";
import enProjects from "../../messages/en/projects.json";
import enSettings from "../../messages/en/settings.json";
import srProjects from "../../messages/sr/projects.json";
import srSettings from "../../messages/sr/settings.json";
import { fullQuotaKey } from "./quota-message";

/**
 * BUG-082: Free has one active project and one seat, so the full-quota sentences read right for one, and an
 * org over its plan (2 of 1) is told its use, as the banner tells it.
 */
const locales = { en: { projects: enProjects, settings: enSettings }, sr: { projects: srProjects, settings: srSettings } };
function sentences(locale: keyof typeof locales, used: number, max: number) {
  const t = createTranslator({ locale, messages: locales[locale] as never }) as unknown as (key: string, values: Record<string, number>) => string;
  const quota = { used, max };
  return {
    projects: t(`projects.new.${fullQuotaKey(quota, "quotaFull", "quotaOver")}`, quota),
    seats: t(`settings.members.${fullQuotaKey(quota, "seatsFull", "seatsOver")}`, quota),
  };
}

describe("BUG-082 full quotas", () => {
  it("reads naturally for a plan with one project and one seat", () => {
    const en = sentences("en", 1, 1);
    expect(en.projects).toBe("Your plan's one active project is in use. Archive a project to free its place, or change the plan.");
    expect(en.seats).toBe("Your plan's one seat is in use, pending invitations included. Remove a member or an invitation, or change the plan, to invite someone.");
    const sr = sentences("sr", 1, 1);
    expect(sr.projects).not.toMatch(/svi aktivni projekti/);
    expect(sr.seats).not.toMatch(/Sva mesta/);
  });

  it("keeps 'All N' for more than one, 21 included (a 'one' plural form in some languages)", () => {
    expect(sentences("en", 3, 3).projects).toMatch(/^All 3 active projects of your plan are in use\./);
    expect(sentences("en", 5, 5).seats).toMatch(/^All 5 seats of your plan are in use, /);
    expect(sentences("sr", 21, 21).projects).toMatch(/svi aktivni projekti vašeg plana \(21\)/);
    expect(sentences("sr", 21, 21).seats).toMatch(/Sva mesta vašeg plana \(21\)/);
  });

  it("names the use when the org is over its plan", () => {
    expect(fullQuotaKey({ used: 2, max: 1 }, "seatsFull", "seatsOver")).toBe("seatsOver");
    expect(fullQuotaKey({ used: 1, max: 1 }, "seatsFull", "seatsOver")).toBe("seatsFull");
    for (const locale of ["en", "sr"] as const) {
      const over = sentences(locale, 2, 1);
      expect(over.seats).toMatch(/1.*2|2.*1/);
      expect(over.projects).toMatch(/1.*2|2.*1/);
    }
    expect(sentences("en", 2, 1).seats).toMatch(/^Your plan has 1 seat and 2 are in use/);
    expect(sentences("en", 4, 3).projects).toMatch(/^Your plan has 3 active projects and 4 are in use/);
  });
});
