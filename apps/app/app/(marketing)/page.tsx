import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { APP_HOME } from "@/auth/AuthAdapter";
import { SIGNED_IN_HINT } from "@/auth/signed-in-hint";
import { DEFAULT_SITE_LOCALE } from "@/i18n/config";

/**
 * `/`: a browser that was signed in goes straight to the app, decided here on the server from the hint
 * (signed-in-hint.ts), so nothing of the site is drawn first (P58). Everyone else is sent to the site in their
 * language by proxy.ts before this page renders; English here only if the proxy didn't run.
 */
export default async function Home() {
  if ((await cookies()).has(SIGNED_IN_HINT)) redirect(APP_HOME);
  redirect(`/${DEFAULT_SITE_LOCALE}`);
}
