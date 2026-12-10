import { describe, expect, it } from "vitest";
import { boqFormatter } from "./boq-format";
import { decimalText, parseNumber, typedDecimal } from "./parse-number";

/** TF-021 (F15 §6, §11, P35): BoQ values in the org's number and date format and the project's locale. */

const NNBSP = " ";
const at = new Date(2026, 10, 21, 14, 5);

describe("boqFormatter", () => {
  it("uses the org's separators", () => {
    const f = boqFormatter("en", { numberFormat: { decimal: ",", thousands: "." } });
    expect(f.number(12450.75, { maximumFractionDigits: 3 })).toBe("12.450,75");
    expect(f.number(-3800, { maximumFractionDigits: 3 })).toBe("-3.800");
    expect(boqFormatter("en", { numberFormat: { decimal: ".", thousands: "'" } }).number(1234567.5)).toBe("1'234'567.5");
    expect(boqFormatter("en", { numberFormat: { decimal: ".", thousands: "" } }).number(12450.75)).toBe("12450.75");
  });

  it("defaults to a narrow no-break space and the locale's decimal mark (the project's locale over the UI's)", () => {
    expect(boqFormatter("en", {}).number(12450.75)).toBe(`12${NNBSP}450.75`);
    expect(boqFormatter("en", { locale: "de" }).number(12450.75)).toBe(`12${NNBSP}450,75`);
    expect(boqFormatter("en", { locale: "sr-Latn" }).number(3800)).toBe(`3${NNBSP}800`);
    // An unusable locale falls back to the UI's.
    expect(boqFormatter("en", { locale: "not a locale!" }).number(1.5)).toBe("1.5");
  });

  it("keeps the options it is given (fraction digits, sign)", () => {
    const f = boqFormatter("en", { numberFormat: { decimal: ",", thousands: " " } });
    expect(f.number(1.23456, { maximumFractionDigits: 3 })).toBe("1,235");
    expect(f.number(2.5, { signDisplay: "exceptZero" })).toBe("+2,5");
  });

  it("writes dates in the org's pattern, with the time when asked", () => {
    const f = boqFormatter("en", { dateFormat: "dd.MM.yyyy" });
    expect(f.dateTime(at, { dateStyle: "medium" })).toBe("21.11.2026");
    expect(f.dateTime(at, { dateStyle: "medium", timeStyle: "short" })).toMatch(/^21\.11\.2026 2:05\sPM$/);
    expect(boqFormatter("en", { dateFormat: "yyyy-MM-dd" }).dateTime(at, { dateStyle: "short" })).toBe("2026-11-21");
    expect(boqFormatter("en", { dateFormat: "d/M/yy" }).dateTime(at, { dateStyle: "short" })).toBe("21/11/26");
  });

  it("without a date format, formats as the locale does", () => {
    expect(boqFormatter("en", {}).dateTime(at, { dateStyle: "medium" })).toBe("Nov 21, 2026");
  });
});

describe("TF-147: one way to show a BoQ quantity", () => {
  const f = boqFormatter("en", {});
  it("keeps up to six decimals, so a small quantity never reads as zero", () => {
    expect(f.quantity(0.000123)).toBe("0.000123");
    expect(f.quantity(123456789.123)).toBe(`123${NNBSP}456${NNBSP}789.123`);
    expect(f.quantity(0)).toBe("0");
  });
  it("marks a quantity below the shown precision instead of writing 0", () => {
    expect(f.quantity(0.0000004)).toBe("< 0.000001");
    expect(f.quantity(-0.0000004)).toBe("> -0.000001");
  });
});

