import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { APP_HOME } from "@/auth/AuthAdapter";
import { SIGNED_IN_HINT } from "@/auth/signed-in-hint";
import { APP_NAME } from "@/config";
import { LandingPage } from "@/features/landing/landing-page";
import { landingMetadata } from "@/features/landing/landing-metadata";
import { appUrl } from "@/lib/app-url";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("landing.meta");
  // The canonical URL and the Open Graph image (opengraph-image.tsx) on the app's public origin (G-045).
  return landingMetadata({ title: t("title", { appName: APP_NAME }), description: t("description"), base: appUrl() });
}

/**
 * `/`: the public landing page (P58). A browser that was signed in goes straight to the app, decided here on
 * the server from the hint (signed-in-hint.ts), so nothing of the landing page is drawn first.
 */
export default async function Home() {
  if ((await cookies()).has(SIGNED_IN_HINT)) redirect(APP_HOME);
  return <LandingPage />;
}
