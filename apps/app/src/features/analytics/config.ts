import type { ExtraOrigins } from "@/features/human-check/config";

/**
 * Web analytics for the public pages: a Plausible-compatible script (Plausible, or a self-hosted compatible server),
 * on only when the operator sets both `BOQLET_ANALYTICS_SCRIPT_URL` (the script's https URL) and
 * `BOQLET_ANALYTICS_DOMAIN` (the site's domain as registered there, e.g. `booqlet.com`; several separated by commas).
 * Read on the server at request time. The script sends its page views to its own origin (`/api/event`), which the
 * Content-Security-Policy then allows.
 */

type Env = Record<string, string | undefined>;

export type AnalyticsConfig = { src: string; domain: string; origin: string };

export function analyticsConfig(env: Env = process.env): AnalyticsConfig | null {
  const src = env.BOQLET_ANALYTICS_SCRIPT_URL?.trim() ?? "";
  const domain = env.BOQLET_ANALYTICS_DOMAIN?.trim().toLowerCase() ?? "";
  if (!src || !domain) return null;
  if (domain.length > 200 || !/^[a-z0-9.-]+(,[a-z0-9.-]+)*$/.test(domain)) return null;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  return { src: url.href, domain, origin: url.origin };
}

export function analyticsOrigins(config: AnalyticsConfig | null): ExtraOrigins {
  return config ? { script: [config.origin], connect: [config.origin], frame: [] } : { script: [], connect: [], frame: [] };
}
