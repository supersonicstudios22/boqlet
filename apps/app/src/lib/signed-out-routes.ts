/**
 * The pages people see signed out (P66): the landing page, the sign-in pages, the legal texts and a public share
 * link. They have one fixed look, light, whatever the system or the saved theme says (`ThemeProvider` forces it;
 * the `marketing` tokens in globals.css hold it). Every first segment here is a reserved org slug
 * (reserved-slugs.test.ts), so no org's pages can match.
 */
const EXACT = new Set(["/", "/privacy", "/terms", "/session-conflict", "/reset-password"]);
/** Routes with segments below them: `/sign-in/factor`, `/invite/{token}`, `/sso/callback`. */
const PREFIXES = ["/sign-in", "/sign-up", "/invite/", "/sso/"];

export function isSignedOutRoute(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (EXACT.has(path)) return true;
  // A share link is `/s/{token}`, one segment.
  if (/^\/s\/[^/]+$/.test(path)) return true;
  return PREFIXES.some((prefix) => (prefix.endsWith("/") ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`)));
}
