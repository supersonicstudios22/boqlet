import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";
import { APP_NAME } from "@/config";
import glyphs from "@/components/shell/logo-glyphs.json";

/**
 * The landing page's shared image (P58, G-045), the card a link to booqlet.com shows in chats and on social sites:
 * the wordmark, the hero's headline and the page's description on the paper, and a purple dimension line under the
 * headline (the brand's "you are here"). No glyph outside the bundled font (an arrow would be fetched at run time).
 */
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
  const t = await getTranslations("landing");
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 88px",
          background: PAPER,
          color: INK,
          borderLeft: `16px solid ${BRAND}`,
        }}
      >
        {/* The still wordmark (docs/brand/logo/wordmark-light.svg), from the same outlines as the app's Logo. */}
        <svg viewBox="25 -730 3510 910" width={347} height={90}>
          <g fill={BRAND}>
            <path d={glyphs.o} />
            <rect x={glyphs.bStem.x} y={glyphs.bStem.y} width={glyphs.bStem.w} height={glyphs.bStem.h} />
            <path d={glyphs.o} transform={`translate(${glyphs.cells.o} 0)`} />
            <g transform={`translate(${glyphs.cells.q} 0)`}>
              <path d={glyphs.o} />
              <rect x={glyphs.qStem.x} y={glyphs.qStem.y} width={glyphs.qStem.w} height={glyphs.qStem.h} />
            </g>
          </g>
          <g fill={INK}>
            <path d={glyphs.l} transform={`translate(${glyphs.cells.l} 0)`} />
            <path d={glyphs.e} transform={`translate(${glyphs.cells.e} 0)`} />
            <path d={glyphs.t} transform={`translate(${glyphs.cells.t} 0)`} />
          </g>
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 76, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>{t("hero.title")}</div>
          <div style={{ display: "flex", alignItems: "center", width: 520 }}>
            <div style={{ display: "flex", width: 2, height: 20, background: BRAND }} />
            <div style={{ display: "flex", flex: 1, height: 3, background: BRAND }} />
            <div style={{ display: "flex", width: 2, height: 20, background: BRAND }} />
          </div>
          <div style={{ display: "flex", fontSize: 30, lineHeight: 1.4, color: MUTED, maxWidth: 960 }}>{t("meta.description")}</div>
        </div>
      </div>
    ),
    size,
  );
}
