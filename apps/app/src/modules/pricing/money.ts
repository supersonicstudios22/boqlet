"use client";

import { useBoqFormat } from "@/i18n/boq-format";
import { decimalText, typedDecimal } from "@/i18n/parse-number";
import { useNumberProblem } from "@/i18n/use-number-problem";

/** Money as the module shows it: the API's decimal string in the firm's number format, 2 to 4 decimals. */
export function useMoney() {
  const fmt = useBoqFormat();
  return (value: string | null | undefined) =>
    value === null || value === undefined ? "" : fmt.number(Number(value), { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

/**
 * A rate, a percentage or an exchange rate as the firm types it (QA BUG-110): read in the firm's number format and
 * sent as the API's plain number ("1,250" is 1250 in a 1,234.56 firm, never 1.25); shown in an input in that format.
 * `read` is `undefined` for what can't be read (the input shows `problem`), "" for an empty field.
 */
export function useTypedDecimal() {
  const fmt = useBoqFormat();
  const numberProblem = useNumberProblem();
  return {
    read: (text: string): string | undefined => (text.trim() === "" ? "" : decimalText(text, fmt.marks)),
    shown: (value: string | null | undefined): string => (value === null || value === undefined ? "" : typedDecimal(value, fmt.marks)),
    problem: (text: string): string => numberProblem(/^\s*[-−]/.test(text) ? "negative" : "format", text),
  };
}
