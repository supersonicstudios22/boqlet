import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound, permanentRedirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { APP_NAME } from "@/config";
import { BlogPost } from "@/features/site/blog";
import { content } from "@/features/site/content";
import { postPaths } from "@/features/site/pages";
import { jsonLdText, postStructuredData, sitePath, siteMetadata } from "@/features/site/seo";
import { samePath, SiteShell, type SwitchPaths } from "@/features/site/site-shell";
import { siteLang } from "@/features/site/site-page";
import { SITE_LOCALES } from "@/i18n/config";
import { appUrl } from "@/lib/app-url";
import { NONCE_HEADER } from "@/lib/csp";

type Props = { params: Promise<{ lang: string; slug: string }> };

/** The post, or a 308 to the right slug when the URL names it by its key or another language's slug. */
async function postOf(params: Props["params"]) {
  const lang = await siteLang(params);
  const { slug } = await params;
  const found = content.find(lang, slug);
  if (!found) notFound();
  if ("redirect" in found) permanentRedirect(found.redirect);
  return { lang, post: found.post };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, post } = await postOf(params);
  return siteMetadata({
    base: appUrl(),
    lang,
    paths: postPaths(post),
    title: post.title,
    socialTitle: post.title,
    description: post.description,
    type: "article",
    publishedTime: post.date,
    modifiedTime: post.updated,
    tags: post.tags,
  });
}

/** `/{lang}/blog/{slug}`: a post from `content/blog/{lang}/{slug}.md`, with its BlogPosting and breadcrumb data. */
export default async function BlogPostRoute({ params }: Props) {
  const { lang, post } = await postOf(params);
  const t = await getTranslations("site.blog");
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  const translations = content.translations(post.key);
  // The switcher leads to the post's translation, or to the blog of a language that has none.
  const blog = samePath("/blog");
  const switchPaths = Object.fromEntries(SITE_LOCALES.map((l) => [l, translations[l] ? sitePath(l, `/blog/${translations[l]!.slug}`) : blog[l]])) as SwitchPaths;
  const data = postStructuredData({
    base: appUrl(),
    lang,
    path: sitePath(lang, `/blog/${post.slug}`),
    title: post.title,
    description: post.description,
    date: post.date,
    updated: post.updated,
    tags: post.tags,
    crumbs: { home: APP_NAME, blog: t("label") },
  });
  return (
    <SiteShell lang={lang} section="blog" switchPaths={switchPaths}>
      <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />
      <BlogPost lang={lang} post={post} translations={translations} />
    </SiteShell>
  );
}
