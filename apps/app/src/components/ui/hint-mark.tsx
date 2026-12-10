"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/**
 * A mark whose meaning is a hint, such as a "Starred" tag or the engine's value under an edit (review C-52, G-018): a
 * focusable trigger for the `Tooltip`, so the hint shows on hover and on keyboard focus and Esc dismisses it, with the
 * hint as the mark's accessible description. It draws nothing of its own: the children are the mark. Not for a
 * disabled action's reason (visible text beside it) nor for a truncated value's full text (`title` is enough there).
 */
export function HintMark({ hint, children, className, ...rest }: { hint: ReactNode; children: ReactNode } & Omit<ComponentProps<"button">, "children" | "type">) {
  const id = useId();
  if (hint === undefined || hint === null || hint === "" || hint === false) return <>{children}</>;
  return (
    <>
      <Tooltip content={hint}>
        <button type="button" aria-describedby={id} className={cn("cursor-default text-left", className)} {...rest}>
          {children}
        </button>
      </Tooltip>
      <span id={id} hidden>
        {hint}
      </span>
    </>
  );
}
