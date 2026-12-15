import { DEFAULT_SITE_LOCALE, SITE_LOCALES, type SiteLocale } from "@/i18n/config";
import { readinessCheckEnabled } from "@/features/readiness/config";
import { content, LEGAL_DOCS, type LegalDoc, type Post } from "./content";
import { legalTextsLive } from "./placeholders";
import { sitePath, type SitemapPage } from "./seo";

/**
 * Which languages each site page is written in (seo.ts: canonical, hreflang, the sitemap). The landing page is
 * written in a language when its `landing` messages are; pricing, contact, the IFC check and the blog's index when
 * its `site` messages are (the blog's index also needs a post of its own); a legal text and a post when its file is.
 */

const files = new Map<string, Promise<boolean>>();

/** Whether `messages/{lang}/{ns}.json` exists (a language without it reads English there). */
export function hasMessages(lang: SiteLocale, ns: "landing" | "site"): Promise<boolean> {
  const id = `${lang}/${ns}`;
  let found = files.get(id);
  if (!found) {
    found = import(`../../../messages/${lang}/${ns}.json`).then(
      () => true,
      () => false,
    );
    // A development server sees a file a translator adds without a restart.
    if (process.env.NODE_ENV === "production") files.set(id, found);
  }
  return found;
}

async function languagesWith(ns: "landing" | "site"): Promise<SiteLocale[]> {
  const found = await Promise.all(SITE_LOCALES.map(async (l) => (l === DEFAULT_SITE_LOCALE || (await hasMessages(l, ns)) ? l : null)));
  return found.filter((l): l is SiteLocale => l !== null);
}

const pathsOf = (languages: SiteLocale[], path: string) => Object.fromEntries(languages.map((l) => [l, sitePath(l, path)])) as Partial<Record<SiteLocale, string>>;

export type SitePageId = "landing" | "pricing" | "contact" | "ifc-check" | "blog" | LegalDoc;

/** A page's path in each language it is written in. */
export async function pagePaths(page: SitePageId): Promise<Partial<Record<SiteLocale, string>>> {
  if (page === "landing") return pathsOf(await languagesWith("landing"), "/");
  if (page === "pricing" || page === "contact" || page === "ifc-check") return pathsOf(await languagesWith("site"), `/${page}`);
  if (page === "blog") {
    const languages = (await languagesWith("site")).filter((l) => l === DEFAULT_SITE_LOCALE || content.posts(l).length > 0);
    return pathsOf(languages, "/blog");
  }
  return pathsOf(content.legalLanguages(page), `/${page}`);
}

/** A post's path in each language it is written in. */
export function postPaths(post: Post): Partial<Record<SiteLocale, string>> {
  return Object.fromEntries(Object.entries(content.translations(post.key)).map(([l, p]) => [l, sitePath(l as SiteLocale, `/blog/${p!.slug}`)]));
}

/** Every page and post of the site, for sitemap.xml. */
export async function sitemapPages(): Promise<SitemapPage[]> {
  const posts = content.allPosts();
  const newest = (lang?: SiteLocale) => posts.filter((p) => !lang || p.lang === lang).reduce<string | undefined>((max, p) => (!max || p.updated > max ? p.updated : max), undefined);
  const pages: SitemapPage[] = [
    { paths: await pagePaths("landing"), changeFrequency: "monthly", priority: 1 },
    { paths: await pagePaths("pricing"), changeFrequency: "monthly", priority: 0.9 },
    { paths: await pagePaths("contact"), changeFrequency: "yearly", priority: 0.5 },
    // The IFC readiness check only while it is switched on (`BOQLET_READINESS_CHECK`); otherwise its page is not found.
    ...(readinessCheckEnabled() ? [{ paths: await pagePaths("ifc-check"), changeFrequency: "monthly" as const, priority: 0.8 }] : []),
    { paths: await pagePaths("blog"), lastModified: newest(), changeFrequency: "weekly", priority: 0.7 },
  ];
  // The legal texts only once they are live (`BOQLET_LEGAL_TEXTS`); until then their pages say they are being prepared.
  for (const doc of legalTextsLive() ? LEGAL_DOCS : []) {
    const paths = await pagePaths(doc);
    if (!Object.keys(paths).length) continue;
    const updated = content.legal(DEFAULT_SITE_LOCALE, doc)?.updated;
    pages.push({ paths, ...(updated ? { lastModified: updated } : {}), changeFrequency: "yearly", priority: 0.3 });
  }
  const keys = new Set<string>();
  for (const post of posts) {
    if (keys.has(post.key)) continue;
    keys.add(post.key);
    const versions = Object.values(content.translations(post.key));
    const lastModified = versions.reduce((max, p) => (p!.updated > max ? p!.updated : max), post.updated);
    pages.push({ paths: postPaths(post), lastModified, changeFrequency: "monthly", priority: 0.6 });
  }
  return pages;
}
