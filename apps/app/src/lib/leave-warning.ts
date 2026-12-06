"use client";

import { useEffect } from "react";

/**
 * While `active`, the browser asks before the page is left (a reload, a closed tab, Back to another site):
 * for work that leaving would stop or lose, such as an upload on its way (QA BUG-089). The browser words the
 * question itself. Moving inside the app doesn't unload the page, so nothing is asked there.
 */
export function useLeaveWarning(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [active]);
}
