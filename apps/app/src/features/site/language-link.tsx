"use client";

import type { ReactNode } from "react";
import { SITE_LOCALE_COOKIE, type SiteLocale } from "@/i18n/config";

/** One year: the visitor's choice outlasts a visit, and is replaced by their next choice. */
const MAX_AGE_S = 365 * 24 * 60 * 60;

/**
 * A link to the page in another language that also remembers the choice (`boqlet-site-locale`), so `/` and the other
 * paths without a language open in it next time (proxy.ts). A plain link without JavaScript: it still goes there.
 */
export function LanguageLink({ lang, href, current, className, children }: { lang: SiteLocale; href: string; current: boolean; className?: string; children: ReactNode }) {
  return (
    <a
      href={href}
      lang={lang}
      hrefLang={lang}
      className={className}
      aria-current={current ? "true" : undefined}
      onClick={() => {
        document.cookie = `${SITE_LOCALE_COOKIE}=${lang}; path=/; max-age=${MAX_AGE_S}; samesite=lax`;
      }}
    >
      {children}
    </a>
  );
}
