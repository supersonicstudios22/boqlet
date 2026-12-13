"use client";

import { useCallback, useMemo } from "react";
import { useMe, useUpdatePreferences } from "@/api/hooks/me";

/**
 * The first-run guide's state per person (DEC-419), kept in the user's preferences on the server so it follows them
 * to every browser: the tips read (by id), "Don't show tips", the checklist hidden, and "has opened a line".
 * An empty `guideSeen` can't be told from a left-out one on the server, so clearing sends ["reset"].
 */
export const RESET = "reset";

export function nextSeen(seen: readonly string[], id: string): string[] {
  const kept = seen.filter((s) => s !== RESET);
  return kept.includes(id) ? kept : [...kept, id].slice(-200);
}

export function useGuide() {
  const me = useMe();
  const update = useUpdatePreferences();
  const prefs = me.data?.preferences;
  const seenList = useMemo(() => prefs?.guideSeen ?? [], [prefs?.guideSeen]);
  const ready = !!me.data;
  const seen = useCallback((id: string) => seenList.includes(id), [seenList]);
  const markSeen = useCallback(
    (id: string) => {
      if (!ready || seenList.includes(id)) return;
      update.mutate({ guideSeen: nextSeen(seenList, id) });
    },
    [ready, seenList, update],
  );
  const mutate = update.mutate;
  const lineOpened = !!prefs?.guideLineOpened;
  const markLineOpened = useCallback(() => {
    if (ready && !lineOpened) mutate({ guideLineOpened: true });
  }, [ready, lineOpened, mutate]);
  const setTipsOff = useCallback((off: boolean) => mutate({ guideTipsOff: off }), [mutate]);
  const resetTips = useCallback(() => mutate({ guideSeen: [RESET], guideTipsOff: false }), [mutate]);
  const setChecklistHidden = useCallback((hidden: boolean) => mutate({ guideChecklistHidden: hidden }), [mutate]);
  return {
    ready,
    seen,
    markSeen,
    tipsOff: !!prefs?.guideTipsOff,
    setTipsOff,
    /** Help › "Show the tips again": every tip shows once more and tips are on. */
    resetTips,
    checklistHidden: !!prefs?.guideChecklistHidden,
    setChecklistHidden,
    lineOpened,
    markLineOpened,
  };
}
