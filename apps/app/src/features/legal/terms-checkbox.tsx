"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { siteLocaleOf } from "@/i18n/config";
import { API_BASE_URL } from "@/config";

/*
 * Kept apart from legal-documents.tsx on purpose: the sign-in adapter (on every page) uses these, and must
 * not pull in the API client or the Markdown renderer (the bundle budgets).
 */

/**
 * The current terms version for the forms that make an account (review D-10), with a plain fetch:
 * the sign-in forms run before the app's query cache matters. `undefined` until known (the server
 * then records whatever is current); `refresh` after `409 terms_changed`.
 */
export function useTermsVersion(enabled: boolean) {
  const [version, setVersion] = useState<number | undefined>(undefined);
  const refresh = useCallback(() => {
    fetch(`${API_BASE_URL}/legal/terms`, { credentials: "same-origin", cache: "no-store" })
      .then(async (r) => (r.ok ? ((await r.json()) as { version?: number }).version : undefined))
      .catch(() => undefined)
      .then((v) => setVersion(typeof v === "number" ? v : undefined));
  }, []);
  useEffect(() => {
    if (enabled) refresh();
  }, [enabled, refresh]);
  return { version, refresh };
}

/**
 * The acceptance on every form that makes an account (review D-10): the terms of use and the privacy
 * notice open in a new tab, so what was typed stays. `name="acceptTerms"`.
 */
export function TermsCheckbox({ invalid, onChange }: { invalid?: boolean; onChange?: (checked: boolean) => void }) {
  const t = useTranslations("legal");
  const locale = useLocale();
  // The site's text in the person's language (`/{lang}/terms`), English where the site has none.
  const site = siteLocaleOf(locale);
  const link = (kind: "terms" | "privacy") => function LegalLink(chunks: React.ReactNode) {
    return <a className="text-link underline" href={`/${site}/${kind}`} target="_blank" rel="noopener noreferrer">{chunks}</a>;
  };
  return (
    <div className="flex flex-col gap-1">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          name="acceptTerms"
          className="mt-1 size-4 accent-[var(--foreground)]"
          aria-invalid={invalid ? true : undefined}
          aria-describedby={invalid ? "accept-terms-error" : undefined}
          onChange={(e) => onChange?.(e.target.checked)}
          data-testid="accept-terms"
        />
        <span>{t.rich("accept", { terms: link("terms"), privacy: link("privacy") })}</span>
      </label>
      {invalid && <p id="accept-terms-error" role="alert" className="pl-7 text-error">{t("acceptRequired")}</p>}
    </div>
  );
}
