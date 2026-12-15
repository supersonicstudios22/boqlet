/**
 * The app's Content-Security-Policy (security.md "Web security", review A-38). `proxy.ts` sends it on every page
 * with a fresh nonce; Next puts the nonce on its own scripts (it reads it from the request's policy header) and
 * the root layout gives it to the theme script. Scripts run only with the nonce ('strict-dynamic': what they load
 * may load more); styles may be inline (React writes `style` attributes); the browser talks to the app's own
 * origin (the API is under `/api/v1` on it) and to the object storage that signed URLs point at.
 *
 * Optional third parties, each allowed only while the operator configured it (`thirdPartyOrigins`): the human check's
 * widget on the public forms (`BOQLET_HUMAN_CHECK`: Turnstile or Friendly Captcha) and the cookieless web analytics
 * script (`BOQLET_ANALYTICS_SCRIPT_URL`). Their scripts carry the nonce like every other.
 *
 * Modes (`BOQLET_CSP`): `enforce`, `report-only` (violations are reported to `/csp-report`, nothing is blocked) or
 * `off`. A production build reports only until the pilot has run one deploy without reports; development
 * (`next dev`, the browser smoke) enforces.
 */

import { analyticsConfig, analyticsOrigins } from "@/features/analytics/config";
import { humanCheckConfig, humanCheckOrigins, type ExtraOrigins } from "@/features/human-check/config";
import { PADDLE_ORIGINS } from "./paddle";

export type CspMode = "enforce" | "report-only" | "off";

/** Where browsers send violation reports (`app/csp-report/route.ts`). */
export const CSP_REPORT_PATH = "/csp-report";
/** The request header the proxy passes the nonce in (read by the root layout). */
export const NONCE_HEADER = "x-nonce";

type Env = Record<string, string | undefined>;

export function cspMode(env: Env = process.env): CspMode {
  const value = env.BOQLET_CSP?.trim();
  if (value === "enforce" || value === "report-only" || value === "off") return value;
  return env.NODE_ENV === "production" ? "report-only" : "enforce";
}

export function cspHeaderName(mode: Exclude<CspMode, "off">): string {
  return mode === "enforce" ? "Content-Security-Policy" : "Content-Security-Policy-Report-Only";
}

/**
 * Origins of the object storage the browser uploads to and downloads from (signed URLs: model uploads, the
 * viewer's geometry, Excel files). `BOQLET_STORAGE_ORIGIN`: one or more origins, separated by spaces or commas
 * (the API's `BOQLET_S3_PUBLIC_ENDPOINT`). Unset: any https origin in production, localhost in development.
 */
export function storageOrigins(env: Env = process.env): string[] {
  const listed = (env.BOQLET_STORAGE_ORIGIN ?? "").split(/[\s,]+/).filter(Boolean);
  const origins = listed.flatMap((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:" ? [url.origin] : [];
    } catch {
      return [];
    }
  });
  if (origins.length) return origins;
  return env.NODE_ENV === "production" ? ["https:"] : ["http://localhost:*", "http://127.0.0.1:*"];
}

/** The origins the configured optional third parties need (none while none is configured), read at request time. */
export function thirdPartyOrigins(env: Env = process.env): ExtraOrigins {
  const parts = [humanCheckOrigins(humanCheckConfig(env)), analyticsOrigins(analyticsConfig(env))];
  const merge = (key: keyof ExtraOrigins) => [...new Set(parts.flatMap((p) => p[key]))];
  return { script: merge("script"), connect: merge("connect"), frame: merge("frame") };
}

/**
 * `paddle`: the page is the Paddle checkout (`/checkout`) and Paddle is configured (`BOQLET_PADDLE_CLIENT_TOKEN`): Paddle.js
 * from its CDN, the checkout frame from buy.paddle.com (sandbox-buy.paddle.com in the sandbox) and Paddle's APIs
 * (`PADDLE_ORIGINS`, src/lib/paddle.ts). No other page allows a Paddle origin.
 */
export function contentSecurityPolicy({
  nonce,
  dev,
  storage,
  extra = thirdPartyOrigins(),
  paddle = false,
}: {
  nonce: string;
  dev: boolean;
  storage: string[];
  extra?: ExtraOrigins;
  paddle?: boolean;
}): string {
  const p = paddle ? PADDLE_ORIGINS : { script: [], style: [], frame: [], connect: [], img: [] };
  const frames = [...extra.frame, ...p.frame];
  const directives: [string, ...string[]][] = [
    ["default-src", "'self'"],
    // 'unsafe-eval' only for `next dev` (React rebuilds server error stacks with eval); never in production. The extra
    // hosts only matter to browsers without 'strict-dynamic' (CSP 2); the nonce is what lets the scripts run.
    ["script-src", "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(dev ? ["'unsafe-eval'"] : []), ...extra.script, ...p.script],
    ["style-src", "'self'", "'unsafe-inline'", ...p.style],
    ["img-src", "'self'", "data:", "blob:", ...storage, ...p.img],
    ["font-src", "'self'", "data:"],
    ["connect-src", "'self'", ...storage, ...extra.connect, ...p.connect],
    // Only when a widget or the checkout needs a frame; otherwise default-src ('self') applies, as before.
    ...(frames.length ? [["frame-src", "'self'", ...frames] as [string, ...string[]]] : []),
    ["worker-src", "'self'", "blob:"],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    ["report-uri", CSP_REPORT_PATH],
  ];
  return directives.map((d) => d.join(" ")).join("; ");
}

/** 128 random bits, base64: unguessable and new for every response. */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
