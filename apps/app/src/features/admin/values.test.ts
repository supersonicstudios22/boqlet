import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { draftEntitlements, MAX_ENTITLEMENT, overMaxEntitlement, parseOverrideValue, parsePrice, parseTags, savedEntitlements } from "./values";

describe("override values", () => {
  it("reads numbers and booleans; empty removes the override", () => {
    expect(parseOverrideValue("40")).toBe(40);
    expect(parseOverrideValue(" 2.5 ")).toBe(2.5);
    expect(parseOverrideValue("true")).toBe(true);
    expect(parseOverrideValue("false")).toBe(false);
    expect(parseOverrideValue("")).toBeNull();
    expect(parseOverrideValue("  ")).toBeNull();
  });

  it("refuses anything else", () => {
    for (const v of ["ten", "1e3", "0x10", "40 seats", "TRUE"]) expect(parseOverrideValue(v)).toBeUndefined();
  });
});

/** QA BUG-045: a number entitlement over 2,147,483,647 was accepted, and then the org's entitlements answered 500. */
describe("QA BUG-045 the largest number entitlement", () => {
  it("an override is at most 2,147,483,647; a larger one is not a value and is named as too large", () => {
    expect(MAX_ENTITLEMENT).toBe(2147483647);
    expect(parseOverrideValue("2147483647")).toBe(2147483647);
    expect(parseOverrideValue("2147483648")).toBeUndefined();
    expect(parseOverrideValue("1000000000000")).toBeUndefined();
    expect([overMaxEntitlement("2147483647"), overMaxEntitlement(" 2147483648 "), overMaxEntitlement("1000000000000"), overMaxEntitlement("ten"), overMaxEntitlement("")]).toEqual([false, true, true, false, false]);
  });
  it("a plan's limit is at most 2,147,483,647", () => {
    const draft = { seats: { unlimited: false, value: "2147483647" } };
    expect(savedEntitlements(draft)).toEqual({ seats: 2147483647 });
    for (const value of ["2147483648", "1000000000000", "999999999999999"]) expect(savedEntitlements({ seats: { unlimited: false, value } })).toBeUndefined();
  });
});

/** QA BUG-043: a pass or trial whose end is past was saved as a plan with no end; the date fields refuse it. */
describe("QA BUG-043 a pass or a trial ends in the future", () => {
  it("the first day offered is tomorrow (UTC)", async () => {
    const { tomorrow } = await import("./values");
    expect(tomorrow(new Date("2026-12-06T10:00:00Z"))).toBe("2026-12-07");
    expect(tomorrow(new Date("2026-12-31T23:59:59Z"))).toBe("2027-01-01");
  });
  it("the API's refusal of a past end names its date field", async () => {
    const { refusedEnd } = await import("./values");
    const { ApiError } = await import("@/api/errors");
    expect(refusedEnd(new ApiError(400, "invalid_body", "The end must be in the future.", { field: "endsAt" }))).toBe("endsAt");
    expect(refusedEnd(new ApiError(400, "invalid_body", "The end must be in the future.", { field: "trialEndsAt" }))).toBe("trialEndsAt");
    expect(refusedEnd(new ApiError(400, "invalid_body", "x", { field: "reason" }))).toBeUndefined();
    expect(refusedEnd(new ApiError(409, "conflict", "x", { field: "endsAt" }))).toBeUndefined();
    expect(refusedEnd(null)).toBeUndefined();
  });
  it("both date fields of the org's actions have tomorrow as their minimum and show the refusal", () => {
    const text = readFileSync(join(process.cwd(), "src/features/admin/org-detail.tsx"), "utf8");
    for (const id of ["admin-pass-date", "admin-trial-date"]) {
      const at = text.indexOf(`<Input id="${id}"`);
      expect(at, id).toBeGreaterThan(0);
      expect(text.slice(at, text.indexOf("/>", at)), id).toContain("min={tomorrow()}");
    }
    expect(text).toMatch(/<Field id="admin-pass-date"[^>]*error=\{endRefused === "endsAt" \? t\("endInPast"\) : undefined\}/);
    expect(text).toMatch(/<Field id="admin-trial-date"[^>]*error=\{endRefused === "trialEndsAt" \? t\("endInPast"\) : undefined\}/);
  });
});

describe("tags", () => {
  it("splits on commas, trims, drops empties and duplicates", () => {
    expect(parseTags(" lead, demo,,lead , ")).toEqual(["lead", "demo"]);
    expect(parseTags("")).toEqual([]);
  });
});

describe("TF-153: a trial ends on the day the admin picks, wherever the admin is", () => {
  it("the picked day is stored as the end of that day (UTC) and shown as that day in any time zone", async () => {
    const { trialEnd, trialDay } = await import("./values");
    const iso = trialEnd("2026-12-12");
    expect(iso).toBe("2026-12-12T23:59:59.000Z");
    // A viewer east of UTC (Sarajevo, Tokyo) and west of it (New York) all read 12 Dec.
    for (const timeZone of ["Europe/Sarajevo", "Asia/Tokyo", "America/New_York"]) {
      const shown = (d: Date, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en", { ...options, timeZone: options.timeZone ?? timeZone }).format(d);
      expect(trialDay(iso, shown), timeZone).toBe("Dec 12, 2026");
    }
  });
});

describe("plan entitlements in the editor (P57)", () => {
  const keys = [
    { key: "seats", type: "number" as const },
    { key: "activeProjects", type: "number" as const },
    { key: "shareLinks", type: "boolean" as const },
    { key: "exportWatermark", type: "boolean" as const },
  ];

  it("starts from the plan: a missing number is unlimited, a missing feature is off", () => {
    expect(draftEntitlements(keys, { seats: 1, shareLinks: true })).toEqual({
      seats: { unlimited: false, value: "1" },
      activeProjects: { unlimited: true, value: "" },
      shareLinks: true,
      exportWatermark: false,
    });
  });

  it("saves numbers and features, and leaves unlimited numbers out", () => {
    const draft = draftEntitlements(keys, { seats: 1, shareLinks: true });
    expect(savedEntitlements(draft)).toEqual({ seats: 1, shareLinks: true, exportWatermark: false });
    expect(savedEntitlements({ ...draft, seats: { unlimited: false, value: " 25 " } })).toMatchObject({ seats: 25 });
  });

  it("refuses a number that isn't a whole number of zero or more", () => {
    const draft = draftEntitlements(keys, {});
    for (const value of ["", "-1", "2.5", "ten", "1e3"]) expect(savedEntitlements({ ...draft, seats: { unlimited: false, value } })).toBeUndefined();
    expect(savedEntitlements({ ...draft, seats: { unlimited: true, value: "ten" } })).toEqual({ shareLinks: false, exportWatermark: false });
  });

  it("reads a price: empty is none, two decimals at most", () => {
    expect(parsePrice("")).toBeNull();
    expect(parsePrice("49")).toBe(49);
    expect(parsePrice("49,90")).toBe(49.9);
    for (const v of ["-1", "1.999", "abc"]) expect(parsePrice(v)).toBeUndefined();
  });
});
