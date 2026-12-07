"use client";

import { useEffect, useId } from "react";
import { APP_NAME } from "@/config";

/**
 * The browser tab's title (WCAG 2.4.2, TF-167): "BoQ name · Sheet · Project · boqlet". Layouts and pages
 * each name their level; the deepest one shown wins, and when it goes the one above it is back.
 */
const titles = new Map<string, { depth: number; parts: string[] }>();

function wanted() {
  let best: { depth: number; parts: string[] } | null = null;
  for (const entry of titles.values()) if (!best || entry.depth >= best.depth) best = entry;
  return [...(best?.parts ?? []), APP_NAME].join(" · ");
}

/*
 * BUG-103: the root layout's metadata renders a <title> too, and React writes it again after a page's effect has run
 * (on hydration of a page that renders at once, such as sign-in or the legal pages, and after a redirect), which put
 * the bare app name back. While a page names itself, its title is put back whenever something else changes it.
 */
let watching: MutationObserver | null = null;

function apply() {
  const title = wanted();
  if (document.title !== title) document.title = title;
  if (titles.size > 0 && !watching && typeof MutationObserver !== "undefined") {
    watching = new MutationObserver(() => {
      if (titles.size > 0 && document.title !== wanted()) document.title = wanted();
    });
    watching.observe(document.head, { childList: true, subtree: true, characterData: true });
  } else if (titles.size === 0 && watching) {
    watching.disconnect();
    watching = null;
  }
}

/** `parts` most specific first; `depth` 1 for an org, 2 for a project or a top-level page, 3 inside a project page. */
export function usePageTitle(depth: number, ...parts: (string | null | undefined | false)[]) {
  const id = useId();
  const shown = parts.filter((p): p is string => !!p).join("\u0000");
  useEffect(() => {
    titles.set(id, { depth, parts: shown ? shown.split("\u0000") : [] });
    apply();
    return () => {
      titles.delete(id);
      apply();
    };
  }, [id, depth, shown]);
}

/** For tests. */
export const pageTitleFor = (entries: { depth: number; parts: string[] }[]) => {
  titles.clear();
  entries.forEach((e, i) => titles.set(String(i), e));
  apply();
  return document.title;
};
