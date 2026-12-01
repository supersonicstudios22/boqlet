import { browserOf, remember } from "./java-sessions";
import { createAccount } from "./sign-in.mjs";

/**
 * Seeded people, by first name: the Java suite test makes them (NativeWorkerTest#suiteUsers) and
 * passes them with an open session each as `BOQLET_JAVA_SUITE_USERS`; on the local stack run.mjs does
 * (with this run's addresses, `olivia-<run>@example.com`).
 */
export type SeedUser = "olivia" | "ivana" | "marko" | "ana" | "victor" | "pat";

export interface TestUser {
  id: string;
  name: string;
  email: string;
  token: string;
}

/** The seeded people of the Java suite test, each with an open session (see `java-sessions.ts`). */
const javaUsers: TestUser[] = [];
if (process.env.BOQLET_JAVA_SUITE_USERS) {
  for (const u of JSON.parse(process.env.BOQLET_JAVA_SUITE_USERS) as (TestUser & { cookie: string })[]) {
    remember(u.token, u.cookie);
    javaUsers.push({ id: u.id, name: u.name, email: u.email, token: u.token });
  }
}

export async function user(key: SeedUser): Promise<TestUser> {
  const found = javaUsers.find((u) => u.name === key);
  if (!found) throw new Error(`seeded user ${key} not found`);
  return found;
}

/**
 * A new person, as if they signed up (F01): they set this run's password from a setup link
 * (sign-in.mjs) and get a token `suite.signup.<base64url email>`, which names them to the suites
 * only. Signing up opens no session: the person's first request does (`java-sessions.ts`).
 */
export async function signUp(name: string, email: string): Promise<TestUser> {
  const normalized = email.trim().toLowerCase();
  const id = await createAccount(name, normalized);
  return { id, name, email: normalized, token: `suite.signup.${Buffer.from(normalized).toString("base64url")}` };
}

/** A unique email for one test run. */
export const uniqueEmail = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com`;

/**
 * The same person, signed in to the app's session `sessionId` (F01 §10): every request then carries
 * the session: the browser that opened it (`java-sessions.ts`).
 */
export function inSession(u: TestUser, sessionId: string): TestUser {
  return { ...u, token: browserOf(sessionId) };
}

/**
 * The seeded orgs' slugs. In the Java harness they are `studio-demo` and `small-firm`; on the local
 * stack, whose database outlives a run, each run makes its own (`studio-demo-<run>`, run.mjs).
 */
export const STUDIO_SLUG = process.env.BOQLET_SUITE_STUDIO_SLUG ?? "studio-demo";
export const SMALL_FIRM_SLUG = process.env.BOQLET_SUITE_SMALL_FIRM_SLUG ?? "small-firm";
