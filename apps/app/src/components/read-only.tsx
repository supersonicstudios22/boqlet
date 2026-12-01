"use client";

import { createContext, useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const ReadOnlyContext = createContext(false);

/** Whether the component is inside a read-only region (a preset the person may only view). */
export function useReadOnly(): boolean {
  return useContext(ReadOnlyContext);
}

/** The form controls a disabled `<fieldset>` disables (HTML): the same set, nothing else. */
const CONTROLS = "button, input, select, textarea";
/** Marks a control this region disabled, so it is enabled again when the region becomes editable. */
const MARK = "data-read-only-disabled";

type Control = HTMLButtonElement | HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/** Disables every form control under `root` that isn't disabled already, and marks it. */
export function disableControls(root: ParentNode) {
  for (const el of root.querySelectorAll<Control>(CONTROLS)) {
    if (el.disabled) continue;
    el.disabled = true;
    el.setAttribute(MARK, "");
  }
}

/** Enables again the controls {@link disableControls} disabled. */
export function restoreControls(root: ParentNode) {
  for (const el of root.querySelectorAll<Control>(`[${MARK}]`)) {
    el.disabled = false;
    el.removeAttribute(MARK);
  }
}

/**
 * A region whose form controls are disabled one by one while it is read-only (review E-34, N-68): what
 * `<fieldset disabled>` did, without its side effect on assistive technology and axe, which treat every
 * element inside such a fieldset as disabled (the dictionary's focusable table box was reported as not
 * focusable, DEC-185). Like the fieldset it reaches only the controls in its own DOM (a dialog drawn in a
 * portal is not inside it), it disables the controls of content that mounts later (a lazy editor, a
 * new tab) before they are painted, and a control a component re-enables is disabled again.
 * Navigation inside a read-only editor stays usable through focusable non-form elements (`NavLink`).
 */
export function ReadOnlyRegion({ readOnly, className, children, "data-testid": testId }: { readOnly: boolean; className?: string; children: ReactNode; "data-testid"?: string }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!readOnly || !el) return;
    disableControls(el);
    // A component that sets `disabled` back to false, or content that mounts later, is caught here.
    const observer = new MutationObserver(() => disableControls(el));
    observer.observe(el, { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
    return () => {
      observer.disconnect();
      restoreControls(el);
    };
  }, [readOnly]);
  return (
    <ReadOnlyContext.Provider value={readOnly}>
      <div ref={root} className={cn("min-w-0", className)} data-read-only={readOnly ? "true" : undefined} data-testid={testId}>
        {children}
      </div>
    </ReadOnlyContext.Provider>
  );
}
