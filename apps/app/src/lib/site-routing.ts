import { detectSiteLocale, type DetectInput } from "@/i18n/detect";
import { DEFAULT_LOCALE, isLocale, isSiteLocale, siteLocaleOfPath, type SiteLocale } from "@/i18n/config";

/**
 * Where proxy.ts sends a page request before it renders (the public site, `/{lang}/…`). Pure, so it is tested
 * without a server:
 *
 * - `/{lang}` and `/{lang}/…` (a site language) are served by `app/(marketing)/site/[lang]/…`: a rewrite, with the
 *   language for `i18n/request.ts`. The URL stays as it is, for people and search engines alike.
 * - `/` (signed out) with no language signal at all (no cookie, country or Accept-Language: a script, a monitor, the
 *   deploy's edge check) is the English page, served where it is: nothing to detect, and its canonical URL is `/en`.
 * - Otherwise `/` (signed out), `/pricing`, `/blog`, `/contact`, `/ifc-check`, `/terms` and `/privacy` have no language: a temporary
 *   redirect to the detected one (i18n/detect.ts). A browser with the signed-in hint gets `/` itself, which sends
 *   it to the app (`app/(marketing)/page.tsx`).
 * - `/site/{lang}/…` is the rewrite's target, never a public URL: it redirects to `/{lang}/…`.
 */
export type SiteRoute =
  | { kind: "rewrite"; lang: SiteLocale; destination: string; uiCookie: SiteLocale | null; detected?: true }
  | { kind: "redirect"; location: string; status: 307 | 308 }
  | { kind: "pass" };

/** Paths without a language that the site answers by sending the visitor to their language. */
export const UNPREFIXED = new Set(["/pricing", "/blog", "/contact", "/ifc-check", "/terms", "/privacy"]);

export type RoutingInput = DetectInput & {
  pathname: string;
  /** The query string, with its `?` (kept through redirects: utm parameters, a share's referrer). */
  search?: string;
  signedInHint?: boolean;
  /** The UI language cookie (`boqlet-locale`), if any. */
  uiCookie?: string | null;
};

export function siteRoute(input: RoutingInput): SiteRoute {
  const { pathname, search = "", signedInHint = false, uiCookie } = input;
  const lang = siteLocaleOfPath(pathname);
  if (lang) {
    // A visitor who arrives in a language the app speaks keeps it through sign-up: the UI language cookie, unless
    // they already have one (an account's language wins). English is the default anyway, so no cookie for it.
    const setUi = !uiCookie && isLocale(lang) && lang !== DEFAULT_LOCALE ? lang : null;
    return { kind: "rewrite", lang, destination: `/site${pathname}`, uiCookie: setUi };
  }
  if (pathname === "/site" || pathname.startsWith("/site/")) {
    const rest = pathname.slice("/site".length);
    if (isSiteLocale(rest.split("/")[1])) return { kind: "redirect", location: `${rest}${search}`, status: 308 };
    return { kind: "pass" };
  }
  if (pathname === "/") {
    if (signedInHint) return { kind: "pass" };
    if (!input.cookie && !input.country && !input.acceptLanguage)
      return { kind: "rewrite", lang: "en", destination: "/site/en", uiCookie: null, detected: true };
    return { kind: "redirect", location: `/${detectSiteLocale(input)}${search}`, status: 307 };
  }
  if (UNPREFIXED.has(pathname)) return { kind: "redirect", location: `/${detectSiteLocale(input)}${pathname}${search}`, status: 307 };
  return { kind: "pass" };
}

/** The request headers a detected redirect depends on: caches must keep one answer per value (`Vary`). */
export function detectionVary(countryHeader: string): string {
  return ["Cookie", "Accept-Language", countryHeader].join(", ");
}
