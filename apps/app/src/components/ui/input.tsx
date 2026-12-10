"use client"

import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { usePasteNotice } from "@/lib/cut-paste"
import { cn } from "@/lib/utils"

const inputClass =
  "h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 py-0.5 text-[13px] transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-xs/relaxed file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20 dark:bg-background dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40"

/**
 * A field with a `maxLength` says when a paste lost its end (QA BUG-115): the browser cuts it without a word. A field
 * that handles its own paste (`onPaste`, as the sheet's description does) says it itself.
 */
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  if (props.maxLength !== undefined && !props.onPaste) return <LimitedInput className={className} type={type} {...props} />
  return <InputPrimitive type={type} data-slot="input" className={cn(inputClass, className)} {...props} />
}

function LimitedInput({ className, type, onChange, ...props }: React.ComponentProps<"input">) {
  const paste = usePasteNotice<HTMLInputElement>(props.maxLength, onChange)
  return <InputPrimitive type={type} data-slot="input" className={cn(inputClass, className)} {...props} onPaste={paste.onPaste} onChange={paste.onChange} />
}

export { Input }
