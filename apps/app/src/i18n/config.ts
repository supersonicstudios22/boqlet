/**
 * UI locales, the language of the signed-in app (chosen in the account): English, Serbian in Latin script (review
 * D-08), German, Croatian, and `en-XA`, the generated pseudo-locale (accented, ~30 % longer) for layout tests (F15).
 */
export const LOCALES = ["en", "sr", "de", "hr", "en-XA"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "en";
/** The pseudo-locale: a layout test, not a language. */
export const PSEUDO_LOCALE = "en-XA" satisfies Locale;

/**
 * The public site's languages (the landing page, pricing, contact, the blog and the legal texts at `/{lang}/…`).
 * More than the app's: a site language that is not a UI locale has only the site's namespaces (`SITE_NAMESPACES`),
 * and everything else falls back to English. English first: it is the fallback and the `x-default` page.
 */
export const SITE_LOCALES = ["en", "de", "sr", "hr", "it", "es", "fr"] as const;
export type SiteLocale = (typeof SITE_LOCALES)[number];
export const DEFAULT_SITE_LOCALE: SiteLocale = "en";

/** The site's namespaces: the only ones a site-only language (it, es, fr) has its own files for. */
export const SITE_NAMESPACES = ["landing", "site", "legal", "contact", "readiness"] as const;

/**
 * Each language's name in itself, for the language switcher and lists: the same in every UI language, like the
 * product's name, so not in a catalogue (a translator would otherwise "translate" them).
 */
export const LANGUAGE_NAMES: Record<SiteLocale, string> = {
  en: "English",
  de: "Deutsch",
  sr: "Srpski",
  hr: "Hrvatski",
  it: "Italiano",
  es: "Español",
  fr: "Français",
};

/**
 * The locale numbers, dates and lists are formatted in (and `<html lang>`): the catalogue's name, except where
 * that alone would pick another script. Plain `sr` formats lists with Cyrillic "и"; the UI is Latin (review D-08).
 */
export const FORMAT_LOCALE: Partial<Record<Locale | SiteLocale, string>> = { sr: "sr-Latn" };

/**
 * The languages a user can choose in their account (review E-39, N-85): the pseudo-locale only in
 * development and tests. It stays a locale everywhere (the cookie still applies it, so the B-06 sweep
 * runs against a production build), and a user who already has it keeps it in the list.
 */
export function offeredLocales(current?: string, env: string | undefined = process.env.NODE_ENV): Locale[] {
  if (env !== "production") return [...LOCALES];
  return LOCALES.filter((l) => l !== PSEUDO_LOCALE || l === current);
}

/** The cookie that carries the user's UI language (set from `GET /me` user.locale, FE-005). */
export const LOCALE_COOKIE = "boqlet-locale";
/** The cookie the site's language switcher sets: the visitor's chosen site language, first in detection (proxy.ts). */
export const SITE_LOCALE_COOKIE = "boqlet-site-locale";
/** The request header proxy.ts passes a site page's language in (`/{lang}/…`); read by `i18n/request.ts`. */
export const SITE_LOCALE_HEADER = "x-boqlet-site-locale";

/**
 * Message namespaces: one JSON file per namespace in `messages/<locale>/` (F15). A new namespace is
 * added here and as `messages/en/<name>.json`; modules bring their own (registered later, P36).
 */
export const NAMESPACES = ["common", "shell", "errors", "units", "auth", "orgs", "settings", "account", "projects", "models", "boqs", "questions", "library", "ruleSetEditor", "classificationEditor", "dictionaryEditor", "setup", "notifications", "viewer", "audit", "shares", "admin", "engine", "landing", "legal", "help", "guide", "site", "contact", "readiness"] as const;

export function isLocale(value: string | undefined | null): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}

export function isSiteLocale(value: string | undefined | null): value is SiteLocale {
  return !!value && (SITE_LOCALES as readonly string[]).includes(value);
}

/** The site language a path is in (`/de/pricing` -> de), or null for any other path. */
export function siteLocaleOfPath(pathname: string): SiteLocale | null {
  const first = pathname.split("/")[1] ?? "";
  return isSiteLocale(first) ? first : null;
}

/** The site language for a language tag (`sr-Latn` -> `sr`, `en-XA` -> `en`): where a link to the site goes. */
export function siteLocaleOf(tag: string | null | undefined): SiteLocale {
  const language = tag?.split(/[-_]/)[0]?.toLowerCase();
  return isSiteLocale(language) ? language : DEFAULT_SITE_LOCALE;
}

/** The UI locale a language tag asks for (`sr-Latn-RS` -> `sr`), or null when the app has none for it (review D-08). */
export function uiLocaleOf(tag: string | null | undefined): Locale | null {
  if (!tag) return null;
  if (isLocale(tag)) return tag;
  const language = tag.split(/[-_]/)[0]?.toLowerCase();
  return language && isLocale(language) ? language : null;
}
