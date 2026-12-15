import type { Metadata, MetadataRoute } from "next";
import { APP_NAME } from "@/config";
import { DEFAULT_SITE_LOCALE, FORMAT_LOCALE, SITE_LOCALES, type SiteLocale } from "@/i18n/config";

/**
 * The public site's search-engine side (pure: tested without a server). Every page lives at `/{lang}{path}` for each
 * language it is written in; those URLs name each other (hreflang) with English as `x-default`. A language a page
 * isn't written in still answers (in English, with the page's chrome translated), but its canonical URL is the
 * English page, and it is neither named in hreflang nor listed in the sitemap: one text, one indexed URL.
 */

/** The page's URL path in a language (`/de/pricing`; the landing page is `/de`). */
export const sitePath = (lang: SiteLocale, path: string) => `/${lang}${path === "/" ? "" : path}`;

/** The hreflang code of a site language: Serbian is written in Latin script (`sr-Latn`). */
export const hreflang = (lang: SiteLocale) => FORMAT_LOCALE[lang] ?? lang;

/** The language whose page is canonical for `lang`: itself when the page is written in it, else English. */
export const canonicalLang = (lang: SiteLocale, languages: readonly SiteLocale[]) =>
  languages.includes(lang) ? lang : languages.includes(DEFAULT_SITE_LOCALE) ? DEFAULT_SITE_LOCALE : (languages[0] ?? DEFAULT_SITE_LOCALE);

/** hreflang alternates: each language's URL, and `x-default` (English when the page has it). */
export function languageAlternates(paths: Partial<Record<SiteLocale, string>>, base: URL): Record<string, string> {
  const out: Record<string, string> = {};
  for (const lang of SITE_LOCALES) {
    const path = paths[lang];
    if (path) out[hreflang(lang)] = new URL(path, base).href;
  }
  const fallback = paths[DEFAULT_SITE_LOCALE] ?? Object.values(paths)[0];
  if (fallback) out["x-default"] = new URL(fallback, base).href;
  return out;
}

export type PageMeta = {
  base: URL | undefined;
  lang: SiteLocale;
  /** The page's path in each language it is written in (a blog post's slug differs by language). */
  paths: Partial<Record<SiteLocale, string>>;
  /** The page's title, as Metadata takes it (`{ absolute }` for the landing page, a plain one for the rest). */
  title: Metadata["title"];
  /** The title for social cards: the page's own words. */
  socialTitle: string;
  description: string;
  type?: "website" | "article";
  publishedTime?: string;
  modifiedTime?: string;
  tags?: string[];
};

/** A site page's metadata: canonical URL, hreflang, Open Graph and Twitter cards, the shared image in its language. */
export function siteMetadata({ base, lang, paths, title, socialTitle, description, type = "website", publishedTime, modifiedTime, tags }: PageMeta): Metadata {
  const languages = SITE_LOCALES.filter((l) => paths[l]);
  const canonical = paths[canonicalLang(lang, languages)] ?? sitePath(lang, "/");
  const image = `/${lang}/og-image.png`;
  return {
    title,
    description,
    applicationName: APP_NAME,
    robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
    ...(base ? { metadataBase: base, alternates: { canonical: new URL(canonical, base).href, languages: languageAlternates(paths, base) } } : {}),
    openGraph: {
      type,
      siteName: APP_NAME,
      title: socialTitle,
      description,
      ...(base ? { url: new URL(canonical, base).href } : {}),
      images: [{ url: image, width: 1200, height: 630, alt: socialTitle }],
      ...(type === "article" ? { publishedTime, modifiedTime, tags } : {}),
    },
    twitter: { card: "summary_large_image", title: socialTitle, description, images: [image] },
  };
}

export type SitemapPage = {
  /** The page's path in each language it is written in. */
  paths: Partial<Record<SiteLocale, string>>;
  lastModified?: string;
  changeFrequency?: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority?: number;
};

/** sitemap.xml: every language's URL of every page, each naming the others (hreflang). Empty without the origin. */
export function siteSitemap(base: URL | undefined, pages: SitemapPage[]): MetadataRoute.Sitemap {
  if (!base) return [];
  return pages.flatMap((page) => {
    const alternates = languageAlternates(page.paths, base);
    const { "x-default": _default, ...languages } = alternates;
    void _default;
    return SITE_LOCALES.flatMap((lang) => {
      const path = page.paths[lang];
      if (!path) return [];
      return [
        {
          url: new URL(path, base).href,
          ...(page.lastModified ? { lastModified: page.lastModified } : {}),
          ...(page.changeFrequency ? { changeFrequency: page.changeFrequency } : {}),
          ...(page.priority !== undefined ? { priority: page.priority } : {}),
          alternates: { languages },
        },
      ];
    });
  });
}

/** Text for XML: the five characters XML gives meaning escaped. */
export const xmlText = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

export type FeedItem = { title: string; description: string; path: string; date: string; tags?: string[] };

