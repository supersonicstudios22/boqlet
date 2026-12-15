import { notFound } from "next/navigation";
import { isSiteLocale, type SiteLocale } from "@/i18n/config";

/** The `[lang]` of a site page: a site language, or the page is not found. */
export async function siteLang(params: Promise<{ lang: string }>): Promise<SiteLocale> {
  const { lang } = await params;
  if (!isSiteLocale(lang)) notFound();
  return lang;
}

/** The `utm_*` parameters of the page's URL, to carry on to sign-up (where a visit came from). */
export function utmQuery(searchParams: Record<string, string | string[] | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (!/^utm_[a-z_]{1,30}$/.test(key)) continue;
    const first = Array.isArray(value) ? value[0] : value;
    if (first && first.length <= 200) query.set(key, first);
  }
  const text = query.toString();
  return text ? `?${text}` : "";
}
