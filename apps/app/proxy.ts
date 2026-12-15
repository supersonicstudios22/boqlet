import { NextResponse, type NextRequest } from "next/server";
import { SIGNED_IN_HINT } from "@/auth/signed-in-hint";
import { countryHeaderName } from "@/i18n/detect";
import { LOCALE_COOKIE, SITE_LOCALE_COOKIE, SITE_LOCALE_HEADER } from "@/i18n/config";
import { contentSecurityPolicy, cspHeaderName, cspMode, newNonce, NONCE_HEADER, storageOrigins } from "@/lib/csp";
import { detectionVary, siteRoute } from "@/lib/site-routing";

/** One year, as the account page's own language cookie. */
const COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60;
import { paddleClient } from "@/lib/paddle";

/**
 * Two jobs, for every page request:
 *
 * 1. The public site's languages (src/lib/site-routing.ts): `/{lang}/…` is rewritten to `app/(marketing)/site/[lang]/…`
 *    with the language in a request header for `i18n/request.ts`; `/` (signed out), `/pricing`, `/blog`, `/contact`,
 *    `/terms` and `/privacy` redirect to the visitor's language. Prefetches are routed too, or a link's prefetch would
 *    land on the `[org]` route.
 * 2. The Content-Security-Policy with a fresh nonce (src/lib/csp.ts, review A-38), on every page but prefetches. The
 *    policy goes on the request too, so Next finds the nonce for its own scripts, and the nonce in `x-nonce` for the
 *    root layout. Rewrites carry the same request headers, so the nonce reaches the site's pages too.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const countryHeader = countryHeaderName();
  const route = siteRoute({
    pathname,
    search,
    signedInHint: request.cookies.has(SIGNED_IN_HINT),
    uiCookie: request.cookies.get(LOCALE_COOKIE)?.value,
    cookie: request.cookies.get(SITE_LOCALE_COOKIE)?.value,
    country: request.headers.get(countryHeader),
    acceptLanguage: request.headers.get("accept-language"),
    userAgent: request.headers.get("user-agent"),
  });

  if (route.kind === "redirect") {
    const response = NextResponse.redirect(new URL(route.location, request.url), route.status);
    if (route.status === 307) {
      // The answer depends on the visitor: never shared by a cache, and named for any that keeps it anyway.
      response.headers.set("Vary", detectionVary(countryHeader));
      response.headers.set("Cache-Control", "private, no-store");
    }
    return response;
  }

  const headers = new Headers(request.headers);
  // Only this proxy says which site language a request is in; a browser's own header is dropped.
  headers.delete(SITE_LOCALE_HEADER);
  if (route.kind === "rewrite") headers.set(SITE_LOCALE_HEADER, route.lang);

  const prefetch = request.headers.has("next-router-prefetch") || request.headers.get("purpose") === "prefetch";
  const mode = cspMode();
  let policy: { name: string; value: string } | null = null;
  if (mode !== "off" && !prefetch) {
    const nonce = newNonce();
    // The Paddle checkout page allows Paddle's origins, and only while Paddle is configured (src/lib/paddle.ts).
    const paddle = pathname === "/checkout" && paddleClient() !== null;
    policy = { name: cspHeaderName(mode), value: contentSecurityPolicy({ nonce, dev: process.env.NODE_ENV === "development", storage: storageOrigins(), paddle }) };
    headers.set(NONCE_HEADER, nonce);
    headers.set(policy.name, policy.value);
  }

  const response =
    route.kind === "rewrite"
      ? NextResponse.rewrite(new URL(`${route.destination}${search}`, request.url), { request: { headers } })
      : NextResponse.next({ request: { headers } });
  if (policy) response.headers.set(policy.name, policy.value);
  if (route.kind === "rewrite" && route.detected) {
    // Served because nothing named a language: another visitor at the same URL is redirected, so no shared cache.
    response.headers.set("Vary", detectionVary(countryHeader));
    response.headers.set("Cache-Control", "private, no-store");
  }
  if (route.kind === "rewrite" && route.uiCookie)
    response.cookies.set(LOCALE_COOKIE, route.uiCookie, { path: "/", maxAge: COOKIE_MAX_AGE_S, sameSite: "lax" });
  return response;
}

export const config = {
  matcher: [
    // Pages only: not the API proxy (`/api/v1` in development), static files, images or the report endpoint.
    "/((?!api/|_next/static|_next/image|favicon.ico|csp-report).*)",
  ],
};
