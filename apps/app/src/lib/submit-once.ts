"use client";

import { useMemo, useRef } from "react";

/**
 * One submit at a time for a form whose button is disabled by `mutation.isPending`. That flag reaches the form with
 * the next render, so a second click before it (a double click) sent the request again: two BoQs (QA BUG-066), a
 * second "Submit for review" answered 409 (QA BUG-090).
 *
 *     if (once.begin()) action.mutate(input, { onSettled: once.end });
 */
export function useSubmitOnce() {
  const busy = useRef(false);
  return useMemo(
    () => ({
      /** True for a submit that may go; false while one is under way. */
      begin: () => {
        if (busy.current) return false;
        busy.current = true;
        return true;
      },
      end: () => {
        busy.current = false;
      },
    }),
    [],
  );
}
