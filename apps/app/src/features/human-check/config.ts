/**
 * The human check on the public forms (sign-up, the contact form; security.md "Human check"): which provider's widget
 * the page shows, read on the server at request time from the same environment the API reads, and passed down to the
 * client (no build-time value). `BOQLET_HUMAN_CHECK` = `off` (default) | `turnstile` | `friendly-captcha`;
 * `BOQLET_HUMAN_CHECK_SITE_KEY` the provider's public site key; `BOQLET_HUMAN_CHECK_ENDPOINT` = `eu` for Friendly
 * Captcha's EU endpoint. No site key, no widget (the API then refuses the forms' checks: configure both or neither).
 */

type Env = Record<string, string | undefined>;

export type HumanCheckProvider = "turnstile" | "friendly-captcha";

export type HumanCheckConfig = {
  provider: HumanCheckProvider;
  siteKey: string;
  /** Friendly Captcha's endpoint for the widget: `eu` or `global`. */
  apiEndpoint: "eu" | "global";
};

export function humanCheckConfig(env: Env = process.env): HumanCheckConfig | null {
  const provider = env.BOQLET_HUMAN_CHECK?.trim().toLowerCase();
  const siteKey = env.BOQLET_HUMAN_CHECK_SITE_KEY?.trim() ?? "";
  if (provider !== "turnstile" && provider !== "friendly-captcha") return null;
  if (!siteKey || siteKey.length > 200 || !/^[\w.-]+$/.test(siteKey)) return null;
  const endpoint = env.BOQLET_HUMAN_CHECK_ENDPOINT?.trim().toLowerCase() ?? "";
  const eu = endpoint === "eu" || /^https:\/\/eu[0-9]*\.frcapi\.com(\/|$)/.test(endpoint);
  return { provider, siteKey, apiEndpoint: eu ? "eu" : "global" };
}

/**
 * The widget's script. Turnstile's is loaded from Cloudflare as its documentation requires (never pinned or copied;
 * `render=explicit`: the page renders the widget itself). Friendly Captcha's SDK is pinned to one version with its
 * Subresource Integrity hash, so a changed file on the CDN doesn't run.
 */
export const HUMAN_CHECK_SCRIPTS: Record<HumanCheckProvider, { src: string; module: boolean; integrity?: string }> = {
  turnstile: { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", module: false },
  "friendly-captcha": {
    src: "https://cdn.jsdelivr.net/npm/@friendlycaptcha/sdk@1.1.5/site.min.js",
    module: true,
    integrity: "sha384-IjnkVA1tUgynJOJBJQu1X2RV8yNA63EfkLBhBVPo6wwESzkb/zGH1dX2r3wxjgNg",
  },
};

export type ExtraOrigins = { script: string[]; connect: string[]; frame: string[] };

/**
 * What the Content-Security-Policy must allow for the widget (each provider's documented list), only when one is
 * configured. Turnstile: its script and frame at challenges.cloudflare.com. Friendly Captcha: the SDK's CDN, and its
 * API hosts (`*.frcapi.com`: several per region) for the puzzle requests and the widget's frame.
 */
export function humanCheckOrigins(config: HumanCheckConfig | null): ExtraOrigins {
  if (!config) return { script: [], connect: [], frame: [] };
  if (config.provider === "turnstile") {
    return { script: ["https://challenges.cloudflare.com"], connect: [], frame: ["https://challenges.cloudflare.com"] };
  }
  return { script: ["https://cdn.jsdelivr.net"], connect: ["https://*.frcapi.com"], frame: ["https://*.frcapi.com"] };
}
