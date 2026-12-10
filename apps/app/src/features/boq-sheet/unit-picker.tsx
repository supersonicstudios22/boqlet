"use client";

import { useEffect, useId, useMemo } from "react";
import { toast } from "sonner";
import { SearchPicker, type PickItem } from "@/features/questions/search-picker";
import { UNIT_CHOICES } from "@/i18n/unit-choices";

/** The registry's units as a picker's items, in the registry's order: the label a person reads, the id where it differs. */
export function unitItems(unitLabel: (unit: string) => string): PickItem[] {
  return UNIT_CHOICES.map((u) => {
    const label = unitLabel(u);
    return label === u ? { value: u, label } : { value: u, label, hint: u };
  });
}

/**
 * The units a typed text means, the best first: the unit whose id or label it is, then those starting with it, then
 * those containing it. So "m" and Enter is m, not mm or item; nothing typed is the whole list.
 */
export function searchUnits(items: readonly PickItem[], query: string): PickItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...items];
  const rank = (i: PickItem) => {
    const names = [i.value.toLowerCase(), i.label.toLowerCase()];
    return names.includes(q) ? 0 : names.some((n) => n.startsWith(q)) ? 1 : names.some((n) => n.includes(q)) ? 2 : 3;
  };
  return items
    .map((item, at) => ({ item, at, rank: rank(item) }))
    .filter((r) => r.rank < 3)
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map((r) => r.item);
}

/**
 * A line's Unit cell while it is edited, in both sheets (QA BUG-031): a picker of the registry's units, not free text.
 * Typing narrows the list and Enter takes the best match; a text no unit matches is given to `onCommit` on Enter, which
 * refuses it with the reason (shown here, the editor staying open), so nothing outside the registry is ever sent.
 */
export function UnitCellPicker({
  unitLabel,
  label,
  onCommit,
  onCancel,
  className,
  "data-testid": testId,
}: {
  unitLabel: (unit: string) => string;
  label: string;
  /** Saves the unit; answers why when it is refused. */
  onCommit: (unit: string) => string | undefined;
  onCancel: () => void;
  className?: string;
  "data-testid": string;
}) {
  const items = useMemo(() => unitItems(unitLabel), [unitLabel]);
  // One toast per editor: refusing again replaces the message instead of stacking another. It stays while the editor
  // is open with the refused text (the editor has no room for the reason in its cell), and goes with the editor.
  const problemToast = useId();
  useEffect(() => () => void toast.dismiss(problemToast), [problemToast]);
  return (
    <SearchPicker
      items={items}
      value={undefined}
      search={(query) => searchUnits(items, query)}
      onPick={(unit) => {
        toast.dismiss(problemToast);
        onCommit(unit);
      }}
      onUnmatched={(typed) => {
        const refused = onCommit(typed);
        if (refused) toast.error(refused, { id: problemToast, duration: Infinity });
      }}
      onDismiss={onCancel}
      autoFocus
      portal
      label={label}
      empty="—"
      className={className}
      data-testid={testId}
    />
  );
}
