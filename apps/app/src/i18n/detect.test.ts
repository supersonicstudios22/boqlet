import { describe, expect, it } from "vitest";
import { acceptedLanguages, countryHeaderName, detectSiteLocale, isBot, siteLanguagesOf } from "./detect";

describe("the site's language for a visitor without one in the URL", () => {
  it("reads Accept-Language by weight, then order", () => {
    expect(acceptedLanguages("de-AT,de;q=0.9,en;q=0.5")).toEqual(["de-AT", "de", "en"]);
    expect(acceptedLanguages("en;q=0.3, fr, *;q=0.1, it;q=0")).toEqual(["fr", "en"]);
    expect(acceptedLanguages(null)).toEqual([]);
    expect(siteLanguagesOf("sr-Latn-RS,bs;q=0.9,pt;q=0.8,en;q=0.5")).toEqual(["sr", "hr", "en"]);
    expect(siteLanguagesOf("cnr,en;q=0.5")).toEqual(["hr", "en"]);
  });

  it("the switcher's choice comes first", () => {
    expect(detectSiteLocale({ cookie: "it", country: "DE", acceptLanguage: "de" })).toBe("it");
    expect(detectSiteLocale({ cookie: "xx", country: "DE" })).toBe("de");
  });

  it("then the country", () => {
    expect(detectSiteLocale({ country: "AT", acceptLanguage: "en" })).toBe("de");
    expect(detectSiteLocale({ country: "hr" })).toBe("hr");
    expect(detectSiteLocale({ country: "ME" })).toBe("sr");
    expect(detectSiteLocale({ country: "ME", acceptLanguage: "cnr,en;q=0.5" })).toBe("hr");
    expect(detectSiteLocale({ country: "MX" })).toBe("es");
    expect(detectSiteLocale({ country: "SM" })).toBe("it");
    expect(detectSiteLocale({ country: "MC" })).toBe("fr");
  });

  it("a country with several languages picks by the browser's", () => {
    expect(detectSiteLocale({ country: "CH" })).toBe("de");
    expect(detectSiteLocale({ country: "CH", acceptLanguage: "fr-CH,en;q=0.8" })).toBe("fr");
    expect(detectSiteLocale({ country: "CH", acceptLanguage: "it-CH" })).toBe("it");
    expect(detectSiteLocale({ country: "BE" })).toBe("fr");
    expect(detectSiteLocale({ country: "BE", acceptLanguage: "nl-BE,de;q=0.7" })).toBe("de");
    expect(detectSiteLocale({ country: "BA", acceptLanguage: "hr" })).toBe("hr");
  });

  it("then the browser's languages, then English", () => {
    expect(detectSiteLocale({ country: "US", acceptLanguage: "es-US,en;q=0.8" })).toBe("es");
    expect(detectSiteLocale({ acceptLanguage: "pt-BR,fr;q=0.5" })).toBe("fr");
    expect(detectSiteLocale({ acceptLanguage: "ja" })).toBe("en");
    expect(detectSiteLocale({})).toBe("en");
  });

  it("search engines always get English, never a guess from their address", () => {
    const googlebot = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    expect(isBot(googlebot)).toBe(true);
    expect(isBot("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0")).toBe(false);
    expect(detectSiteLocale({ userAgent: googlebot, country: "DE", acceptLanguage: "de" })).toBe("en");
  });

  it("the country header is Cloudflare's unless configured", () => {
    expect(countryHeaderName({})).toBe("cf-ipcountry");
    expect(countryHeaderName({ BOQLET_COUNTRY_HEADER: " X-Country-Code " })).toBe("x-country-code");
  });
});
