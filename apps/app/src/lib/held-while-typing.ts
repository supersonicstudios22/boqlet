"use client";

import { useEffect, useState } from "react";

/** How long typing must pause before what follows the search catches up (review E-33). */
export const TYPING_PAUSE_MS = 300;

/**
 * `value` as it was before the person started typing `text`, until typing pauses for `delay` ms; any other change
 * to `value` passes at once (review E-33). The BoQ sheet keeps the 3D view beside it on the last settled search, so a
 * key press re-renders the grid only and the model repaints once per pause instead of once per key.
 */
export function useHeldWhileTyping<T>(value: T, text: string, delay = TYPING_PAUSE_MS): T {
  const [settledText, setSettledText] = useState(text);
  const [held, setHeld] = useState(value);
  const typing = text !== settledText;
  // Derived from the previous render (React's "adjusting state when a prop changes"): while not typing, the held
  // value follows `value`, so it is the value from just before the first key.
  if (!typing && held !== value) setHeld(value);
  useEffect(() => {
    if (!typing) return;
    const timer = setTimeout(() => setSettledText(text), delay);
    return () => clearTimeout(timer);
  }, [text, typing, delay]);
  return typing ? held : value;
}
