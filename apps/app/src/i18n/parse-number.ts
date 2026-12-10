/**
 * A number as a person types it, read in the firm's number format (BUG-002, review A-30): the counterpart of
 * `boqFormatter().number`. One reader for every field that takes a typed BoQ number (both sheets' quantity cell, the
 * manual line, a number answer), so a thousands mark is never taken for a decimal mark (a silent ÷1000 or ×1000).
 */
export interface NumberMarks {
  decimal: "." | ",";
  /** "" for none; a space of any kind stands for every kind of space. */
  thousands: string;
}

/**
 * Why a typed number is refused: not a number in the firm's format, below zero where only zero or more is allowed, or
 * at or over the largest quantity a line holds ({@link QUANTITY_LIMIT}).
 */
export type NumberProblem = "format" | "negative" | "tooLarge";

/**
 * A quantity is below this (QA BUG-073; the API's bound, `400 invalid_quantity` with `details.below`): up to it a
 * number keeps three decimals exactly, beyond it 20 typed digits were stored with the last ones rounded away.
 */
export const QUANTITY_LIMIT = 1e12;

const DIGITS = /^\d*$/;
const escaped = (mark: string) => mark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The number `text` means in `marks`, or `undefined` when it isn't one in that format. Strict on purpose, never a
 * guess: the decimal mark is the firm's only; the thousands mark (the firm's, or spaces, which can mean nothing
 * else) counts only where it groups three digits of a whole part that doesn't start with 0. So in a `1,234.56`
 * firm "1,234" is 1234 and "12,5", "0,123" and "1.234,56" are refused; no exponent, no "+", no letters.
 */
export function parseNumber(text: string, marks: NumberMarks): number | undefined {
  const read = readNumber(text, marks);
  if (read === undefined) return undefined;
  const value = Number(`${read.whole || "0"}.${read.fraction || "0"}`);
  if (!Number.isFinite(value)) return undefined;
  return read.negative ? -value : value;
}

/**
 * The number `text` means in `marks` as the API takes a decimal it keeps exactly (a pricing rate, QA BUG-110):
 * digits and a point before any decimals, "1250.5", every digit as typed (no rounding through a float). `undefined`
 * when it isn't a number in that format or is negative.
 */
export function decimalText(text: string, marks: NumberMarks): string | undefined {
  const read = readNumber(text, marks);
  if (read === undefined || read.negative) return undefined;
  const whole = read.whole.replace(/^0+(?=\d)/, "") || "0";
  return read.fraction === "" ? whole : `${whole}.${read.fraction}`;
}

/** A decimal as the API writes it ("1250.50") as a person types it in `marks` (an input's start value). */
export function typedDecimal(value: string, marks: NumberMarks): string {
  return value.replace(".", marks.decimal);
}

function readNumber(text: string, marks: NumberMarks): { negative: boolean; whole: string; fraction: string } | undefined {
  let s = text.trim().replace(/\s/g, " ");
  const negative = /^[-\u2212]/.test(s);
  if (negative) s = s.slice(1).trimStart();
  const { decimal } = marks;
  const thousands = marks.thousands.replace(/\s/g, " ");
  const at = s.indexOf(decimal);
  let whole = at < 0 ? s : s.slice(0, at);
  const fraction = at < 0 ? "" : s.slice(at + 1);
  if (!DIGITS.test(fraction)) return undefined;
  if (!DIGITS.test(whole)) {
    const mark = [" ", thousands].find((m) => m !== "" && m !== decimal && new RegExp(`^[1-9]\\d{0,2}(?:${escaped(m)}\\d{3})+$`).test(whole));
    if (mark === undefined) return undefined;
    whole = whole.split(mark).join("");
  }
  if (whole === "" && fraction === "") return undefined;
  return { negative, whole, fraction };
}

/** `value` as a person would type it in `marks`: the decimal mark, no thousands marks, every digit (for an input's start value). */
export function plainNumber(value: number, marks: NumberMarks): string {
  let s = String(Math.abs(value));
  // Very large or small numbers print with an exponent, which `parseNumber` refuses.
  if (s.includes("e")) s = Math.abs(value).toFixed(20).replace(/\.?0+$/, "");
  return `${value < 0 ? "-" : ""}${s.replace(".", marks.decimal)}`;
}
