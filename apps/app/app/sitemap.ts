import type { MetadataRoute } from "next";
import { sitemapFile } from "@/features/landing/landing-metadata";
import { appUrl } from "@/lib/app-url";

// The origin (`BOQLET_APP_URL`) is read at run time, not baked in at build.
export const dynamic = "force-dynamic";

/** sitemap.xml: the landing page on the app's public origin. */
export default function sitemap(): MetadataRoute.Sitemap {
  return sitemapFile(appUrl());
}
