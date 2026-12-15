import { siteLocaleOfPath } from "@/i18n/config";

/**
 * The pages people see signed out (P66): the public site (`/{lang}/…`: landing, pricing, blog, contact, the IFC
 * check, the legal texts), the sign-in pages, a public share link and the Paddle checkout page. They have one fixed look, light, whatever the system or the
 * saved theme says (`ThemeProvider` forces it; the `marketing` tokens in globals.css hold it). Every first segment
 * here, the site's language codes included, is a reserved org slug (reserved-slugs.test.ts), so no org's pages can
 * match.
 */
const EXACT = new Set(["/", "/privacy", "/terms", "/pricing", "/blog", "/contact", "/ifc-check", "/session-conflict", "/reset-password", "/checkout"]);
/** Routes with segments below them: `/sign-in/factor`, `/invite/{token}`, `/sso/callback`. */
const PREFIXES = ["/sign-in", "/sign-up", "/invite/", "/sso/"];

export function isSignedOutRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (EXACT.has(path)) return true;
  // The site, at its public URL or the rewrite's target (`/site/{lang}/…`, proxy.ts).
  if (siteLocaleOfPath(path) || siteLocaleOfPath(path.replace(/^\/site(?=\/)/, ""))) return true;
  // A share link is `/s/{token}`, one segment.
  if (/^\/s\/[^/]+$/.test(path)) return true;
  return PREFIXES.some((prefix) => (prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`)));
}
