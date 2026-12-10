"use client";

import { useTranslations } from "next-intl";

/**
 * Review C-42 (DEC-57): the shipped demonstration presets ("ACME …", "Demo: …", the Duplex answers) are
 * `example`. Pickers, the setup wizard and the Library leave them out unless the person ticks "Show
 * examples"; one already chosen (`keep`, preset ids) stays listed, so a choice is never shown as blank.
 */
export function pickable<T extends { id: string; example?: boolean }>(list: readonly T[], showExamples: boolean, keep: Iterable<string | undefined> = []): T[] {
  if (showExamples) return [...list];
  const kept = new Set(keep);
  return list.filter((p) => !p.example || kept.has(p.id));
}

/** Whether a list has examples to show at all (no toggle otherwise). */
export const hasExamples = (list: readonly { example?: boolean }[] | undefined) => !!list?.some((p) => p.example);

/** The "Show examples" checkbox beside a picker or list. */
export function ShowExamples({ checked, onChange, testId = "show-examples" }: { checked: boolean; onChange: (on: boolean) => void; testId?: string }) {
  const t = useTranslations("library.examples");
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testId} />
      {t("show")}
    </label>
  );
}
