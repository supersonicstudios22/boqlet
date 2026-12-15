import type { Metadata } from "next";
import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { APP_NAME } from "@/config";
import { LandingPage } from "@/features/landing/landing-page";
import { pagePaths } from "@/features/site/pages";
import { fetchPlans, offersOf } from "@/features/site/plans";
import { jsonLdText, keywordList, landingStructuredData, siteMetadata } from "@/features/site/seo";
import { samePath, SiteShell } from "@/features/site/site-shell";
import { siteLang } from "@/features/site/site-page";
import { appUrl } from "@/lib/app-url";
import { NONCE_HEADER } from "@/lib/csp";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await siteLang(params);
  const t = await getTranslations("landing.meta");
  const title = t("title", { appName: APP_NAME });
  return {
    ...siteMetadata({ base: appUrl(), lang, paths: await pagePaths("landing"), title: { absolute: title }, socialTitle: title, description: t("description") }),
    keywords: keywordList(t("keywords")),
  };
}

/** A public share link to a sample BoQ, shown on the landing page when the operator sets one. */
function sampleUrl(): string | undefined {
  const value = process.env.BOQLET_DEMO_SHARE_URL?.trim();
  return value && /^(https:\/\/|\/s\/)/.test(value) ? value : undefined;
}

/** `/{lang}`: the public landing page (P58) with its structured data (the product and, when known, its plans). */
export default async function LandingRoute({ params }: Props) {
  const lang = await siteLang(params);
  const t = await getTranslations("landing.meta");
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const plans = await fetchPlans();
  const data = landingStructuredData({ lang, description: t("description"), category: t("appCategory"), base: appUrl(), offers: plans ? offersOf(plans) : [] });
  return (
    <SiteShell lang={lang} section="home" switchPaths={samePath("/")}>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />
      <LandingPage lang={lang} sampleUrl={sampleUrl()} />
    </SiteShell>
  );
}
