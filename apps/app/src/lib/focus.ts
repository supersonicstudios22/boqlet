"use client";

import { useEffect, useRef, type DependencyList, type RefObject } from "react";

/** Focus is nowhere useful: on the page body, or on an element that has just left the page. */
export function focusLost(doc: Document = document): boolean {
  const el = doc.activeElement;
  return !el || el === doc.body || !el.isConnected;
}

const sameDeps = (a: DependencyList, b: DependencyList) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

/**
 * After `deps` change, puts focus on `target` when the control that had focus went away with that change (a button
 * replaced while a run starts, an editor closed, a wizard step changed). Focus the person put somewhere else stays
 * there (WCAG 2.4.3, TF-160), and nothing is focused when the page opens or when data arrives while focus was
 * nowhere: only a change that removed the focused control moves it (review C-04).
 *
 * Compares the dependency values with the last ones seen rather than counting mounts: React's StrictMode runs effects
 * twice on mount, which defeated a "mounted" flag and moved focus to "Generate again" on load in `next dev` (DEC-50).
 */
export function useRefocusWhenLost(target: RefObject<HTMLElement | null> | (() => HTMLElement | null | undefined), deps: DependencyList) {
  const previous = useRef<DependencyList | null>(null);
  // Where focus was while this render was computed, before React commits it: the control the change may remove.
  const focusedNow = typeof document === "undefined" ? null : document.activeElement;
  // The last control seen with focus at one of this component's renders: a button disabled while its request runs
  // loses focus to the page (focus fixup) before the render that replaces it.
  const lastSeen = useRef<Element | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = deps;
    // The first values seen, or the same ones again (StrictMode's second run): nothing changed.
    if (before === null || sameDeps(before, deps)) return;
    const focusedBefore = focusedNow && focusedNow !== document.body ? focusedNow : lastSeen.current;
    if (!focusedBefore) return;
    const id = requestAnimationFrame(() => {
      if (!focusLost() || focusedBefore.isConnected) return;
      const el = typeof target === "function" ? target() : target.current;
      if (!el) return;
      // A heading or a container takes focus only programmatically.
      if (el.tabIndex < 0 && !el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller says when
  }, deps);
  useEffect(() => {
    if (focusedNow && focusedNow !== document.body) lastSeen.current = focusedNow;
  });
}

/**
 * Hands focus to `container` in the same task when it is on something inside it that is about to go away (an in-place
 * editor closed by Escape). `useRefocusWhenLost` does the same a frame after the render; until then focus is on the
 * page, and WebKit takes its frame late enough for a key press or a check to find it there (QA BUG-123). Focus that
 * is anywhere else stays where it is.
 */
export function keepFocusIn(container: HTMLElement | null | undefined): void {
  const active = container?.ownerDocument.activeElement;
  if (!container || !active || active === container || !container.contains(active)) return;
  container.focus({ preventScroll: true });
}

const TABBABLE = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]';

const laidOut = (el: HTMLElement) => el.getClientRects().length > 0;

/**
 * The Tab stops inside `container`, in document order: enabled controls that are shown and not taken out of the Tab
 * order; of a radio group only the checked radio (the browser's one stop for the group).
 */
export function tabStops(container: HTMLElement, visible: (el: HTMLElement) => boolean = laidOut): HTMLElement[] {
  const all = [...container.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && !el.closest("[inert], [hidden]") && !el.hasAttribute("data-base-ui-focus-guard") && visible(el),
  );
  const isRadio = (el: HTMLElement): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === "radio" && el.name !== "";
  const checkedGroups = new Set(all.filter((el) => isRadio(el) && el.checked).map((el) => `${(el as HTMLInputElement).form?.id ?? ""}|${(el as HTMLInputElement).name}`));
  return all.filter((el) => !isRadio(el) || el.checked || !checkedGroups.has(`${el.form?.id ?? ""}|${el.name}`));
}

/**
 * Keeps Tab inside a modal dialog, in the keydown itself (QA BUG-048): Tab on the last stop goes to the first,
 * Shift+Tab on the first (or on the dialog itself) to the last. Base UI's own trap lets focus leave for its guard and
 * calls it back a frame later; until then focus is outside the dialog, and a second Tab in that frame walks on into
 * the page behind it. A key pressed in a popup the dialog opened (a menu, in its own portal) is that popup's.
 */
export function trapTab(event: { key: string; shiftKey: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; defaultPrevented: boolean; preventDefault: () => void }, container: HTMLElement | null, visible?: (el: HTMLElement) => boolean): void {
  if (event.key !== "Tab" || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !container) return;
  const active = container.ownerDocument.activeElement;
  if (!active || !container.contains(active)) return;
  const stops = tabStops(container, visible);
  if (stops.length === 0) {
    event.preventDefault();
    return;
  }
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (event.shiftKey ? active === first || active === container : active === last) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

/**
 * Puts focus in a modal dialog as it opens and holds it there for its first frames (QA BUG-048 follow-up). Base UI
 * focuses a dialog's first control a frame after it opens, through one queue it shares with every popup: a menu item
 * that opened the dialog from the keyboard queues a focus of its own in the same frame, and whichever is queued last
 * cancels the other. In WebKit, two runs in three, the menu's won and focus stayed on the menu item behind the dialog.
 *
 * So focus goes in right after the commit that mounted the dialog (a microtask: Base UI has noted by then where focus
 * was, which is where it returns on close): to `target` (the dialog's `initialFocus`), else to the first Tab stop,
 * which is Base UI's own choice a frame later; with a coarse pointer and no target, to the dialog itself, as Base UI
 * does, so no keyboard opens over it. For the next `frames` frames, focus found outside the dialog comes back the
 * same way. Returns what stops it; give it to the dialog's ref as its cleanup.
 */
export function settleFocusIn(container: HTMLElement, target?: () => HTMLElement | null | undefined, frames = 3): () => void {
  const doc = container.ownerDocument;
  const inside = () => container.contains(doc.activeElement);
  const enter = () => {
    const coarse = doc.defaultView?.matchMedia?.("(pointer: coarse)").matches === true;
    const chosen = target?.();
    const el = chosen && container.contains(chosen) ? chosen : coarse ? container : (tabStops(container)[0] ?? container);
    el.focus({ preventScroll: el === container });
  };
  let stopped = false;
  let left = frames;
  let frame = 0;
  queueMicrotask(() => {
    if (!stopped && container.isConnected && !inside()) enter();
  });
  const check = () => {
    if (stopped || !container.isConnected) return;
    left -= 1;
    if (!inside()) enter();
    if (left > 0) frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
  };
}
