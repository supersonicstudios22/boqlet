import { DEFAULT_SITE_LOCALE, isSiteLocale, type SiteLocale } from "./config";

/**
 * Which site language a visitor without a `/{lang}` in the URL is sent to (proxy.ts: `/`, `/pricing`, `/blog`, …).
 * In order: the language they chose in the switcher (its cookie), their country (a header the reverse proxy sets,
 * `BOQLET_COUNTRY_HEADER`), the browser's languages (`Accept-Language`), English. A country with more than one
 * candidate language picks among them by the browser's languages. Search engines always get English: a guess from
 * an IP address must never decide which page a crawler sees (every `/{lang}` page is crawlable as it is, and the
 * pages name each other with hreflang).
 */

/** The site languages spoken in a country (ISO 3166-1 alpha-2), the most likely first. Countries not listed: no guess. */
export const COUNTRY_LANGUAGES: Readonly<Record<string, readonly SiteLocale[]>> = {
  DE: ["de"],
  AT: ["de"],
  LI: ["de"],
  CH: ["de", "fr", "it"],
  HR: ["hr"],
  RS: ["sr"],
  BA: ["sr", "hr"],
  ME: ["sr", "hr"],
  IT: ["it"],
  SM: ["it"],
  VA: ["it"],
  FR: ["fr"],
  MC: ["fr"],
  LU: ["fr", "de"],
  BE: ["fr", "de"],
  ES: ["es"],
  // Spanish-speaking Latin America (and Equatorial Guinea).
  ...Object.fromEntries(
    ["MX", "GT", "HN", "SV", "NI", "CR", "PA", "CU", "DO", "PR", "CO", "VE", "EC", "PE", "BO", "CL", "AR", "PY", "UY", "GQ"].map((c) => [c, ["es"] as const]),
  ),
};

/** The default country header: Cloudflare's. Other proxies: set `BOQLET_COUNTRY_HEADER` to the one they send. */
export const DEFAULT_COUNTRY_HEADER = "cf-ipcountry";

export function countryHeaderName(env: Record<string, string | undefined> = process.env): string {
  return env.BOQLET_COUNTRY_HEADER?.trim().toLowerCase() || DEFAULT_COUNTRY_HEADER;
}

/** The languages of an `Accept-Language` header, most wanted first (`de-AT,de;q=0.9,en;q=0.5` -> de-AT, de, en). */
export function acceptedLanguages(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(",")
    .map((part, i) => {
      const [tag = "", ...params] = part.trim().split(";");
      const q = params.map((p) => /^\s*q=([0-9.]+)\s*$/.exec(p)?.[1]).find((v) => v !== undefined);
      return { tag: tag.trim(), q: q === undefined ? 1 : Number(q), i };
    })
    .filter((x) => x.tag && x.tag !== "*" && Number.isFinite(x.q) && x.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)
    .map((x) => x.tag);
}

/** The site languages among the browser's, in its order (`sr-Latn-RS` counts as `sr`; `bs` and `cnr` as Croatian, ijekavian like
 * them, as the emails do: MailTexts.language). */
export function siteLanguagesOf(header: string | null | undefined): SiteLocale[] {
  const out: SiteLocale[] = [];
  for (const tag of acceptedLanguages(header)) {
    const language = tag.split(/[-_]/)[0]!.toLowerCase();
    const site = isSiteLocale(language) ? language : language === "bs" || language === "cnr" ? "hr" : null;
    if (site && !out.includes(site)) out.push(site);
  }
  return out;
}

/** Crawlers that index the site: they get English, never a guess. */
const BOT = /bot|crawler|spider|crawling|slurp|bingpreview|facebookexternalhit|embedly|quora link preview|whatsapp|telegram|discord|skype|linkedin|pinterest|mediapartners|lighthouse|headless/i;

export function isBot(userAgent: string | null | undefined): boolean {
  return !!userAgent && BOT.test(userAgent);
}

export type DetectInput = {
  /** The switcher's cookie (`boqlet-site-locale`). */
  cookie?: string | null;
  /** The visitor's country, from the reverse proxy's header. */
  country?: string | null;
  acceptLanguage?: string | null;
  userAgent?: string | null;
};

export function detectSiteLocale({ cookie, country, acceptLanguage, userAgent }: DetectInput): SiteLocale {
  if (isSiteLocale(cookie)) return cookie;
  if (isBot(userAgent)) return DEFAULT_SITE_LOCALE;
  const browser = siteLanguagesOf(acceptLanguage);
  const candidates = COUNTRY_LANGUAGES[(country ?? "").trim().toUpperCase()];
  if (candidates?.length) return candidates.find((c) => browser.includes(c)) ?? candidates[0]!;
  return browser[0] ?? DEFAULT_SITE_LOCALE;
}

