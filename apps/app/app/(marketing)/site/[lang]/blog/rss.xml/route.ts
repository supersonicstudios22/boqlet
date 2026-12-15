import { getTranslations } from "next-intl/server";
import { APP_NAME } from "@/config";
import { content } from "@/features/site/content";
import { rssFeed, sitePath } from "@/features/site/seo";
import { isSiteLocale } from "@/i18n/config";
import { appUrl } from "@/lib/app-url";

/** `/{lang}/blog/rss.xml`: the language's own posts as RSS 2.0, newest first. */
export async function GET(_request: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isSiteLocale(lang)) return new Response(null, { status: 404 });
  const t = await getTranslations({ locale: lang, namespace: "site.blog" });
  const xml = rssFeed({
    base: appUrl(),
    lang,
    title: t("rssTitle", { appName: APP_NAME }),
    description: t("description"),
    items: content.posts(lang).map((p) => ({ title: p.title, description: p.description, path: sitePath(lang, `/blog/${p.slug}`), date: p.date, tags: p.tags })),
  });
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
