"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { isApiError } from "@/api/errors";
import { useErrorMessage } from "@/components/errors/use-error-message";

/** An error's text: the module's own codes from `pricing.errors` (P36: the core catalogue knows none), the rest as the core says. */
export function usePricingError() {
  const t = useTranslations("pricing.errors");
  const core = useErrorMessage();
  return useCallback((error: unknown) => (isApiError(error) && t.has(error.code) ? t(error.code) : core(error)), [t, core]);
}
