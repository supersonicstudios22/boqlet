"use client";

import { useRouter } from "next/navigation";
import { useGoKeys } from "@/components/shell/shortcuts";

/** The sheet's grid, the target of "Skip to the sheet" and `g s`. */
export const SHEET_GRID_ID = "sheet-grid";

/** A `g s` that opened the Sheet tab: the grid takes focus when it mounts. */
let gridFocusRequested = false;

/** Called by the grid once it is on the page: true once after `g s` from another tab. */
export function takeGridFocusRequest(): boolean {
  const asked = gridFocusRequested;
  gridFocusRequested = false;
  return asked;
}

/** The workspace's section of the shortcuts list (catalogue keys under `boqs.shortcuts.keys`). */
const HELP = {
  ns: "boqs.shortcuts",
  heading: "workspace",
  keys: ["search", "lines", "cells", "edit", "tick", "tickAll", "undo", "close", "goSheet", "goQuestions", "goViewer", "goExports"],
} as const;

/** The tab each `g` letter opens. */
const GO_TABS = { s: "sheet", q: "questions", v: "viewer", e: "exports" } as const;

/**
 * The BoQ workspace's keys (review C-04, P71), on top of the app's (`components/shell/shortcuts.tsx`): `g s` goes to
 * the sheet and focuses its grid, `g q` to the questions, `g v` to the 3D view, `g e` to the exports, each only where
 * the tab is shown (a saved version opened read-only has no Exports). The list (`?`) shows them in their own section.
 */
export function WorkspaceShortcuts({ hrefOf, sheetOpen, tabs }: { hrefOf: (tab: string) => string; sheetOpen: boolean; tabs: readonly string[] }) {
  const router = useRouter();
  const go: Record<string, () => void> = {};
  for (const [letter, tab] of Object.entries(GO_TABS)) {
    if (!tabs.includes(tab)) continue;
    go[letter] =
      tab === "sheet"
        ? () => {
            if (sheetOpen) document.getElementById(SHEET_GRID_ID)?.focus();
            else {
              gridFocusRequested = true;
              router.push(hrefOf("sheet"));
            }
          }
        : () => router.push(hrefOf(tab));
  }
  useGoKeys(go, HELP);
  return null;
}