describe("BUG-002: a typed number is read in the firm's format", () => {
  const en = { decimal: ".", thousands: "," } as const;
  const sr = { decimal: ",", thousands: "." } as const;
  const spaced = { decimal: ",", thousands: NNBSP } as const;

  it("takes the thousands mark only where it groups three digits, and the firm's decimal mark", () => {
    expect(parseNumber("1,234", en)).toBe(1234);
    expect(parseNumber("1,234,567.891", en)).toBe(1234567.891);
    expect(parseNumber("1.234", sr)).toBe(1234);
    expect(parseNumber("1.234,56", sr)).toBe(1234.56);
    expect(parseNumber("1.234", en)).toBe(1.234);
    expect(parseNumber("0,5", sr)).toBe(0.5);
    expect(parseNumber("-3,5", sr)).toBe(-3.5);
    expect(parseNumber("1'234.5", { decimal: ".", thousands: "'" })).toBe(1234.5);
    expect(parseNumber("1234567.5", { decimal: ".", thousands: "" })).toBe(1234567.5);
    expect(parseNumber("1234,5", sr)).toBe(1234.5);
  });

  it("takes spaces of any kind as a thousands mark, in every format", () => {
    expect(parseNumber(`12${NNBSP}450,75`, spaced)).toBe(12450.75);
    expect(parseNumber("12 450,75", spaced)).toBe(12450.75);
    expect(parseNumber("12\u00a0450.75", en)).toBe(12450.75);
  });

  it("refuses what the format can't mean, instead of guessing a thousand times more or less", () => {
    for (const text of ["12,5", "1,23,456", "0,123", "1.234,56", "1,234.5,6", "1.2.3", "12 5", "1,234 567", "abc", "1e5", "", ".", "+5", "1'234"]) expect(parseNumber(text, en), text).toBeUndefined();
    for (const text of ["12.5", "1,234.56", "1.23", "0.123", "1,2,3"]) expect(parseNumber(text, sr), text).toBeUndefined();
    for (const text of ["12.5", "1.234", "1 23,5"]) expect(parseNumber(text, spaced), text).toBeUndefined();
    expect(parseNumber("9".repeat(400), en)).toBeUndefined();
  });

  it("the formatter reads what it writes, with the firm's marks or the locale's", () => {
    const f = boqFormatter("en", { numberFormat: sr });
    expect(f.parse(f.quantity(12450.75))).toBe(12450.75);
    expect(f.parse("1.234")).toBe(1234);
    expect(f.plain(12450.75)).toBe("12450,75");
    expect(f.parse(f.plain(0.000123))).toBe(0.000123);
    const de = boqFormatter("en", { locale: "de" });
    expect(de.parse(de.quantity(12450.75))).toBe(12450.75);
    expect(de.parse("12,5")).toBe(12.5);
    expect(de.parse("12.5")).toBeUndefined();
    expect(boqFormatter("en", {}).parse("12.5")).toBe(12.5);
  });
});

describe("BUG-110: a typed rate is sent as the API's plain number", () => {
  const point = { decimal: ".", thousands: "," } as const;
  const comma = { decimal: ",", thousands: "." } as const;
  it("reads the firm's format, keeping every digit", () => {
    expect(decimalText("1,250", point)).toBe("1250");
    expect(decimalText("1.250", comma)).toBe("1250");
    expect(decimalText("1.250,5", comma)).toBe("1250.5");
    expect(decimalText("12,5", comma)).toBe("12.5");
    expect(decimalText("0012.3456", point)).toBe("12.3456");
    expect(decimalText("12345678901234567.8912", point)).toBe("12345678901234567.8912");
    expect(decimalText(",5", comma)).toBe("0.5");
  });
  it("refuses what isn't a number in the firm's format, and negatives", () => {
    for (const wrong of ["12,5", "1,25", "abc", "-3", "1.2.3"]) expect(decimalText(wrong, point), wrong).toBeUndefined();
  });
  it("shows the API's number in the firm's format", () => {
    expect(typedDecimal("1250.50", comma)).toBe("1250,50");
    expect(decimalText(typedDecimal("1250.50", comma), comma)).toBe("1250.50");
  });
});
