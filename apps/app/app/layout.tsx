import type { Metadata } from "next";
import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { headers } from "next/headers";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { AuthProvider } from "@/auth";
import { ThemeProvider } from "@/components/theme-provider";
import { APP_NAME } from "@/config";
import { NONCE_HEADER } from "@/lib/csp";
import { SITE_LOCALE_HEADER } from "@/i18n/config";
import { HydrationMark } from "@/components/hydration";
import { Splash } from "@/components/shell/splash";
import { humanCheckConfig } from "@/features/human-check/config";
import { HumanCheckProvider } from "@/features/human-check/human-check-context";

export const metadata: Metadata = { title: { default: APP_NAME, template: `%s · ${APP_NAME}` } };

/**
 * The namespaces the public site's client code reads (the sign-up action, the session and its errors): a site page
 * sends the browser these, not the app's whole catalogue (about 380 KB of every page's HTML otherwise). The site
 * links to the app with plain links (a full page load), so an app page always renders with the whole catalogue.
 */
const SITE_CLIENT_NAMESPACES = ["common", "shell", "errors", "auth", "landing", "site", "legal", "help", "contact", "readiness"];

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  // The Content-Security-Policy's nonce (proxy.ts): the theme's inline script runs only with it.
  const requestHeaders = await headers();
  const nonce = requestHeaders.get(NONCE_HEADER) ?? undefined;
  // A site page (proxy.ts sets its language) gets the site's namespaces; the app's pages get every one, as before.
  const all = await getMessages();
  const messages = requestHeaders.has(SITE_LOCALE_HEADER) ? Object.fromEntries(SITE_CLIENT_NAMESPACES.map((ns) => [ns, all[ns] ?? {}])) : all;
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="min-h-dvh antialiased">
        <HydrationMark />
        <Splash />
        <NextIntlClientProvider messages={messages}>
          <ThemeProvider nonce={nonce}>
            {/* The public forms' human check (sign-up, contact): its widget's configuration, read at request time. */}
            <HumanCheckProvider config={humanCheckConfig()} nonce={nonce}>
              <AuthProvider>{children}</AuthProvider>
            </HumanCheckProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
