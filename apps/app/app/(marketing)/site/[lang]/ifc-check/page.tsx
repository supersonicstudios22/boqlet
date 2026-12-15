import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { readinessCheckEnabled, readinessMaxMb } from "@/features/readiness/config";
import { SiteReadinessCheck } from "@/features/readiness/site-readiness-check";
import { pagePaths } from "@/features/site/pages";
import { siteMetadata } from "@/features/site/seo";
import { samePath, SiteShell } from "@/features/site/site-shell";
import { siteLang, utmQuery } from "@/features/site/site-page";
import styles from "@/features/site/site.module.css";
import { appUrl } from "@/lib/app-url";

type Props = { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await siteLang(params);
  if (!readinessCheckEnabled()) notFound();
  const t = await getTranslations("site.ifcCheck");
  return siteMetadata({ base: appUrl(), lang, paths: await pagePaths("ifc-check"), title: t("metaTitle"), socialTitle: t("metaTitle"), description: t("description") });
}

/**
 * `/{lang}/ifc-check`: the free IFC quantity readiness check (docs/product/readiness-check.md), no account needed.
 * Only while the operator switched it on (`BOQLET_READINESS_CHECK`, read at run time); otherwise not found.
 */
export default async function IfcCheckRoute({ params, searchParams }: Props) {
  const lang = await siteLang(params);
  if (!readinessCheckEnabled()) notFound();
  const t = await getTranslations("site.ifcCheck");
  const utm = utmQuery(await searchParams);
  const signUpHref = `/sign-up?ref=readiness${utm ? `&${utm.slice(1)}` : ""}`;
  return (
    <SiteShell lang={lang} section="ifcCheck" switchPaths={samePath("/ifc-check")}>
      <main id="main" className={styles.main}>
        <div className={styles.head}>
          <p className="label-caps text-muted-foreground">{t("label")}</p>
          <h1 className={styles.title}>{t("title")}</h1>
          <p className={styles.lead}>{t("lead")}</p>
        </div>
        <div className="max-w-[80ch]" data-testid="ifc-check">
          <SiteReadinessCheck lang={lang} maxMb={readinessMaxMb()} signUpHref={signUpHref} />
        </div>
      </main>
    </SiteShell>
  );
}