/** A language's blog as RSS 2.0, newest first, on the app's origin (relative links without one). */
export function rssFeed({ base, lang, title, description, items }: { base: URL | undefined; lang: SiteLocale; title: string; description: string; items: FeedItem[] }): string {
  const at = (path: string) => (base ? new URL(path, base).href : path);
  const self = at(`/${lang}/blog/rss.xml`);
  const date = (d: string) => new Date(`${d}T00:00:00Z`).toUTCString();
  const entries = items.map((item) =>
    [
      "    <item>",
      `      <title>${xmlText(item.title)}</title>`,
      `      <link>${xmlText(at(item.path))}</link>`,
      `      <guid isPermaLink="true">${xmlText(at(item.path))}</guid>`,
      `      <description>${xmlText(item.description)}</description>`,
      `      <pubDate>${date(item.date)}</pubDate>`,
      ...(item.tags ?? []).map((tag) => `      <category>${xmlText(tag)}</category>`),
      "    </item>",
    ].join("\n"),
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${xmlText(title)}</title>`,
    `    <link>${xmlText(at(`/${lang}/blog`))}</link>`,
    `    <description>${xmlText(description)}</description>`,
    `    <language>${hreflang(lang)}</language>`,
    `    <atom:link href="${xmlText(self)}" rel="self" type="application/rss+xml"/>`,
    ...(items[0] ? [`    <lastBuildDate>${date(items[0].date)}</lastBuildDate>`] : []),
    ...entries,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** JSON for an inline `<script type="application/ld+json">`: `<` escaped, so no text in it can close the script. */
export function jsonLdText(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export type OfferPlan = { name: string; amount: number; currency: string; period: "month" | "year" | "once" };

/**
 * The landing page's structured data (schema.org): the web site, the organisation behind it and the product as a
 * SoftwareApplication, with an offer per priced plan when the plans are known. URLs only when the origin is known.
 */
export function landingStructuredData({ lang, description, category, base, offers = [] }: { lang: SiteLocale; description: string; category: string; base: URL | undefined; offers?: OfferPlan[] }) {
  const at = (path: string) => (base ? new URL(path, base).href : undefined);
  const home = at(sitePath(lang, "/"));
  const root = at("/");
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: APP_NAME, description, inLanguage: hreflang(lang), ...(root ? { "@id": `${root}#website`, url: home } : {}) },
      { "@type": "Organization", name: APP_NAME, ...(root ? { "@id": `${root}#organization`, url: root, logo: at("/apple-icon.png") } : {}) },
      {
        "@type": "SoftwareApplication",
        name: APP_NAME,
        description,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: category,
        operatingSystem: "Web browser",
        inLanguage: hreflang(lang),
        ...(root ? { url: home, publisher: { "@id": `${root}#organization` } } : {}),
        ...(offers.length
          ? {
              offers: offers.map((o) => ({
                "@type": "Offer",
                name: o.name,
                price: o.amount,
                priceCurrency: o.currency,
                ...(o.period !== "once"
                  ? { priceSpecification: { "@type": "UnitPriceSpecification", price: o.amount, priceCurrency: o.currency, unitCode: o.period === "year" ? "ANN" : "MON" } }
                  : {}),
                ...(root ? { url: at(sitePath(lang, "/pricing")) } : {}),
              })),
            }
          : {}),
      },
    ],
  };
}

/** A blog post's structured data: the post (BlogPosting) and its breadcrumb (site, blog, post). */
export function postStructuredData({
  base,
  lang,
  path,
  title,
  description,
  date,
  updated,
  tags,
  crumbs,
}: {
  base: URL | undefined;
  lang: SiteLocale;
  path: string;
  title: string;
  description: string;
  date: string;
  updated: string;
  tags: string[];
  /** The breadcrumb's names: the site, the blog. */
  crumbs: { home: string; blog: string };
}) {
  const at = (p: string) => (base ? new URL(p, base).href : p);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        headline: title,
        description,
        datePublished: date,
        dateModified: updated,
        inLanguage: hreflang(lang),
        keywords: tags.join(", "),
        mainEntityOfPage: at(path),
        url: at(path),
        image: at(`/${lang}/og-image.png`),
        author: { "@type": "Organization", name: APP_NAME, ...(base ? { url: at("/") } : {}) },
        publisher: { "@type": "Organization", name: APP_NAME, ...(base ? { logo: { "@type": "ImageObject", url: at("/apple-icon.png") } } : {}) },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: crumbs.home, item: at(sitePath(lang, "/")) },
          { "@type": "ListItem", position: 2, name: crumbs.blog, item: at(sitePath(lang, "/blog")) },
          { "@type": "ListItem", position: 3, name: title, item: at(path) },
        ],
      },
    ],
  };
}

/** The paths a search engine may crawl: the site in every language, its images and icons, and the assets that draw them. */
export const CRAWLABLE = [...SITE_LOCALES.flatMap((l) => [`/${l}$`, `/${l}/`]), "/icon.svg", "/apple-icon.png", "/_next/static/"] as const;

/** robots.txt: the site is crawled, nothing else (the app, sign-in, share links), and the sitemap is named. */
export function robotsFile(base: URL | undefined): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: [...CRAWLABLE], disallow: "/" },
    ...(base ? { sitemap: new URL("/sitemap.xml", base).href } : {}),
  };
}

/** Splits a translated keyword list ("IFC, BIM, …") into its terms. */
export function keywordList(text: string): string[] {
  return text
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}
