// Native sign-in (P50, D209) for the shared suites, the only sign-in Java has: on both targets, the Java harness
// (NativeWorkerTest) and the local Docker stack (BOQLET_TARGET=local), a person's account is made from a setup link
// (`POST /auth/set-password`) with the run's password, each browser is a native session (`POST /auth/sign-in`), and
// every request carries its session cookie and the app's Origin. What needs the backend's database (a setup link,
// forgetting sign-in attempts, an account's id) is the harness's test-only routes (SuiteSupport.java) or, on the
// local stack, SQL (local-stack.mjs). Plain Node, shared by run.mjs (provisioning) and the suites.
import * as local from "./local-stack.mjs";

const apiUrl = () => (process.env.API_URL ?? "http://localhost:8080/api/v1").replace(/\/$/, "");
const testRoutes = () => `${apiUrl().replace(/\/api\/v1$/, "")}/_test`;

/**
 * The app's origin the backend allows (its BOQLET_APP_URL): NativeWorkerTest passes it; the local stack's is the
 * app's port (ops/local/compose.yaml).
 */
export const appOrigin = () =>
  process.env.BOQLET_SUITE_ORIGIN ?? process.env.BOQLET_LOCAL_ORIGIN ?? `http://localhost:${process.env.LOCAL_APP_PORT || "3000"}`;

/** Every person the suites make signs in with this run's password (NativeWorkerTest or run.mjs sets it). */
export const suitePassword = () => {
  const password = process.env.BOQLET_SUITE_PASSWORD;
  if (!password) throw new Error("BOQLET_SUITE_PASSWORD is not set (NativeWorkerTest sets it; run.mjs does for --target local)");
  return password;
};

/** A one-hour setup link for `email`, as the operator issues one (only its hash is stored); the raw token. */
export async function setupLink(email) {
  if (local.isLocal()) return local.setupLink(email);
  const res = await fetch(`${testRoutes()}/setup-link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, purpose: "setup" }),
  });
  if (res.status !== 201) throw new Error(`/_test/setup-link for ${email} answered ${res.status}: ${await res.text()}`);
  return (await res.json()).token;
}

/**
 * Forgets native sign-in attempts: a suite signs in hundreds of people from one address, past the per-address cap a
 * person's office needs.
 */
export async function resetAuthLimits() {
  if (local.isLocal()) {
    local.resetAuthLimits();
    return;
  }
  const res = await fetch(`${testRoutes()}/auth-limits/reset`, { method: "POST" });
  if (!res.ok) throw new Error(`/_test/auth-limits/reset answered ${res.status}`);
}

async function accountId(email) {
  if (local.isLocal()) return local.sql(`SELECT id FROM users WHERE lower(email) = ${local.quote(email.toLowerCase())} AND deleted_at IS NULL`);
  const res = await fetch(`${testRoutes()}/users?email=${encodeURIComponent(email)}`);
  if (!res.ok) throw new Error(`/_test/users for ${email} answered ${res.status}`);
  return (await res.json()).id;
}

/**
 * A person's account with this run's password, as a person setting up from a sign-up link would (F01); its id.
 * Setting the password opens no session: the person's first request does (java-sessions.ts).
 */
export async function createAccount(name, email) {
  for (;;) {
    const res = await fetch(`${apiUrl()}/auth/set-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: appOrigin() },
      body: JSON.stringify({ token: await setupLink(email), password: suitePassword(), name, acceptTerms: true }),
    });
    if (res.status === 429) {
      // Past the per-address cap, or every password check busy for a moment (review B-21).
      await resetAuthLimits();
      await new Promise((resolve) => setTimeout(resolve, 200));
      continue;
    }
    if (res.status !== 204) throw new Error(`setting the password of ${email} answered ${res.status}: ${await res.text()}`);
    return accountId(email);
  }
}
