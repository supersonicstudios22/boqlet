import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { MODULE_NAMESPACES } from "@/module-namespaces";
import { DEFAULT_LOCALE, FORMAT_LOCALE, isLocale, isSiteLocale, LOCALE_COOKIE, NAMESPACES, SITE_LOCALE_HEADER, type Locale, type SiteLocale } from "./config";

export { FORMAT_LOCALE };

type Messages = Record<string, unknown>;

async function namespaceFile(locale: string, ns: string): Promise<Messages | null> {
  try {
    return (await import(`../../messages/${locale}/${ns}.json`)).default as Messages;
  } catch {
    return null;
  }
}

/** English's messages with the locale's on top, key by key: a key a translation lacks yet reads in English, not as its id. */
export function overlay(base: unknown, top: unknown): unknown {
  if (!top || typeof top !== "object" || Array.isArray(top)) return top ?? base;
  if (!base || typeof base !== "object" || Array.isArray(base)) return top;
  const out: Messages = { ...(base as Messages) };
  for (const [key, value] of Object.entries(top as Messages)) out[key] = overlay(out[key], value);
  return out;
}

const loaded = new Map<string, Promise<Messages>>();

/**
 * Loads every namespace of one locale, the core's and the built modules', into one messages object (`{ common: {...},
 * shell: {...} }`). A namespace the locale has no file for is English's (the site-only languages it, es and fr have
 * only the site's namespaces), and so is any key a translated file lacks. Kept per locale in a production server.
 */
export function loadMessages(locale: Locale | SiteLocale): Promise<Messages> {
  const cached = process.env.NODE_ENV === "production" ? loaded.get(locale) : undefined;
  if (cached) return cached;
  const result = (async () => {
    const entries = await Promise.all(
      [...NAMESPACES, ...MODULE_NAMESPACES].map(async (ns) => {
        const english = await namespaceFile(DEFAULT_LOCALE, ns);
        const own = locale === DEFAULT_LOCALE ? english : await namespaceFile(locale, ns);
        return [ns, own && english ? overlay(english, own) : (own ?? english ?? {})] as const;
      }),
    );
    return Object.fromEntries(entries) as Messages;
  })();
  if (process.env.NODE_ENV === "production") loaded.set(locale, result);
  return result;
}

/**
 * The request's language. An explicit locale (`getTranslations({ locale })`, the site's feeds) first; then a site
 * page's language, which proxy.ts passes in a header for `/{lang}/…`; then the app's: no locale in the URL (the
 * app's routes are /{org}/...), the user's choice in the language cookie.
 */
export default getRequestConfig(async ({ locale: explicit }) => {
  const fromHeader = (await headers()).get(SITE_LOCALE_HEADER);
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale | SiteLocale = isSiteLocale(explicit) || isLocale(explicit)
    ? explicit
    : isSiteLocale(fromHeader)
      ? fromHeader
      : isLocale(fromCookie)
        ? fromCookie
        : DEFAULT_LOCALE;
  return { locale: FORMAT_LOCALE[locale] ?? locale, messages: await loadMessages(locale) };
});
