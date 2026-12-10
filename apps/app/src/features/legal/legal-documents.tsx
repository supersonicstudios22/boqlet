"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";
import { Markdown } from "./markdown";
import { SupportLine } from "@/features/help/support";
import { Wordmark } from "@/components/shell/logo";
import { APP_NAME } from "@/config";

export type LegalKind = Schemas["LegalDocument"]["kind"];

/** `GET /legal/{kind}` (review D-10): the published text, or version 0 while it is a placeholder. */
export function useLegalDocument(kind: LegalKind) {
  return useQuery({
    queryKey: ["legal", kind],
    queryFn: async () => (await api.GET("/legal/{kind}", { params: { path: { kind } } })).data!,
    staleTime: 60_000,
  });
}

/** `/terms` and `/privacy`: the text the platform admin published, rendered from Markdown. */
export function LegalPage({ kind }: { kind: LegalKind }) {
  const t = useTranslations("legal");
  const nav = useTranslations("landing.nav");
  const format = useFormatter();
  const doc = useLegalDocument(kind);
  const other: LegalKind = kind === "terms" ? "privacy" : "terms";
  usePageTitle(2, t(kind));
  return (
    <>
      {/* The signed-out pages' header (P66): the wordmark home, as on the landing page. */}
      <header className="mx-auto flex max-w-3xl px-6 pt-6">
        <Link href="/" aria-label={nav("home", { appName: APP_NAME })}>
          <Wordmark className="text-[22px]" />
        </Link>
      </header>
      <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 pt-10 pb-12" data-testid={`legal-${kind}`}>
        <h1 className="display text-[32px] leading-[1.1]">{t(kind)}</h1>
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
        {t.rich("otherDocument", {
          document: t(other),
          link: (chunks) => <Link className="text-link underline" href={`/${other}`}>{chunks}</Link>,
        })}
      </p>
    </main>
    </>
  );
}
