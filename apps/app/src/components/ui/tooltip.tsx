"use client";

import type { ReactElement, ReactNode } from "react";
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import { cn } from "@/lib/utils";

/**
 * A tooltip (review C-52, WCAG 1.4.13): shown on hover and on keyboard focus, dismissed with Esc, hoverable, and
 * gone when the pointer and focus leave. For an icon button's name, a truncated value's full text, a mark's meaning.
 * Not for anything a person must read to act. A disabled primary's reason is visible text next to it; a disabled
 * secondary or toolbar button, which keeps the focus, shows its reason here (`Button`'s `reason`).
 *
 * `children` is the trigger; it must be focusable (a button or link), so keyboard users get the tip too. A mark that
 * isn't a control takes `HintMark` (hint-mark.tsx). Hover only, the trigger the element itself, where a focus stop
 * would be wrong and the text is reachable another way: a cell of the sheet (one Tab stop; the line detail says the
 * same), a mark with the text as its accessible name, an id behind its label in an editor. Native `title` stays only
 * for a truncated value's full text (G-018; `title-count.test.ts` keeps their number under 20).
 *
 * `off` (given, true or false) keeps the trigger inside the tooltip whether or not there is something to show, so a
 * control whose tip comes and goes (a button's reason while it is disabled) isn't mounted again and keeps the focus.
 */
export function Tooltip({ content, children, side = "top", className, off }: { content: ReactNode; children: ReactElement; side?: "top" | "bottom" | "left" | "right"; className?: string; off?: boolean }) {
  const empty = content === undefined || content === null || content === "" || content === false;
  if (empty && off === undefined) return children;
  return (
    <TooltipPrimitive.Root disabled={off || empty}>
      <TooltipPrimitive.Trigger render={children} delay={300} />
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner side={side} sideOffset={6} className="isolate z-50">
          <TooltipPrimitive.Popup
            data-slot="tooltip"
            className={cn(
              "max-w-72 rounded-[var(--radius)] bg-foreground px-2 py-1 text-[12px] leading-snug text-background shadow-md outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
              className,
            )}
          >
            {content}
          </TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

/** One provider for the app, so moving between tips shows the next at once (Base UI's delay group). */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return <TooltipPrimitive.Provider delay={300}>{children}</TooltipPrimitive.Provider>;
}
