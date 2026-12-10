"use client";

import { useEditLines, useSaveManualItem, type EditBatch, type ManualItemInput } from "@/api/hooks/edits";

/**
 * Edits the API refused because the session ended (a 401 while saving, TF-146), kept in this tab's
 * sessionStorage until the sheet of that BoQ opens again after signing in, which offers them again.
 * `useKeptEditLines` keeps them the moment the 401 arrives, before the app can leave for sign-in (BUG-005);
 * `useKeptSaveManualItem` does the same for a manual line (BUG-113).
 */
export interface KeptEdit {
  apply: EditBatch;
  undo: EditBatch | null;
  /** Instead of `apply` (then empty): a change to a manual line that exists, which a batch can't carry. */
  manual?: { id: string; input: ManualItemInput };
}

const key = (boqId: string) => `boqlet-kept-edits:${boqId}`;

function read(boqId: string): KeptEdit[] {
  try {
    const raw = sessionStorage.getItem(key(boqId));
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as KeptEdit[]) : [];
  } catch {
    return [];
  }
}

export function keepEdit(boqId: string, edit: KeptEdit) {
  try {
    sessionStorage.setItem(key(boqId), JSON.stringify([...read(boqId), edit]));
  } catch {
    /* storage blocked: nothing to keep it in */
  }
}

/** The kept edits of a BoQ, removed from storage (the sheet holds them from now on). */
export function takeKeptEdits(boqId: string): KeptEdit[] {
  const list = read(boqId);
  try {
    sessionStorage.removeItem(key(boqId));
  } catch {
    /* blocked */
  }
  return list;
}

/** The inverse of a batch that is being sent, so a batch kept at a 401 can still be undone once it is saved. */
const inverses = new WeakMap<EditBatch, EditBatch | null>();

export function rememberUndo(apply: EditBatch, undo: EditBatch | null) {
  inverses.set(apply, undo);
}

/**
 * `useEditLines` for a sheet: a batch refused with a 401 is kept in the tab at once (with the inverse given to
 * `rememberUndo`), so the sheet that opens after signing in offers it again (`takeKeptEdits`).
 */
export function useKeptEditLines(boqId: string) {
  return useEditLines(boqId, { onSignedOut: (batch) => keepEdit(boqId, { apply: batch, undo: inverses.get(batch) ?? null }) });
}

/**
 * `useSaveManualItem` for a sheet: a manual line refused with a 401 is kept in the tab at once and offered again
 * after signing in, like an edit (BUG-113). A new line is kept as a batch that adds it; a change to a line that
 * exists as that change (`KeptEdit.manual`).
 */
export function useKeptSaveManualItem(boqId: string) {
  return useSaveManualItem(boqId, {
    onSignedOut: ({ id, input }) => keepEdit(boqId, id ? { apply: {}, undo: null, manual: { id, input } } : { apply: { manualItems: [input] }, undo: null }),
  });
}
