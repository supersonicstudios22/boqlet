"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { siteLocaleOf } from "@/i18n/config";
import { API_BASE_URL } from "@/config";

/** `GET /support` (review D-11): the platform's support address, or null while none is set. */
export function useSupportEmail() {
  return useQuery({
    queryKey: ["support"],
    // A plain fetch: the sign-in pages' footer uses this, without the API client (bundle budgets).
    queryFn: async () => {
      const r = await fetch(`${API_BASE_URL}/support`, { credentials: "same-origin", cache: "no-store" });
      return r.ok ? (((await r.json()) as { email?: string | null }).email ?? null) : null;
    },
    staleTime: 5 * 60_000,
  });
}

/** "Need help? Write to support@…": the support address as a mailto link, wherever help is offered. */
export function SupportLine({ className }: { className?: string }) {
  const t = useTranslations("help");
  const email = useSupportEmail().data;
  return (
    <p className={className} data-testid="support-line">
      {email
        ? t.rich("supportLine", {
            email,
            link: (chunks) => <a className="text-link underline" href={`mailto:${email}`}>{chunks}</a>,
          })
        : t("supportLineNone")}
    </p>
  );
}

/** The small links under the sign-in pages and public pages: terms, privacy, help (reviews D-10, D-11). */
export function PublicFooterLinks() {
  const t = useTranslations("help");
  const site = siteLocaleOf(useLocale());
  const email = useSupportEmail().data;
  return (
    <nav className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground" data-testid="public-footer">
      <Link className="hover:underline" href={`/${site}/terms`}>{t("terms")}</Link>
      <Link className="hover:underline" href={`/${site}/privacy`}>{t("privacy")}</Link>
      {email && <a className="hover:underline" href={`mailto:${email}`}>{t("contact")}</a>}
    </nav>
  );
}

/** A "Help with this page" link to a section of the guide (Questions, Billing; review D-11). */
export function HelpLink({ section }: { section: "questions" | "billing" | "boq" }) {
  const t = useTranslations("help");
  return (
    <Link className="text-link hover:underline" href={`/help#${section}`} data-testid={`help-link-${section}`}>
      {t("helpLink")}
    </Link>
  );
}
