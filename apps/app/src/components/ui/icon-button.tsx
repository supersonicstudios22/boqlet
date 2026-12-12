"use client"

import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { Tooltip } from "@/components/ui/tooltip"

type ButtonProps = React.ComponentProps<typeof Button>

/**
 * An icon-only button (P64): 26 × 26, a 16 px stroke icon, its name as both `aria-label` and tooltip, which the
 * types require. Quiet by default (`ghost`); `outline` for one that sits among secondary buttons. A `reason` (an
 * off button's why) replaces the name tooltip while it shows (design.md "Disabled actions").
 */
export function IconButton({
  label,
  icon,
  variant = "ghost",
  side,
  ...props
}: Omit<ButtonProps, "children" | "size" | "aria-label"> & { label: string; icon: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  const reasonShown = props.disabled && props.reason !== undefined && props.reason !== false && props.reason !== null && props.reason !== ""
  return (
    <Tooltip content={label} side={side} off={reasonShown}>
      <Button variant={variant} size="icon" aria-label={label} {...props}>
        {/* Busy: the Button draws the loading mark in the icon’s place (P71). */}
        {props.loading ? null : icon}
      </Button>
    </Tooltip>
  )
}
