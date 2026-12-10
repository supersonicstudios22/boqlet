"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { SheetFilters } from "./model";

/**
 * The filters in force on a run, shared by the sheet and the 3D view (review D-54, F07 §9 "one filter bar drives
 * both"): the split view's two panes and the Viewer tab read and set the same filters, so switching tabs keeps them.
 * In memory for the page's life (a reload starts unfiltered, as before); keyed by run, so another run or version
 * starts unfiltered. `system`: the classification the code-group filter was chosen in.
 */
export interface SharedFilters {
  filters: SheetFilters;
  system: string | null;
}

const EMPTY: SharedFilters = { filters: {}, system: null };
const store = new Map<string, SharedFilters>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function readSharedFilters(runId: string): SharedFilters {
  return store.get(runId) ?? EMPTY;
}

export function writeSharedFilters(runId: string, next: SharedFilters) {
  if (!Object.keys(next.filters).length) store.delete(runId);
  else store.set(runId, next);
  for (const l of listeners) l();
}

/**
 * The run's shared filters, a setter (a value or an update, like `useState`) and the classification the code-group
 * filter reads. `system`: the sheet's grouping classification; `undefined` (the Viewer tab) keeps the one stored.
 */
export function useSharedFilters(runId: string, system: string | null | undefined) {
  const shared = useSyncExternalStore(subscribe, () => readSharedFilters(runId), () => EMPTY);
  const setFilters = useCallback(
    (next: SheetFilters | ((f: SheetFilters) => SheetFilters)) => {
      const current = readSharedFilters(runId).filters;
      const filters = { ...(typeof next === "function" ? next(current) : next) };
      // Drop cleared filters, so "no filter" is an empty object whatever was set before.
      for (const k of Object.keys(filters) as (keyof SheetFilters)[]) if (filters[k] === undefined) delete filters[k];
      writeSharedFilters(runId, { filters, system: system === undefined ? readSharedFilters(runId).system : system });
    },
    [runId, system],
  );
  return [shared.filters, setFilters, shared.system] as const;
}
