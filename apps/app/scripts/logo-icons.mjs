// Renders the app's icons from the brand artwork (docs/brand/logo/README.md) in headless Chromium:
//   app/icon.svg              favicon.svg, as it is
//   app/icon1.png             32 × 32   from app-icon-purple.svg
//   app/icon2.png             192 × 192 (PWA, manifest.ts)
//   app/icon3.png             512 × 512 (PWA, manifest.ts)
//   app/apple-icon.png        180 × 180
// Run after a change to the artwork: `node apps/app/scripts/logo-icons.mjs` (needs `npx playwright install chromium`).
import { copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const brand = join(app, "..", "..", "docs", "brand", "logo");

copyFileSync(join(brand, "favicon.svg"), join(app, "app", "icon.svg"));

const svg = readFileSync(join(brand, "app-icon-purple.svg"), "utf8");
const targets = [
  ["icon1.png", 32],
  ["icon2.png", 192],
  ["icon3.png", 512],
  ["apple-icon.png", 180],
];

const browser = await chromium.launch();
try {
  for (const [name, px] of targets) {
    const page = await browser.newPage({ viewport: { width: px, height: px }, deviceScaleFactor: 1 });
    await page.setContent(
      `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${px}px;height:${px}px}</style>${svg}`,
    );
    await page.locator("svg").screenshot({ path: join(app, "app", name), omitBackground: true });
    await page.close();
    console.log(`app/${name} ${px}×${px}`);
  }
} finally {
  await browser.close();
}
