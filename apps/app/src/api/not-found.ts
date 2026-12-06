/**
 * The page whose main resource the API doesn't have (QA BUG-054, BUG-102). A query's 404 is reported here by
 * the query client and shown by the route's `NotFoundGate` as the not-found page. It is not thrown to an error
 * boundary: React reports every error a boundary catches with `console.error`, and "not found" is an answer,
 * not a failure. `invalid` is the API's 400 for a path id that isn't an id at all (`/projects/not-a-uuid`):
 * the gate shows it as not found when the route has such an id.
 *
 * No UI dependencies: the gate subscribes; the report names the page by its path, so it ends with the page.
 */
export type NotFoundKind = "missing" | "invalid";
export interface NotFoundReport {
  path: string;
  kind: NotFoundKind;
}

let report: NotFoundReport | null = null;
/** The gates on the page, by depth: the innermost one shows the not-found page (inside the shell). */
const depths: number[] = [];
let deepest = 0;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export function subscribeNotFound(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const currentNotFound = () => report;
export const deepestNotFoundGate = () => deepest;

/** A query of the page at `path` (the window's, by default) was answered "not found". */
export function reportNotFound(kind: NotFoundKind, path = typeof window === "undefined" ? "" : window.location.pathname) {
  // "missing" is the stronger word: a later 400 doesn't replace it.
  if (report?.path === path && (report.kind === kind || report.kind === "missing")) return;
  report = { path, kind };
  changed();
}

/** Leaving the page ends its report: the same URL opened again asks again. */
export function forgetNotFound(path?: string) {
  if (!report || (path !== undefined && report.path !== path)) return;
  report = null;
  changed();
}

export function registerNotFoundGate(depth: number) {
  depths.push(depth);
  const next = Math.max(...depths);
  if (next !== deepest) {
    deepest = next;
    changed();
  }
  return () => {
    depths.splice(depths.indexOf(depth), 1);
    const left = depths.length ? Math.max(...depths) : 0;
    if (left !== deepest) {
      deepest = left;
      changed();
    }
  };
}
