import type { Metadata, MetadataRoute } from "next";
import { APP_NAME } from "@/config";

/**
 * The paths a search engine may crawl: the landing page (`/$`: only `/` itself), its shared image, the icons, the
 * legal pages and the assets that draw them. Everything else is the signed-in app, sign-in flows or bearer links
 * (share links, invitations), which never belong in search results.
 */
export const CRAWLABLE = ["/$", "/opengraph-image", "/icon.svg", "/apple-icon.png", "/privacy", "/terms", "/_next/static/"] as const;

/**
 * The landing page's metadata (P58, G-045): an absolute title (the layout's "%s · boqlet" template would name the
 * product twice), the description and keywords, an explicit index/follow, the Open Graph and Twitter cards and,
 * when the app knows its public origin (`appUrl`), the canonical URL and the Open Graph URL. The shared image is
 * `app/(marketing)/opengraph-image.tsx`, resolved against the same origin (X reads it too when there's no
 * `twitter:image`).
 */
export function landingMetadata({
  title,
  description,
  keywords = [],
  base,
}: {
  title: string;
  description: string;
  keywords?: string[];
  base: URL | undefined;
}): Metadata {
  return {
    title: { absolute: title },
    description,
    applicationName: APP_NAME,
    ...(keywords.length ? { keywords } : {}),
    robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
    ...(base ? { metadataBase: base, alternates: { canonical: "/" } } : {}),
    openGraph: {
      type: "website",
      siteName: APP_NAME,
      title,
      description,
      ...(base ? { url: "/" } : {}),
    },
    twitter: { card: "summary_large_image", title, description },
  };
}

/** Splits the translated keyword list ("IFC, BIM, …") into its terms. */
export function keywordList(text: string): string[] {
  return text
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

/**
 * The landing page's structured data (schema.org JSON-LD): the web site, the organisation behind it and the web
 * application itself, so search engines can name and describe the product. URLs only when the origin is known.
 */
export function landingStructuredData({ description, category, base }: { description: string; category: string; base: URL | undefined }) {
  const at = (path: string) => (base ? new URL(path, base).href : undefined);
  const home = at("/");
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", name: APP_NAME, description, ...(home ? { "@id": `${home}#website`, url: home } : {}) },
      { "@type": "Organization", name: APP_NAME, ...(home ? { "@id": `${home}#organization`, url: home, logo: at("/apple-icon.png") } : {}) },
      {
        "@type": "WebApplication",
        name: APP_NAME,
        description,
        applicationCategory: "BusinessApplication",
        applicationSubCategory: category,
        operatingSystem: "Web browser",
        ...(home ? { url: home, publisher: { "@id": `${home}#organization` } } : {}),
      },
    ],
  };
}

/** JSON for an inline `<script type="application/ld+json">`: `<` escaped, so no text in it can close the script. */
export function jsonLdText(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/** robots.txt: only the public pages are crawled (`CRAWLABLE`), and the sitemap is named when the origin is known. */
export function robotsFile(base: URL | undefined): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: [...CRAWLABLE], disallow: "/" },
    ...(base ? { sitemap: new URL("/sitemap.xml", base).href } : {}),
  };
}

/** sitemap.xml: the landing page, on the app's public origin (none when the origin isn't configured). */
export function sitemapFile(base: URL | undefined): MetadataRoute.Sitemap {
  return base ? [{ url: base.href, changeFrequency: "monthly", priority: 1 }] : [];
}
