// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enBoqs from "../../messages/en/boqs.json";
import enEngine from "../../messages/en/engine.json";
import enLibrary from "../../messages/en/library.json";
import enUnits from "../../messages/en/units.json";
import srBoqs from "../../messages/sr/boqs.json";
import srEngine from "../../messages/sr/engine.json";
import srLibrary from "../../messages/sr/library.json";
import srUnits from "../../messages/sr/units.json";
import { BoqFormatProvider, type BoqFormatSettings } from "./boq-format";
import { useEngineMessage, type EngineMessage, type RenderedMessage } from "./engine-message";

/**
 * Review G-011 (E-15, D281): every number in an engine message (the Log tab, a question, a warning) is in the firm's
 * number format, as the measured inputs beside it are, not in the reader's locale.
 */

const MESSAGES = {
  en: { engine: enEngine, boqs: enBoqs, library: enLibrary, units: enUnits },
  sr: { engine: srEngine, boqs: srBoqs, library: srLibrary, units: srUnits },
};

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Renders `m` with `useEngineMessage` in `lang` (the app's format locale) for a firm with `settings`. */
function shown(lang: "en" | "sr", settings: BoqFormatSettings, m: EngineMessage): RenderedMessage {
  let out: RenderedMessage | undefined;
  function Probe() {
    out = useEngineMessage()(m);
    return null;
  }
  const wrap = (children: ReactNode) => (
    <NextIntlClientProvider locale={lang === "sr" ? "sr-Latn" : "en"} messages={MESSAGES[lang]} timeZone="UTC" onError={() => {}}>
      <BoqFormatProvider settings={settings}>{children}</BoqFormatProvider>
    </NextIntlClientProvider>
  );
  const el = document.createElement("div");
  const root = createRoot(el);
  act(() => root.render(wrap(<Probe />)));
  act(() => root.unmount());
  return out!;
}

/** A firm with a decimal point and comma thousands. */
const POINT: BoqFormatSettings = { numberFormat: { decimal: ".", thousands: "," } };

const VOLUME_CONFLICT: EngineMessage = {
  code: "log.measure.volume_conflict",
  params: { name: "Zid 1", geometry: 0.057, reported: 0.055, difference: 0.047 },
  message: "FALLBACK",
};

describe("engine messages in the firm's number format (review G-011)", () => {
  it("writes a Serbian log entry with the firm's decimal point, not the locale's comma", () => {
    const m = shown("sr", POINT, VOLUME_CONFLICT);
    expect(m.source).toBe("key");
    expect(m.text).toContain("zapremina po geometriji 0.057 m³");
    expect(m.text).toContain("navedena 0.055 m³");
    expect(m.text).toMatch(/\(\+4\.7\s?%\)/);
    expect(m.text).not.toMatch(/0,05|4,7/);
  });

  it("writes an English log entry with a firm's comma decimal and point thousands", () => {
    const settings: BoqFormatSettings = { numberFormat: { decimal: ",", thousands: "." } };
    expect(shown("en", settings, VOLUME_CONFLICT).text).toBe("Zid 1: geometry volume 0,057 m³ vs reported 0,055 m³ (+4,7%). Using reported (join-aware).");
    // a thousands separator, and a plural's count, in the firm's format too
    const line = shown("en", settings, { code: "log.quantity.line", params: { description: "Brick walls", quantity: 12345.6, unit: "m3", elements: 1200 }, message: "FALLBACK" });
    expect(line.text).toBe("Line “Brick walls”: 12.345,6 m³ from 1.200 elements");
  });

  it("formats a question's numbers in the firm's format", () => {
    const q = shown("sr", POINT, {
      code: "question.stale_override",
      params: { lineKey: "walls|brick", description: "Brick wall", unit: "m2", atEdit: 1512.5, now: 1600.25, edited: 1520 },
      message: "FALLBACK",
    });
    expect(q.source).toBe("key");
    expect(q.text).toContain("1,512.5");
    expect(q.text).toContain("1,600.25");
    expect(q.text).not.toMatch(/1\.512,5|1\.600,25/);
  });
});
