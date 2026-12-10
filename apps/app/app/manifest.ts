import type { MetadataRoute } from "next";
import { APP_NAME } from "@/config";

/**
 * The web app manifest (/manifest.webmanifest): the name and the app icons, rendered from
 * docs/brand/logo/app-icon-purple.svg by scripts/logo-icons.mjs (icon2.png 192 px, icon3.png 512 px). Colours are
 * the light theme's tokens (app/globals.css: --brand, --paper).
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_NAME,
    start_url: "/",
    display: "standalone",
    theme_color: "#6d3ce0",
    background_color: "#f2ede3",
    icons: [
      { src: "/icon2.png", sizes: "192x192", type: "image/png" },
      { src: "/icon3.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
