"use client"

import { cloneElement, lazy, Suspense, useId, useLayoutEffect, type ReactElement, type ReactNode } from "react"

// The tooltip (Base UI's popup and its positioning, about 36 KiB gzipped) is loaded when a button with a
// reason is first drawn, not with every page that has a button: the shared Button is on the landing and
// not-found pages too, and the bundle budget (scripts/bundle-budget.mjs) counts what a route loads up front.
const Tooltip = lazy(() => import("@/components/ui/tooltip").then((m) => ({ default: m.Tooltip })))

/** The buttons (by `data-hint`) that had the focus when their tooltip's code arrived and took them over. */
const hadFocus = new Set<string>()

/** The bare button, while the tooltip's code is on its way: notes on leaving whether the button has the focus. */
function Waiting({ id, children }: { id: string; children: ReactNode }) {
  useLayoutEffect(() => {
    hadFocus.delete(id)
    return () => {
      if (document.activeElement?.getAttribute("data-hint") === id) hadFocus.add(id)
    }
  }, [id])
  return children
}

/** The button inside its tooltip: takes the focus the bare one had. */
function Arrived({ id, children }: { id: string; children: ReactNode }) {
  useLayoutEffect(() => {
    if (hadFocus.delete(id)) document.querySelector<HTMLElement>(`[data-hint="${id}"]`)?.focus()
  }, [id])
  return children
}

/**
 * A button's reason as a hint: the tooltip around it, the bare button until the tooltip's code has arrived. The
 * button is then drawn again, inside the tooltip, as a new element: if the bare one had the focus (a slow
 * connection, a quick Tab), the new one takes it, so the focus is not lost to the page (QA BUG-126).
 */
export function ButtonHint({ content, children }: { content: ReactNode; children: ReactElement }) {
  const id = useId()
  const button = cloneElement(children as ReactElement<{ "data-hint"?: string }>, { "data-hint": id })
  return (
    <Suspense fallback={<Waiting id={id}>{button}</Waiting>}>
      <Arrived id={id}>
        <Tooltip content={content} off={!content}>
          {button}
        </Tooltip>
      </Arrived>
    </Suspense>
  )
}
