import type { Metadata } from "next";
import { APP_NAME } from "@/config";

/**
 * The landing page's metadata (P58, G-045): an absolute title (the layout's "%s · boqlet" template would name the
 * product twice), the description, and, when the app knows its public origin (`appUrl`), the canonical URL and the
 * Open Graph URL. The Open Graph image is `app/(marketing)/opengraph-image.tsx`, resolved against the same origin.
 */
export function landingMetadata({ title, description, base }: { title: string; description: string; base: URL | undefined }): Metadata {
  return {
    title: { absolute: title },
    description,
    ...(base ? { metadataBase: base, alternates: { canonical: "/" } } : {}),
    openGraph: { type: "website", siteName: APP_NAME, title, description, ...(base ? { url: "/" } : {}) },
  };
}
