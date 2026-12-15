import type { MetadataRoute } from "next";
import { sitemapPages } from "@/features/site/pages";
import { siteSitemap } from "@/features/site/seo";
import { appUrl } from "@/lib/app-url";

// The origin (`BOQLET_APP_URL`) is read at run time, not baked in at build.
export const dynamic = "force-dynamic";

/** sitemap.xml: every page and post of the public site in each language it is written in, with its hreflang alternates. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return siteSitemap(appUrl(), await sitemapPages());
}
