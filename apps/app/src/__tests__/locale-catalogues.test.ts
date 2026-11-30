import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- a plain ES module script (scripts/check-locale.mjs), no type declarations
import { checkLocale } from "../../scripts/check-locale.mjs";
import { LOCALES } from "../i18n/config";

/**
 * Review D-08: every translated catalogue has English's keys, arguments, tags and select options
 * (`scripts/check-locale.mjs`). `en-XA` is generated from English and needs no check.
 */
const messages = path.resolve(__dirname, "../../messages");
const translated = LOCALES.filter((l) => l !== "en" && l !== "en-XA");

describe("translated message catalogues", () => {
  it("every UI locale has a folder of catalogues", () => {
    const folders = readdirSync(messages);
    for (const locale of translated) expect(folders).toContain(locale);
  });
  for (const locale of translated) {
    it(`${locale} matches English`, async () => {
      expect(await checkLocale(locale)).toEqual([]);
    });
  }
});
