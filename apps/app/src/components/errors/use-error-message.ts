"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { isApiError, isUnavailable } from "@/api/errors";

/** The translated text for an error: `errors.codes.<code>` when the catalogue has it, else generic. */
export function useErrorMessage() {
  const t = useTranslations("errors");
  return useCallback(
    (error: unknown) => {
      if (!isApiError(error)) return t("generic");
      if (error.status === 0) return t("network");
      // A gateway's 502/503/504 while the API restarts (TF-183).
      if (isUnavailable(error)) return t("codes.api_unavailable");
      // A refusal that an org setting explains says so (`details.setting`, e.g. `projectCreation`; QA BUG-056).
      const setting = error.code === "forbidden" ? error.details?.setting : undefined;
      if (typeof setting === "string" && t.has(`forbiddenBySetting.${setting}`)) return t(`forbiddenBySetting.${setting}`);
      const key = `codes.${error.code}`;
      return t.has(key) ? t(key) : t("generic");
    },
    [t],
  );
}
