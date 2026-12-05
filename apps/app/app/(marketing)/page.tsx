import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { APP_HOME } from "@/auth/AuthAdapter";
import { SIGNED_IN_HINT } from "@/auth/signed-in-hint";
import { APP_NAME } from "@/config";
import { LandingPage } from "@/features/landing/landing-page";
import { jsonLdText, keywordList, landingMetadata, landingStructuredData } from "@/features/landing/landing-metadata";
import { appUrl } from "@/lib/app-url";
import { NONCE_HEADER } from "@/lib/csp";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("landing.meta");
  // The canonical URL and the Open Graph image (opengraph-image.tsx) on the app's public origin (G-045).
  return landingMetadata({
    title: t("title", { appName: APP_NAME }),
    description: t("description"),
    keywords: keywordList(t("keywords")),
    base: appUrl(),
  });
}

/**
 * `/`: the public landing page (P58). A browser that was signed in goes straight to the app, decided here on
 * the server from the hint (signed-in-hint.ts), so nothing of the landing page is drawn first. The page carries
 * its structured data (JSON-LD) for search engines.
 */
export default async function Home() {
  if ((await cookies()).has(SIGNED_IN_HINT)) redirect(APP_HOME);
  const t = await getTranslations("landing.meta");
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const data = landingStructuredData({ description: t("description"), category: t("appCategory"), base: appUrl() });
  return (
    <>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />
      <LandingPage />
    </>
  );
}
