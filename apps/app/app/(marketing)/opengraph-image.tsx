import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import { APP_NAME } from "@/config";
import { LOGO_B, LOGO_LET, LOGO_O, LOGO_Q, LOGO_VIEW_BOX } from "@/components/shell/logo";

/** The landing page's shared image (P58, G-045): the wordmark, the page's title and description, on the paper. */
export const alt = APP_NAME;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// An image can't read CSS variables: the light theme's token values from app/globals.css (--paper, --ink,
// --brand, --muted-foreground).
const PAPER = "#f2ede3";
const INK = "#151515";
const BRAND = "#6d3ce0";
const MUTED = "#625e59";

export default async function Image() {
  const t = await getTranslations("landing.meta");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", gap: 40, padding: 96, background: PAPER, color: INK }}>
        <svg viewBox={LOGO_VIEW_BOX} width={480} height={127}>
          <g fill={BRAND}>
            <path d={LOGO_B} />
            <path d={LOGO_O} />
            <path d={LOGO_Q} />
          </g>
          <g fill={INK}>
            {LOGO_LET.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        </svg>
        <div style={{ display: "flex", fontSize: 52, fontWeight: 700, lineHeight: 1.15 }}>{t("title", { appName: APP_NAME })}</div>
        <div style={{ display: "flex", fontSize: 30, lineHeight: 1.4, color: MUTED }}>{t("description")}</div>
      </div>
    ),
    size,
  );
}
