"use client"

import { lazy, Suspense, type ReactElement, type ReactNode } from "react"

// The tooltip (Base UI's popup and its positioning, about 36 KiB gzipped) is loaded when a button with a
// reason is first drawn, not with every page that has a button: the shared Button is on the landing and
// not-found pages too, and the bundle budget (scripts/bundle-budget.mjs) counts what a route loads up front.
const Tooltip = lazy(() => import("@/components/ui/tooltip").then((m) => ({ default: m.Tooltip })))

/** A button's reason as a hint: the tooltip around it, the bare button until the tooltip's code has arrived. */
export function ButtonHint({ content, children }: { content: ReactNode; children: ReactElement }) {
  return (
    <Suspense fallback={children}>
      <Tooltip content={content} off={!content}>
        {children}
      </Tooltip>
    </Suspense>
  )
}
