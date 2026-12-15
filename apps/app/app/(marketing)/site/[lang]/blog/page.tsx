import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { BlogIndex } from "@/features/site/blog";
import { content } from "@/features/site/content";
import { pagePaths } from "@/features/site/pages";
import { siteMetadata } from "@/features/site/seo";
import { samePath, SiteShell } from "@/features/site/site-shell";
import { siteLang } from "@/features/site/site-page";
import { APP_NAME } from "@/config";
import { appUrl } from "@/lib/app-url";

type Props = { params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const lang = await siteLang(params);
  const t = await getTranslations("site.blog");
  const meta = siteMetadata({ base: appUrl(), lang, paths: await pagePaths("blog"), title: t("metaTitle"), socialTitle: t("metaTitle"), description: t("description") });
  return { ...meta, alternates: { ...meta.alternates, types: { "application/rss+xml": [{ url: `/${lang}/blog/rss.xml`, title: t("rssTitle", { appName: APP_NAME }) }] } } };
}

/** `/{lang}/blog`: the posts in `content/blog/{lang}/` (and English ones while the language has fewer than three). */
export default async function BlogRoute({ params }: Props) {
  const lang = await siteLang(params);
  return (
    <SiteShell lang={lang} section="blog" switchPaths={samePath("/blog")}>
      <BlogIndex lang={lang} entries={content.index(lang)} />
    </SiteShell>
  );
}
