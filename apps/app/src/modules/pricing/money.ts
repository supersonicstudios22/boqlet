"use client";

import { useBoqFormat } from "@/i18n/boq-format";

/** Money as the module shows it: the API's decimal string in the firm's number format, 2 to 4 decimals. */
export function useMoney() {
  const fmt = useBoqFormat();
  return (value: string | null | undefined) =>
    value === null || value === undefined ? "" : fmt.number(Number(value), { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}
