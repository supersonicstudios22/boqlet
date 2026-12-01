import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { MODULE_NAMESPACES } from "@/module-namespaces";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, NAMESPACES, type Locale } from "./config";

/** Loads every namespace of one locale, the core's and the built modules', into one messages object (`{ common: {...}, shell: {...} }`). */
export async function loadMessages(locale: Locale) {
  const entries = await Promise.all(
    [...NAMESPACES, ...MODULE_NAMESPACES].map(async (ns) => [ns, (await import(`../../messages/${locale}/${ns}.json`)).default] as const),
  );
  return Object.fromEntries(entries);
}

/**
 * The locale numbers, dates and lists are formatted in (and `<html lang>`): the catalogue's name, except where
 * that alone would pick another script. Plain `sr` formats lists with Cyrillic "и"; the UI is Latin (review D-08).
 */
export const FORMAT_LOCALE: Partial<Record<Locale, string>> = { sr: "sr-Latn" };

// No locale in the URL: the app's routes are /{org}/..., and the language is the user's choice.
export default getRequestConfig(async () => {
  const fromCookie = (await cookies()).get(LOCALE_COOKIE)?.value;
  const locale: Locale = isLocale(fromCookie) ? fromCookie : DEFAULT_LOCALE;
  return { locale: FORMAT_LOCALE[locale] ?? locale, messages: await loadMessages(locale) };
});
