"use client"

import * as React from "react"
import { usePasteNotice } from "@/lib/cut-paste"

/**
 * A plain `<textarea>` (the caller styles it) that says when a paste lost its end to its `maxLength` (QA BUG-115), as
 * the shared `Input` does.
 */
function Textarea(props: React.ComponentProps<"textarea">) {
  if (props.maxLength !== undefined && !props.onPaste) return <LimitedTextarea {...props} />
  return <textarea {...props} />
}

function LimitedTextarea({ onChange, ...props }: React.ComponentProps<"textarea">) {
  const paste = usePasteNotice<HTMLTextAreaElement>(props.maxLength, onChange)
  return <textarea {...props} onPaste={paste.onPaste} onChange={paste.onChange} />
}

export { Textarea }
