"use client";

import { useId, useRef, useState, type ChangeEvent, type ClipboardEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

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
    onPaste(e: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
      const el = e.currentTarget;
      const selected = (el.selectionEnd ?? 0) - (el.selectionStart ?? 0);
      const text = e.clipboardData.getData("text");
      // A one-line input takes no line breaks from a paste: they don't count as lost. A text area keeps them, one character each.
      const length = el instanceof HTMLTextAreaElement ? text.replace(/\r\n?/g, "\n").length : text.replace(/[\r\n]/g, "").length;
      pasted.current = { kept: el.value.length - selected, length };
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

/**
 * The same for any field with a `maxLength` (QA BUG-115): the shared `Input` and `Textarea` use it, so every limited
 * field says in a toast that a paste lost its end. Answers the `onPaste` and `onChange` to put on the field; the
 * field's own `onChange` is called first.
 */
export function usePasteNotice<E extends HTMLInputElement | HTMLTextAreaElement>(max: number | undefined, onChange?: (e: ChangeEvent<E>) => void) {
  const t = useTranslations("common");
  const id = useId();
  const paste = useCutPaste(max);
  const say = () => toast.warning(t("pasteCut", { max: max ?? 0 }), { id });
  return {
    onPaste(e: ClipboardEvent<E>) {
      paste.onPaste(e);
      // A field already full takes nothing from the paste, so no change follows: said at once.
      const el = e.currentTarget;
      const kept = el.value.length - ((el.selectionEnd ?? 0) - (el.selectionStart ?? 0));
      if (max !== undefined && kept >= max && e.clipboardData.getData("text") !== "") say();
    },
    onChange(e: ChangeEvent<E>) {
      onChange?.(e);
      if (paste.changed(e.target.value)) say();
    },
  };
}
