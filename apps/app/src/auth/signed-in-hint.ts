/**
 * A hint, readable by the server, that this browser was signed in when it last asked. The session cookie
 * itself is scoped to `/api/v1` (httpOnly), so a page request to `/` can't see it; with this hint the
 * landing page sends a signed-in visitor straight to the app (`APP_HOME`) with nothing drawn first.
 *
 * It is not a credential and proves nothing: the app checks the real session as always. A stale hint (the
 * session ended while the browser was closed) leads to the app, which finds no session, clears the hint
 * and asks for a sign-in.
 *
 * Its absence is trusted on the pages a signed-out visitor is expected on (the landing page, sign-in,
 * sign-up, an invitation): they don't ask the API whether anyone is signed in, whose "nobody" is a 401 the
 * browser logs as an error on every such visit (QA BUG-053, D-decision in docs/decisions.md). Every sign-in
 * in this browser sets the hint, so a session without it was not opened here; the app's own pages ask always.
 */
export const SIGNED_IN_HINT = "boqlet-signed-in";

/** 30 days, longer than any session: a hint that outlives its session is cleared on the next visit. */
const MAX_AGE_S = 30 * 24 * 60 * 60;

/** Whether this browser carries the hint (in the browser only; the server reads the cookie itself). */
export function hasSignedInHint(): boolean {
  return typeof document !== "undefined" && document.cookie.split("; ").some((c) => c.startsWith(`${SIGNED_IN_HINT}=`));
}

export function setSignedInHint(signedIn: boolean) {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = signedIn
    ? `${SIGNED_IN_HINT}=1; Path=/; Max-Age=${MAX_AGE_S}; SameSite=Lax${secure}`
    : `${SIGNED_IN_HINT}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}
