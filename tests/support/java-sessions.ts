/**
 * Sessions against Java (F01 §10, BR-54). Java checks every request: it needs the cookie of the
 * account's active session, a native session (P50, D209; sign-in.mjs).
 *
 * A person is named to the suites by a token `suite.signup.<base64url email>`, which only the suites
 * read: it carries the person's email, and everyone the suites make signs in with the run's password.
 * A person can have several browsers: the token `suite.signup.<email>.<browser>` is the same person in
 * another browser, its own native session. So:
 * - `POST /sessions` with the person's own token signs in from a new browser (`POST /auth/sign-in`,
 *   env.ts); the session it opens is remembered with that browser, and `inSession(person, sessionId)`
 *   returns it;
 * - every other request with the person's own token uses a background browser whose session is
 *   opened (signed in) on first use.
 * The seeded people (BOQLET_JAVA_SUITE_USERS) come with their session open.
 */
import { appOrigin, resetAuthLimits, suitePassword } from "./sign-in.mjs";

interface Browser {
  cookie?: string;
}

const SIGN_UP = "suite.signup.";
const apiUrl = () => (process.env.API_URL ?? "http://localhost:4010/api/v1").replace(/\/$/, "");

const browsers = new Map<string, Browser>();
const browserOfSession = new Map<string, string>();
let opened = 0;

export const isSignUpToken = (token: string) => token.startsWith(SIGN_UP) && token.split(".").length === 3;
const isBrowserToken = (token: string) => token.startsWith(SIGN_UP) && token.split(".").length > 3;

export function remember(token: string, cookie: string) {
  browsers.set(token, { cookie });
}

/** The person in the browser that opened `sessionId` (after its `POST /sessions`). */
export function browserOf(sessionId: string): string {
  const token = browserOfSession.get(sessionId);
  if (!token) throw new Error(`no browser opened session ${sessionId} in this run`);
  return token;
}

/** A browser nobody has used yet, for the person's next sign-in. */
export function newBrowser(token: string): string {
  return `${token}.b${++opened}${Math.random().toString(36).slice(2, 6)}`;
}

/** Records the session a browser opened (the 201 of its sign-in). */
export function opened201(browser: string, sessionId: string, setCookie: string | null) {
  const cookie = setCookie?.split(";")[0];
  if (!cookie) return;
  browsers.set(browser, { cookie });
  browserOfSession.set(sessionId, browser);
}

/** The email a sign-up token carries (`suite.signup.<base64url email>[.<browser>]`). */
export const emailOf = (token: string) => Buffer.from(token.slice(SIGN_UP.length).split(".")[0]!, "base64url").toString("utf8");

/**
 * `POST /auth/sign-in` for the person `token` names: the response, and the cookie it set. A suite
 * signs in far more often from one address than an office does: past the cap, the limits are reset.
 */
export async function nativeSignIn(token: string, deviceLabel: string, takeover = false, more: { askTakeover?: boolean } = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${apiUrl()}/auth/sign-in`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: appOrigin() },
      body: JSON.stringify({ email: emailOf(token), password: suitePassword(), deviceLabel, takeover, ...more }),
    });
    if (res.status !== 429 || attempt > 0) return res;
    await resetAuthLimits();
  }
}

const opening = new Map<string, Promise<Browser>>();

/**
 * The session cookie for a request as `token`, opening the background browser's session if needed
 * (none for a browser that never opened one). A person's first requests can run in parallel
 * (`Promise.all`): they share one opening, since a second sign-in of the same person would be
 * refused as `409 session_active`.
 */
export async function credentials(token: string): Promise<Browser> {
  const known = browsers.get(token);
  if (known) return known;
  if (!isSignUpToken(token)) return {};
  let pending = opening.get(token);
  if (!pending) {
    pending = openBackground(token).finally(() => opening.delete(token));
    opening.set(token, pending);
  }
  return pending;
}

async function openBackground(token: string): Promise<Browser> {
  const res = await nativeSignIn(token, "Shared scenario suite");
  if (res.status !== 201) throw new Error(`signing in the suite's browser answered ${res.status}: ${await res.text()}`);
  const cookie = res.headers.get("set-cookie")?.split(";")[0];
  if (!cookie) throw new Error("signing in the suite's browser set no cookie");
  const browser = { cookie };
  browsers.set(token, browser);
  return browser;
}

/** Whether `token` is one browser of a person (reuses its own session on `POST /sessions`). */
export const isBrowser = isBrowserToken;
