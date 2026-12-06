"use client";

import { useRef, useState, type ClipboardEvent } from "react";

/**
 * Whether the last paste into an input with a `maxLength` lost its end (QA BUG-075): the browser cuts a paste at the
 * limit without a word, so the field says it. `onPaste` goes on the input, `changed` is called from its `onChange`
 * with the new value and answers whether that change was a cut paste; `cut` is true from a cut paste until the next
 * change.
 */
export function useCutPaste(max: number | undefined) {
  const [cut, setCut] = useState(false);
  const pasted = useRef<{ kept: number; length: number } | null>(null);
  return {
    cut,
    onPaste(e: ClipboardEvent<HTMLInputElement>) {
      const el = e.currentTarget;
      const selected = (el.selectionEnd ?? 0) - (el.selectionStart ?? 0);
      // A one-line input takes no line breaks from a paste: they don't count as lost.
      pasted.current = { kept: el.value.length - selected, length: e.clipboardData.getData("text").replace(/[\r\n]/g, "").length };
    },
    changed(value: string) {
      const paste = pasted.current;
      pasted.current = null;
      const lost = max !== undefined && paste !== null && value.length >= max && value.length - paste.kept < paste.length;
      setCut(lost);
      return lost;
    },
  };
}
