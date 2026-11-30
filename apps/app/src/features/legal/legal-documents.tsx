"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { API_BASE_URL } from "@/config";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";
import { Markdown } from "./markdown";
import { SupportLine } from "@/features/help/support";

export type LegalKind = Schemas["LegalDocument"]["kind"];

/** `GET /legal/{kind}` (review D-10): the published text, or version 0 while it is a placeholder. */
export function useLegalDocument(kind: LegalKind) {
  return useQuery({
    queryKey: ["legal", kind],
    queryFn: async () => (await api.GET("/legal/{kind}", { params: { path: { kind } } })).data!,
    staleTime: 60_000,
  });
}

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

/** `/terms` and `/privacy`: the text the platform admin published, rendered from Markdown. */
export function LegalPage({ kind }: { kind: LegalKind }) {
  const t = useTranslations("legal");
  const format = useFormatter();
  const doc = useLegalDocument(kind);
  const other: LegalKind = kind === "terms" ? "privacy" : "terms";
  usePageTitle(2, t(kind));
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-12" data-testid={`legal-${kind}`}>
      <h1 className="display text-display-sm">{t(kind)}</h1>
      {doc.isError ? (
        <p role="alert">{t("unavailable")}</p>
      ) : !doc.data ? (
        <LoadingLines />
      ) : doc.data.version === 0 || !doc.data.body ? (
        <p className="prose-text" data-testid="legal-placeholder">{t("placeholder")}</p>
      ) : (
        <>
          {doc.data.publishedAt && (
            <p className="text-muted-foreground" data-testid="legal-version">
              {t("version", { version: doc.data.version, date: format.dateTime(new Date(doc.data.publishedAt), { dateStyle: "long" }) })}
            </p>
          )}
          <Markdown text={doc.data.body} className="prose-text" />
        </>
      )}
      <SupportLine className="text-muted-foreground" />
      <p className="text-muted-foreground">
        {t.rich("otherDocument", { link: () => <Link className="text-link underline" href={`/${other}`}>{t(other)}</Link> })}
      </p>
    </main>
  );
}

/**
 * The acceptance on every form that makes an account (review D-10): the terms of use and the privacy
 * notice open in a new tab, so what was typed stays. `name="acceptTerms"`.
 */
export function TermsCheckbox({ invalid, onChange }: { invalid?: boolean; onChange?: (checked: boolean) => void }) {
  const t = useTranslations("legal");
  const link = (kind: LegalKind) => function LegalLink(chunks: React.ReactNode) {
    return <a className="text-link underline" href={`/${kind}`} target="_blank" rel="noopener noreferrer">{chunks}</a>;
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
