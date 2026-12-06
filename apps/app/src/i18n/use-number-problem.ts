"use client";

import { useTranslations } from "next-intl";
import { useBoqFormat } from "./boq-format";
import type { NumberProblem } from "./parse-number";

/**
 * The message for a typed number that is refused (BUG-002): it quotes what was typed and shows a number in the firm's
 * format, so the person sees which marks to use. A refused value is always told, never dropped or guessed.
 */
export function useNumberProblem(): (problem: NumberProblem, typed: string) => string {
  const t = useTranslations("common.number");
  const format = useBoqFormat();
  return (problem, typed) => (problem === "negative" ? t("negative") : t("format", { typed: typed.trim().slice(0, 40), example: format.number(1234.56) }));
}
