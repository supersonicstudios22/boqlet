import { createApiClient, type ApiClient } from "@ifc-boq/api";
import { checkResponse } from "./contract";
import { credentials, emailOf, isBrowser, isSignUpToken, newBrowser, opened201 } from "./java-sessions";
import { appOrigin, suitePassword } from "./sign-in.mjs";

/**
 * Where the suites run: `API_URL` is the Java API's base (`<root>/api/v1`); the backend's root
 * (for the test-only `/_test/*` routes) is derived from it. The suites run against a Java instance
 * that registers those routes: `NativeWorkerTest` (`services/api`), which sets `API_URL`; or, with
 * `BOQLET_TARGET=local`, against the local Docker stack (`npm run local:suites`, local-stack.mjs).
 * Both have native sign-in only (P50, D209; sign-in.mjs): requests carry the session cookie and the
 * app's Origin, never a bearer token.
 */
export const API_URL = (process.env.API_URL ?? "http://localhost:8080/api/v1").replace(/\/$/, "");
export const ROOT_URL = API_URL.replace(/\/api\/v1$/, "");

/** Headers that authenticate a plain `fetch` as `token`: its session's cookie and the app's Origin. */
export async function authentication(token: string): Promise<Record<string, string>> {
  const { cookie } = await credentials(token);
  return { Origin: appOrigin(), ...(cookie ? { Cookie: cookie } : {}) };
}

/**
 * Headers of a plain `fetch` without credentials, as a browser sends them: the app's Origin (an
 * unsafe request is refused without it before authentication).
 */
export const anonymous = (): Record<string, string> => ({ Origin: appOrigin() });

/**
 * `POST /sessions` from a browser that has none is the app's sign-in: `POST /auth/sign-in` with the
 * person's email and the run's password and the request's device label and takeover.
 */
async function asNativeSignIn(request: Request, token: string): Promise<Request> {
  const body = (await request.clone().json().catch(() => ({}))) as { deviceLabel?: string; takeover?: boolean };
  return new Request(`${API_URL}/auth/sign-in`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: appOrigin() },
    body: JSON.stringify({ email: emailOf(token), password: suitePassword(), deviceLabel: body.deviceLabel ?? "Shared scenario suite", takeover: body.takeover ?? false }),
  });
}

/** Java checks the Origin of every unsafe request (NativeIdentityFilter): send the app's. */
const originHeader: Middleware = {
  async onRequest({ request }) {
    if (!request.headers.has("Origin")) request.headers.set("Origin", appOrigin());
    return request;
  },
};

const signingIn = new WeakMap<Request, string>();
const isSignIn = (request: Request) => request.method === "POST" && new URL(request.url).pathname.endsWith("/sessions");

type Middleware = NonNullable<Parameters<typeof createApiClient>[0]["middleware"]>[number];

/** Every response a suite client receives is checked against the contract (TF-078, support/contract.ts). */
const contractCheck: Middleware = {
  async onResponse({ request, response }) {
    await checkResponse(request, response);
    return response;
  },
};

/** A client as one user (or anonymous). The suites use only the generated client and HTTP. */
export function client(token?: string | null): ApiClient {
  return createApiClient({
    baseUrl: API_URL,
    middleware: [...(token ? [<Middleware>{
      async onRequest({ request }) {
        // A person's own token signing in is a new browser (java-sessions.ts).
        if (isSignIn(request) && isSignUpToken(token)) {
          const browser = newBrowser(token);
          const signIn = await asNativeSignIn(request, token);
          signingIn.set(signIn, browser);
          return signIn;
        }
        const { cookie } = await credentials(token);
        if (cookie) request.headers.set("Cookie", cookie);
        if (isSignIn(request) && isBrowser(token)) signingIn.set(request, token);
        return request;
      },
      async onResponse({ request, response }) {
        const browser = signingIn.get(request);
        if (browser && response.status === 201) {
          const session = (await response.clone().json()) as { id: string };
          opened201(browser, session.id, response.headers.get("set-cookie"));
        }
        return response;
      },
    }] : []), originHeader, contractCheck],
  });
}
