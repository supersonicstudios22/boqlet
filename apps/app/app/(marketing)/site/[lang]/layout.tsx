import type { ReactNode } from "react";
import { AnalyticsScript } from "@/features/analytics/analytics-script";
import { siteLang } from "@/features/site/site-page";

/**
 * The public site in one language (`/{lang}/…`, rewritten here by proxy.ts): an unknown language is not found. Each
 * page draws the site's frame itself (`SiteShell`), because the language switcher needs the page's own URL in every
 * language (a blog post's slug differs by language). The web analytics tag (when the operator configured it) is
 * rendered here, so it is on the public site's pages only, never in the signed-in app.
 */
export default async function SiteLayout({ children, params }: { children: ReactNode; params: Promise<{ lang: string }> }) {
  await siteLang(params);
  return (
    <>
      {children}
      <AnalyticsScript />
    </>
  );
}
