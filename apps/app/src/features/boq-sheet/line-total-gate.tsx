"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useLineTotal } from "@/api/hooks/sheet";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingText } from "@/components/loading";

/**
 * The sheet's first request, how many lines the run has, decides which sheet is shown (`Sheet`). While it loads:
 * "Loading lines…"; when it fails: the reason with Try again (screens.md's error state, QA BUG-049), not a loading
 * line for ever; then the sheet for that many lines.
 */
export function LineTotalGate({ runId, children }: { runId: string; children: (total: number) => ReactNode }) {
  const t = useTranslations("boqs.sheet");
  const total = useLineTotal(runId);
  if (total.data !== undefined) return children(total.data);
  if (total.isError) return <InlineError error={total.error} onRetry={() => total.refetch()} />;
  return <LoadingText>{t("loading")}</LoadingText>;
}
