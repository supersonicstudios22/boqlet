import { describe, expect, it } from "vitest";
import { detectionVary, siteRoute } from "./site-routing";

describe("the site's routing (proxy.ts)", () => {
  it("serves /{lang}/… from the site's pages, with the URL as it is", () => {
    expect(siteRoute({ pathname: "/de/pricing" })).toEqual({ kind: "rewrite", lang: "de", destination: "/site/de/pricing", uiCookie: "de" });
    expect(siteRoute({ pathname: "/fr" })).toEqual({ kind: "rewrite", lang: "fr", destination: "/site/fr", uiCookie: null });
    // Search engines get each language's page itself: no detection on a /{lang} URL.
    expect(siteRoute({ pathname: "/hr/blog/x", acceptLanguage: "de", country: "DE" })).toMatchObject({ kind: "rewrite", lang: "hr" });
  });

  it("keeps the arrival's language for sign-up only when the app speaks it and no language was chosen yet", () => {
    expect(siteRoute({ pathname: "/sr", uiCookie: null })).toMatchObject({ uiCookie: "sr" });
    expect(siteRoute({ pathname: "/sr", uiCookie: "en" })).toMatchObject({ uiCookie: null });
    expect(siteRoute({ pathname: "/en" })).toMatchObject({ uiCookie: null });
    expect(siteRoute({ pathname: "/it" })).toMatchObject({ uiCookie: null });
  });

  it("sends / and the paths without a language to the detected one, query kept", () => {
    expect(siteRoute({ pathname: "/", acceptLanguage: "hr-HR" })).toEqual({ kind: "redirect", location: "/hr", status: 307 });
    expect(siteRoute({ pathname: "/pricing", search: "?utm_source=x", country: "IT" })).toEqual({ kind: "redirect", location: "/it/pricing?utm_source=x", status: 307 });
    expect(siteRoute({ pathname: "/terms", cookie: "es" })).toEqual({ kind: "redirect", location: "/es/terms", status: 307 });
    expect(siteRoute({ pathname: "/blog" })).toEqual({ kind: "redirect", location: "/en/blog", status: 307 });
    expect(siteRoute({ pathname: "/ifc-check", cookie: "de" })).toEqual({ kind: "redirect", location: "/de/ifc-check", status: 307 });
  });

  it("serves the English page at / when nothing names a language, and redirects once anything does", () => {
    expect(siteRoute({ pathname: "/" })).toEqual({ kind: "rewrite", lang: "en", destination: "/site/en", uiCookie: null, detected: true });
    expect(siteRoute({ pathname: "/", userAgent: "Python-urllib/3.12" })).toMatchObject({ kind: "rewrite", destination: "/site/en" });
    expect(siteRoute({ pathname: "/", acceptLanguage: "en-US" })).toEqual({ kind: "redirect", location: "/en", status: 307 });
    expect(siteRoute({ pathname: "/", country: "FR" })).toEqual({ kind: "redirect", location: "/fr", status: 307 });
    expect(siteRoute({ pathname: "/pricing" })).toEqual({ kind: "redirect", location: "/en/pricing", status: 307 });
  });

  it("leaves / to the app's redirect when the browser was signed in, and the app's own routes alone", () => {
    expect(siteRoute({ pathname: "/", signedInHint: true })).toEqual({ kind: "pass" });
    for (const pathname of ["/acme", "/acme/projects", "/sign-in", "/app", "/trust", "/english"]) expect(siteRoute({ pathname }), pathname).toEqual({ kind: "pass" });
  });

  it("never shows the rewrite's target as a URL", () => {
    expect(siteRoute({ pathname: "/site/de/blog", search: "?a=1" })).toEqual({ kind: "redirect", location: "/de/blog?a=1", status: 308 });
    expect(siteRoute({ pathname: "/site/xx" })).toEqual({ kind: "pass" });
  });

  it("names what a detected redirect depends on", () => {
    expect(detectionVary("cf-ipcountry")).toBe("Cookie, Accept-Language, cf-ipcountry");
  });
});
