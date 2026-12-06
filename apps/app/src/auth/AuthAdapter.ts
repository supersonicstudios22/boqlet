import type { ComponentType } from "react";

/**
 * How the app signs people in, independent of the provider (P10, docs/architecture/frontend.md
 * "Auth adapter"). Native sign-in (P50) is the only adapter since the Keycloak one was removed (D209, review
 * E-24); no component imports a provider SDK directly.
 */
export interface Session {
  /**
   * "loading" until the provider has restored a session; "unavailable" while the API can't be reached
   * to ask (a restart, a deploy): not signed out, the provider asks again (TF-019).
   */
  status: "loading" | "authenticated" | "anonymous" | "unavailable";
  email?: string;
  name?: string;
}

/**
 * How sure a page must be of the session. `known` (the default): the provider is asked. `hinted`: a page a
 * signed-out visitor is expected on takes "no sign of a session in this browser" as signed out without asking
 * (QA BUG-053: the question's "nobody" is logged by the browser as a failed request).
 */
export type SessionNeed = "known" | "hinted";

export interface AuthAdapter {
  readonly id: string;
  useSession(need?: SessionNeed): Session;
  /** Bearer token for API calls, or null when the provider uses cookies. */
  getAccessToken(): Promise<string | null>;
  signIn(opts?: { returnTo?: string; email?: string }): Promise<void>;
  signUp(opts?: { returnTo?: string; email?: string }): Promise<void>;
  /**
   * Signs out; `returnTo` is where to come back after the next sign-in, `reason` why the person was
   * signed out (e.g. `session_replaced`), shown on the sign-in page.
   */
  signOut(opts?: { returnTo?: string; reason?: string }): Promise<void>;
  /**
   * The backend session this sign-in is bound to (F01 §10, BR-54): its id, `"exempt"` for sign-ins
   * that don't open one (test helpers), or null until the app has opened it after sign-in.
   */
  appSession(): { id: string } | "exempt" | null;
  /** Binds the sign-in to the session `POST /sessions` opened, so every request carries it. */
  bindAppSession(sessionId: string): void;
  /** Ask again for the session after "unavailable" (the person's Try again). */
  retrySession?(): void;
  /** Optional embedded UI for providers that render forms in-app. */
  SignInPage?: ComponentType;
  SignUpPage?: ComponentType;
  /** Self-service password reset (P57), for providers whose passwords live in the app. */
  ResetPasswordPage?: ComponentType;
  /**
   * Makes the invited address's account from the invitation's token and signs it in, in one step
   * (review C-31), for providers whose passwords live in the app. A failure carries the API's code.
   */
  /** `termsVersion`: the terms version the form showed, which the person accepted (review D-10). */
  createAccountFromInvitation?(token: string, name: string, password: string, termsVersion?: number): Promise<{ ok: boolean; code?: string }>;
}

/**
 * Where a signed-in person starts (`app/app/page.tsx`): their org, onboarding, the admin console or an
 * org picker. `/` is the public landing page, which sends signed-in visitors here.
 */
export const APP_HOME = "/app";

/**
 * Only same-site paths are accepted as `returnTo` (no open redirects). The landing page (`/`) is not a
 * place to come back to after a sign-in: it means the app.
 */
export function safeReturnTo(value: string | null | undefined, fallback = APP_HOME): string {
  if (!value || value === "/" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  return value;
}
