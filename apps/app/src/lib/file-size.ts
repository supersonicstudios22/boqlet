"use client";

import { useCallback } from "react";
import { useFormatter, useTranslations } from "next-intl";

/** Bytes in a megabyte: decimal, as the plan table's "50 MB" (review C-40; the API counts the same way). */
export const MB = 1_000_000;

export type SizeUnit = "B" | "KB" | "MB" | "GB";

/**
 * A file size in the unit a person reads it in (review C-40): bytes below 1 KB, KB below 0.1 MB, MB below
 * 1 GB, then GB; decimal units, one decimal at most (MB and up are never shown as "0 MB").
 */
export function fileSizeParts(bytes: number): { value: number; unit: SizeUnit; digits: number } {
  if (bytes < 1_000) return { value: bytes, unit: "B", digits: 0 };
  if (bytes < 0.1 * MB) return { value: bytes / 1_000, unit: "KB", digits: 1 };
  if (bytes < 1_000 * MB) return { value: bytes / MB, unit: "MB", digits: 1 };
  return { value: bytes / (1_000 * MB), unit: "GB", digits: 1 };
}

/** File sizes in words and the reader's number format: "74 B", "12.3 KB", "65.1 MB" (`common.fileSize`). */
export function useFileSize(): (bytes: number) => string {
  const t = useTranslations("common.fileSize");
  const format = useFormatter();
  return useCallback(
    (bytes: number) => {
      const { value, unit, digits } = fileSizeParts(bytes);
      return t(unit, { n: format.number(value, { maximumFractionDigits: digits }) });
    },
    [t, format],
  );
}
