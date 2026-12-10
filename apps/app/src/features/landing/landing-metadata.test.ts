import { describe, expect, it } from "vitest";
import { jsonLdText, keywordList, landingMetadata, landingStructuredData, robotsFile, sitemapFile } from "./landing-metadata";

/** P58 (G-045): the landing page's metadata, structured data, robots.txt and sitemap, from the app's public origin. */
describe("landing metadata", () => {
  const text = { title: "boqlet: bills of quantities", description: "Drop in a model." };
  const base = new URL("https://booqlet.com");

  it("has the canonical URL and the Open Graph URL on the app's origin", () => {
    const meta = landingMetadata({ ...text, base });
    expect(String(meta.metadataBase)).toBe("https://booqlet.com/");
    expect(meta.alternates?.canonical).toBe("/");
    expect(meta.openGraph).toMatchObject({ type: "website", siteName: "boqlet", title: text.title, description: text.description, url: "/" });
    expect(meta.title).toEqual({ absolute: text.title });
  });

  it("is indexed, has keywords and a large Twitter card", () => {
    const meta = landingMetadata({ ...text, keywords: ["IFC", "BoQ"], base });
    expect(meta.robots).toMatchObject({ index: true, follow: true });
    expect(meta.keywords).toEqual(["IFC", "BoQ"]);
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", title: text.title, description: text.description });
  });

  it("names no URL when the origin isn't configured", () => {
    const meta = landingMetadata({ ...text, base: undefined });
    expect(meta.metadataBase).toBeUndefined();
    expect(meta.alternates).toBeUndefined();
    expect(meta.openGraph).not.toHaveProperty("url");
  });

  it("splits the translated keywords", () => {
    expect(keywordList(" IFC, BIM ,, bill of quantities ")).toEqual(["IFC", "BIM", "bill of quantities"]);
  });
});

describe("landing structured data", () => {
  it("describes the site, the organisation and the web application on the origin", () => {
    const data = landingStructuredData({ description: "Drop in a model.", category: "Quantity takeoff", base: new URL("https://booqlet.com") });
    const [site, org, app] = data["@graph"];
    expect(site).toMatchObject({ "@type": "WebSite", name: "boqlet", url: "https://booqlet.com/" });
    expect(org).toMatchObject({ "@type": "Organization", logo: "https://booqlet.com/apple-icon.png" });
    expect(app).toMatchObject({ "@type": "WebApplication", applicationCategory: "BusinessApplication", applicationSubCategory: "Quantity takeoff", url: "https://booqlet.com/" });
  });

  it("names no URL without an origin, and its JSON can't close the script", () => {
    const data = landingStructuredData({ description: "</script><b>", category: "x", base: undefined });
    expect(JSON.stringify(data)).not.toContain("https://booqlet");
    expect(jsonLdText(data)).not.toContain("</script>");
    expect(JSON.parse(jsonLdText(data))).toEqual(data);
  });
});

describe("robots.txt and sitemap", () => {
  it("crawls only the public pages and names the sitemap", () => {
    const robots = robotsFile(new URL("https://booqlet.com"));
    expect(robots.rules).toMatchObject({ userAgent: "*", disallow: "/" });
    expect((robots.rules as { allow: string[] }).allow).toEqual(expect.arrayContaining(["/$", "/opengraph-image", "/privacy", "/terms"]));
    expect(robots.sitemap).toBe("https://booqlet.com/sitemap.xml");
    expect(sitemapFile(new URL("https://booqlet.com"))).toEqual([{ url: "https://booqlet.com/", changeFrequency: "monthly", priority: 1 }]);
  });

  it("names no sitemap without an origin", () => {
    expect(robotsFile(undefined)).not.toHaveProperty("sitemap");
    expect(sitemapFile(undefined)).toEqual([]);
  });
});
