/**
 * Server-side error tracking for the web app (`instrumentation.ts`, pilot.md "Observability"): a server error is sent
 * to Sentry as one envelope POST, only when `BOQLET_SENTRY_DSN_APP` is set (read at run time). No Sentry SDK: the
 * browser bundle is untouched and nothing runs in the browser. What is sent: the error's type, its message with
 * emails, tokens and URL queries masked, its stack, the route file and the request's method and path (bearer
 * paths masked, no query). Never the headers, cookies or body. At most `PER_MINUTE` events a minute per process; a
 * failing or slow Sentry never affects the request (3 s timeout, errors swallowed).
 */
import { limiter } from "./csp-report";

export const PER_MINUTE = 30;
export const TIMEOUT_MS = 3_000;

type Env = Record<string, string | undefined>;

export type RequestInfo = { path: string; method: string };
export type ErrorContext = { routerKind?: string; routePath?: string; routeType?: string; renderSource?: string };

export type Dsn = { publicKey: string; envelopeUrl: string; dsn: string };

/** `https://<key>@<host>/<project>` as Sentry's envelope endpoint; undefined for anything else. */
export function parseDsn(value: string | undefined): Dsn | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  try {
    const url = new URL(text);
    const project = url.pathname.replace(/\/+$/, "").split("/").pop();
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.username || !project || !/^\d+$/.test(project)) return undefined;
    const prefix = url.pathname.replace(/\/+$/, "").slice(0, -project.length);
    return { publicKey: url.username, envelopeUrl: `${url.protocol}//${url.host}${prefix}api/${project}/envelope/`, dsn: text };
  } catch {
    return undefined;
  }
}

const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const BEARER_HEADER = /\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const SECRET_PAIR = /\b(token|access_token|refresh_token|id_token|secret|client_secret|password|passwd|api[_-]?key|session|cookie|authorization|signature|x-amz-signature|x-amz-credential|x-amz-security-token|nonce)("?\s*[=:]\s*"?)([^&\s"',;]+)/gi;
const URL_QUERY = /(https?:\/\/[^\s?#'"]+)[?#][^\s'"]*/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_TOKEN = /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])/g;
/** The app's bearer paths (share links, invitations, sign-up links), as `csp-report` masks them. */
const BEARER_PATH = /\/(s|invite|sign-up)\/[^/?#\s"]+/g;

/** A text without what may identify a person or open an account. */
export function scrub(text: string): string {
  return text
    .replace(JWT, "[jwt]")
    .replace(BEARER_HEADER, "$1 [redacted]")
    .replace(SECRET_PAIR, "$1$2[redacted]")
    .replace(URL_QUERY, "$1?[redacted]")
    .replace(EMAIL, "[email]")
    .replace(LONG_TOKEN, (found) => (UUID.test(found) ? found : "[token]"));
}

/** A request path as it may be sent: no query or fragment, bearer segments masked. */
export function scrubPath(path: string): string {
  const bare = path.split(/[?#]/, 1)[0] ?? "";
  return scrub(bare.replace(BEARER_PATH, "/$1/***")).slice(0, 200);
}

type Frame = { function?: string; filename: string; lineno?: number; colno?: number; in_app: boolean };

/** V8 stack lines as Sentry frames, oldest call first. */
export function framesOf(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n").slice(1, 51)) {
    const match = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    if (!match) continue;
    const [, fn, filename = "", lineno, colno] = match;
    frames.push({
      ...(fn ? { function: fn } : {}),
      filename,
      lineno: Number(lineno),
      colno: Number(colno),
      in_app: !filename.includes("node_modules") && !filename.startsWith("node:"),
    });
  }
  return frames.reverse();
}

function sampled(env: Env, random: () => number): boolean {
  const rate = Number(env.BOQLET_SENTRY_SAMPLE_RATE ?? "1");
  return random() < (Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 1);
}

/** The event for one server error. */
export function eventFor(error: unknown, request: RequestInfo, context: ErrorContext, env: Env, now = Date.now()) {
  const failure = error instanceof Error ? error : new Error(String(error));
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : undefined;
  const release = env.BOQLET_SENTRY_RELEASE?.trim();
  return {
    event_id: crypto.randomUUID().replace(/-/g, ""),
    timestamp: now / 1000,
    platform: "node",
    level: "error",
    logger: "next.onRequestError",
    environment: env.BOQLET_SENTRY_ENVIRONMENT?.trim() || "production",
    ...(release ? { release } : {}),
    transaction: context.routePath,
    exception: {
      values: [{
        type: failure.name || "Error",
        value: scrub(failure.message).slice(0, 1000),
        stacktrace: { frames: framesOf(failure.stack) },
        mechanism: { type: "onRequestError", handled: false },
      }],
    },
    tags: {
      component: "app",
      ...(context.routeType ? { routeType: context.routeType } : {}),
      ...(context.routerKind ? { routerKind: context.routerKind } : {}),
      ...(context.renderSource ? { renderSource: context.renderSource } : {}),
      ...(digest ? { digest: digest.slice(0, 64) } : {}),
    },
    request: { method: request.method, url: scrubPath(request.path) },
    contexts: { runtime: { name: "node", version: typeof process !== "undefined" ? process.version : undefined } },
    sdk: { name: "boqlet.app.envelope", version: "1.0.0" },
  };
}

/** Sentry's envelope: a header line, an item header line, the event. */
export function envelope(event: { event_id: string }, dsn: Dsn, now = Date.now()): string {
  const body = JSON.stringify(event);
  return [
    JSON.stringify({ event_id: event.event_id, sent_at: new Date(now).toISOString(), dsn: dsn.dsn }),
    JSON.stringify({ type: "event", content_type: "application/json", length: new TextEncoder().encode(body).length }),
    body,
  ].join("\n");
}

const allowed = limiter(PER_MINUTE);

/** Sends one server error when `BOQLET_SENTRY_DSN_APP` is set; never throws. */
export async function reportServerError(
  error: unknown,
  request: RequestInfo,
  context: ErrorContext,
  env: Env = process.env,
  send: typeof fetch = fetch,
  room: () => boolean = allowed,
  random: () => number = Math.random,
): Promise<boolean> {
  const dsn = parseDsn(env.BOQLET_SENTRY_DSN_APP);
  if (!dsn || !sampled(env, random) || !room()) return false;
  try {
    const event = eventFor(error, request, context, env);
    const answer = await send(dsn.envelopeUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_key=${dsn.publicKey}, sentry_client=boqlet.app.envelope/1.0.0`,
      },
      body: envelope(event, dsn),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return answer.ok;
  } catch {
    return false;
  }
}
