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
      // A quantity over the largest a line holds names the bound (`details.below`; QA BUG-073).
      const below = error.code === "invalid_quantity" ? error.details?.below : undefined;
      if (typeof below === "number") return t("quantityBelow", { below });
      // A manual line's formula the engine can't read names the line, the formula and the reason (`details.items`;
      // QA BUG-030, contract C120): the dialog, a bulk edit and the Excel import review all save through here.
      const unread = error.code === "invalid_formula" && Array.isArray(error.details?.items)
        ? (error.details.items as { id?: unknown; formula?: unknown; problem?: unknown }[]).filter((item) => typeof item?.id === "string")
        : [];
      if (unread.length === 1) return t("formulaUnread", { id: String(unread[0]!.id), formula: String(unread[0]!.formula ?? ""), problem: String(unread[0]!.problem ?? "") });
      if (unread.length > 1) return t("formulasUnread", { count: unread.length, ids: unread.map((item) => String(item.id)).join(", ") });
      const key = `codes.${error.code}`;
      return t.has(key) ? t(key) : t("generic");
    },
    [t],
  );
}
