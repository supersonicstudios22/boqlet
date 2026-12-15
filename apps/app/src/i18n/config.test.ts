import { describe, expect, it } from "vitest";
import { isLocale, isSiteLocale, LANGUAGE_NAMES, LOCALES, offeredLocales, siteLocaleOf, siteLocaleOfPath, SITE_LOCALES } from "./config";
import en from "../../messages/en/account.json";

describe("the account's language list (review E-39, N-85)", () => {
  it("a production build offers English, Serbian, German and Croatian", () => {
    expect(offeredLocales("en", "production")).toEqual(["en", "sr", "de", "hr"]);
  });
  it("development and tests also offer the pseudo-locale", () => {
    expect(offeredLocales("en", "development")).toEqual(["en", "sr", "de", "hr", "en-XA"]);
    expect(offeredLocales("en", "test")).toEqual(["en", "sr", "de", "hr", "en-XA"]);
  });
  it("a user who already has it keeps it in the list; it stays a locale (the sweep sets it by cookie)", () => {
    expect(offeredLocales("en-XA", "production")).toEqual(["en", "sr", "de", "hr", "en-XA"]);
    expect(isLocale("en-XA")).toBe(true);
  });
  it("every UI language has its own name in the account's catalogue", () => {
    for (const locale of LOCALES) expect(en.languages, locale).toHaveProperty(locale);
    expect(en.languages.de).toBe("Deutsch");
    expect(en.languages.hr).toBe("Hrvatski");
  });
});

describe("the site's languages", () => {
  it("are the UI languages (but the pseudo-locale) and Italian, Spanish and French, English first", () => {
    expect(SITE_LOCALES[0]).toBe("en");
    for (const l of LOCALES.filter((l) => l !== "en-XA")) expect(isSiteLocale(l), l).toBe(true);
    expect(isSiteLocale("it")).toBe(true);
    expect(isLocale("it")).toBe(false);
    expect(isSiteLocale("en-XA")).toBe(false);
    for (const l of SITE_LOCALES) expect(LANGUAGE_NAMES[l]).toBeTruthy();
  });
  it("reads a page's language from its path, and a link's site language from a locale", () => {
    expect(siteLocaleOfPath("/de/pricing")).toBe("de");
    expect(siteLocaleOfPath("/fr")).toBe("fr");
    expect(siteLocaleOfPath("/acme/projects")).toBeNull();
    expect(siteLocaleOf("sr-Latn")).toBe("sr");
    expect(siteLocaleOf("en-XA")).toBe("en");
    expect(siteLocaleOf("pt")).toBe("en");
  });
});
