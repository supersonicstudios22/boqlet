import { describe, expect, it } from "vitest";
import { attributionFrom, attributionLabel } from "./attribution";

/** Sign-up and contact attribution without cookies: what the forms read from their own page's URL. */
describe("attribution from the page's URL", () => {
  it("reads utm_* and ref, trimmed, without control characters, at most 100 characters each", () => {
    expect(attributionFrom("?utm_source=%20linkedin%20&utm_medium=social&utm_campaign=winter&utm_content=a%0Ab&ref=partner-7&other=x")).toEqual({
      utmSource: "linkedin",
      utmMedium: "social",
      utmCampaign: "winter",
      utmContent: "ab",
      ref: "partner-7",
    });
    expect(attributionFrom(new URLSearchParams({ utm_source: "x".repeat(150) }))?.utmSource).toHaveLength(100);
  });

  it("is nothing when the URL has none", () => {
    expect(attributionFrom("")).toBeUndefined();
    expect(attributionFrom("?utm_source=%20&q=1")).toBeUndefined();
  });

  it("reads as one line in the admin console", () => {
    expect(attributionLabel({ utmSource: "linkedin", utmCampaign: "winter", ref: "partner-7" })).toBe("linkedin / winter / partner-7");
    expect(attributionLabel(undefined)).toBe("");
  });
});
