import type { MetadataRoute } from "next";
import { robotsFile } from "@/features/landing/landing-metadata";
import { appUrl } from "@/lib/app-url";

// The origin (`BOQLET_APP_URL`) is read at run time, not baked in at build.
export const dynamic = "force-dynamic";

/** robots.txt: search engines crawl the public landing and legal pages only (landing-metadata.ts `CRAWLABLE`). */
export default function robots(): MetadataRoute.Robots {
  return robotsFile(appUrl());
}
