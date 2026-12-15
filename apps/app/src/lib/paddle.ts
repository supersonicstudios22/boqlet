/**
 * Paddle.js for the checkout page (`/checkout`, plans-and-limits.md "Paddle"). The client-side token and the
 * environment are read on the server at request time (not baked into the build): `BOQLET_PADDLE_CLIENT_TOKEN` (Paddle >
 * Developer tools > Authentication, a client-side token; `test_…` in the sandbox, `live_…` in production) and
 * `BOQLET_PADDLE_ENVIRONMENT` (`sandbox` or `production`; unset: taken from the token's prefix). Without a token the
 * page says the checkout isn't set up and the CSP allows no Paddle origin.
 */

export type PaddleEnvironment = "sandbox" | "production";
export type PaddleClient = { token: string; environment: PaddleEnvironment };

type Env = Record<string, string | undefined>;

/** Paddle.js itself; Paddle asks that it is always loaded from its CDN. */
export const PADDLE_JS = "https://cdn.paddle.com/paddle/v2/paddle.js";

export function paddleClient(env: Env = process.env): PaddleClient | null {
  const token = env.BOQLET_PADDLE_CLIENT_TOKEN?.trim();
  if (!token || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
  const set = env.BOQLET_PADDLE_ENVIRONMENT?.trim();
  const environment: PaddleEnvironment = set === "production" || set === "sandbox" ? set : token.startsWith("live_") ? "production" : "sandbox";
  return { token, environment };
}

/**
 * Where the checkout page goes back to: a path on this app (the billing page the API put in `return`), never another
 * site; anything else is the app's start.
 */
export function returnPath(value: string | string[] | undefined): string {
  const path = Array.isArray(value) ? value[0] : value;
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\") || /[\u0000-\u001f]/.test(path)) return "/";
  return path;
}

/** The return path with a query parameter added (`checkout=success`), keeping its own query. */
export function withParam(path: string, name: string, value: string): string {
  const url = new URL(path, "http://app.invalid");
  url.searchParams.set(name, value);
  return `${url.pathname}${url.search}${url.hash}`;
}

/** The Paddle origins the page needs (src/lib/csp.ts adds them on `/checkout` only, and only with a token). */
export const PADDLE_ORIGINS = {
  script: ["https://cdn.paddle.com"],
  style: ["https://cdn.paddle.com"],
  frame: ["https://buy.paddle.com", "https://sandbox-buy.paddle.com"],
  connect: ["https://*.paddle.com"],
  img: ["https://*.paddle.com"],
} as const;
