import { describe, expect, it } from "vitest";
import { isLocale, offeredLocales } from "./config";

describe("the account's language list (review E-39, N-85)", () => {
  it("a production build offers English and Serbian only", () => {
    expect(offeredLocales("en", "production")).toEqual(["en", "sr"]);
  });
  it("development and tests also offer the pseudo-locale", () => {
    expect(offeredLocales("en", "development")).toEqual(["en", "sr", "en-XA"]);
    expect(offeredLocales("en", "test")).toEqual(["en", "sr", "en-XA"]);
  });
  it("a user who already has it keeps it in the list; it stays a locale (the sweep sets it by cookie)", () => {
    expect(offeredLocales("en-XA", "production")).toEqual(["en", "sr", "en-XA"]);
    expect(isLocale("en-XA")).toBe(true);
  });
});
