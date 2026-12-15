import { describe, expect, it } from "vitest";
import { canonicalLang, jsonLdText, landingStructuredData, languageAlternates, postStructuredData, robotsFile, rssFeed, siteMetadata, sitePath, siteSitemap } from "./seo";

const base = new URL("https://booqlet.com");

describe("the site's search-engine side", () => {
  it("names every language's URL, Serbian as sr-Latn, and English as x-default", () => {
    expect(sitePath("de", "/")).toBe("/de");
    expect(sitePath("de", "/pricing")).toBe("/de/pricing");
    expect(languageAlternates({ en: "/en/pricing", sr: "/sr/pricing" }, base)).toEqual({
      en: "https://booqlet.com/en/pricing",
      "sr-Latn": "https://booqlet.com/sr/pricing",
      "x-default": "https://booqlet.com/en/pricing",
    });
  });

  it("a page's canonical URL is its own, or English's in a language it isn't written in", () => {
    const paths = { en: "/en/terms", de: "/de/terms" };
    const de = siteMetadata({ base, lang: "de", paths, title: "AGB", socialTitle: "AGB", description: "d" });
    expect(de.alternates?.canonical).toBe("https://booqlet.com/de/terms");
    expect(de.alternates?.languages).toMatchObject({ en: "https://booqlet.com/en/terms", de: "https://booqlet.com/de/terms", "x-default": "https://booqlet.com/en/terms" });
    expect(de.openGraph).toMatchObject({ url: "https://booqlet.com/de/terms", title: "AGB", images: [{ url: "/de/og-image.png" }] });
    const it_ = siteMetadata({ base, lang: "it", paths, title: "Terms", socialTitle: "Terms", description: "d" });
    expect(it_.alternates?.canonical).toBe("https://booqlet.com/en/terms");
    expect(canonicalLang("it", ["de"])).toBe("de");
    expect(siteMetadata({ base: undefined, lang: "en", paths, title: "T", socialTitle: "T", description: "d" }).alternates).toBeUndefined();
  });

  it("lists every language's URL in the sitemap with its alternates", () => {
    const map = siteSitemap(base, [
      { paths: { en: "/en", de: "/de" }, priority: 1 },
      { paths: { en: "/en/blog/a", hr: "/hr/blog/b" }, lastModified: "2026-12-15" },
    ]);
    expect(map.map((e) => e.url)).toEqual(["https://booqlet.com/en", "https://booqlet.com/de", "https://booqlet.com/en/blog/a", "https://booqlet.com/hr/blog/b"]);
    expect(map[3]).toEqual({
      url: "https://booqlet.com/hr/blog/b",
      lastModified: "2026-12-15",
      alternates: { languages: { en: "https://booqlet.com/en/blog/a", hr: "https://booqlet.com/hr/blog/b" } },
    });
    expect(siteSitemap(undefined, [{ paths: { en: "/en" } }])).toEqual([]);
  });

  it("lets search engines crawl the site in every language and nothing else", () => {
    const robots = robotsFile(base);
    expect(robots.sitemap).toBe("https://booqlet.com/sitemap.xml");
    const rules = robots.rules as { allow: string[]; disallow: string };
    expect(rules.allow).toEqual(expect.arrayContaining(["/en$", "/en/", "/fr/", "/_next/static/"]));
    expect(rules.disallow).toBe("/");
  });

  it("writes a language's feed as RSS, escaped", () => {
    const xml = rssFeed({ base, lang: "sr", title: "Blog", description: "A & B", items: [{ title: "<Walls>", description: "x", path: "/sr/blog/a", date: "2026-12-15", tags: ["ifc"] }] });
    expect(xml).toContain("<language>sr-Latn</language>");
    expect(xml).toContain("<title>&lt;Walls&gt;</title>");
    expect(xml).toContain("<link>https://booqlet.com/sr/blog/a</link>");
    expect(xml).toContain("<pubDate>Tue, 15 Dec 2026 00:00:00 GMT</pubDate>");
    expect(xml).toContain("<description>A &amp; B</description>");
  });

  it("describes the product with its offers, and a post with its breadcrumb", () => {
    const data = landingStructuredData({ lang: "de", description: "d", category: "c", base, offers: [{ name: "Studio", amount: 199, currency: "EUR", period: "month" }] });
    const app = data["@graph"][2] as Record<string, unknown>;
    expect(app).toMatchObject({ "@type": "SoftwareApplication", url: "https://booqlet.com/de", offers: [{ "@type": "Offer", price: 199, priceCurrency: "EUR" }] });
    const post = postStructuredData({ base, lang: "en", path: "/en/blog/a", title: "A", description: "d", date: "2026-12-01", updated: "2026-12-15", tags: ["ifc"], crumbs: { home: "boqlet", blog: "Blog" } });
    expect(post["@graph"][0]).toMatchObject({ "@type": "BlogPosting", headline: "A", datePublished: "2026-12-01", dateModified: "2026-12-15", url: "https://booqlet.com/en/blog/a" });
    expect(post["@graph"][1]).toMatchObject({ "@type": "BreadcrumbList", itemListElement: [{ item: "https://booqlet.com/en" }, { item: "https://booqlet.com/en/blog" }, { position: 3, name: "A" }] });
    expect(jsonLdText({ a: "</script>" })).not.toContain("</script>");
  });
});
