import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { pagePaths } from "@/features/site/pages";
import { fetchPlans } from "@/features/site/plans";
import { PricingPage } from "@/features/site/pricing-page";
import { siteMetadata } from "@/features/site/seo";
import { samePath, SiteShell } from "@/features/site/site-shell";
import { siteLang, utmQuery } from "@/features/site/site-page";
import { appUrl } from "@/lib/app-url";
import { serverApiGet } from "@/lib/server-api";

type Props = { params: Promise<{ lang: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await siteLang(params);
  const t = await getTranslations("site.pricing");
  return siteMetadata({ base: appUrl(), lang, paths: await pagePaths("pricing"), title: t("metaTitle"), socialTitle: t("metaTitle"), description: t("description") });
}

/** `/{lang}/pricing`: the plans as `GET /plans` lists them, read on the server (src/lib/server-api.ts). */
export default async function PricingRoute({ params, searchParams }: Props) {
  const lang = await siteLang(params);
  const [plans, signUp] = await Promise.all([fetchPlans(), serverApiGet<{ open: boolean }>("/auth/sign-up", { revalidate: 60 })]);
  return (
    <SiteShell lang={lang} section="pricing" switchPaths={samePath("/pricing")}>
      <PricingPage lang={lang} plans={plans} signUpOpen={signUp?.open === true} query={utmQuery(await searchParams)} />
    </SiteShell>
  );
}
