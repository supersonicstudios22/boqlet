import { useEffect, useState } from "react";

/**
 * The value after it has stopped changing for `ms` milliseconds: typing in a search box or an
 * editor asks the server once, not on every key. The one debounce in the app (N-34, E-37).
 *
 * Changes are compared with `Object.is`, so pass a primitive (a string, or a key built with
 * `JSON.stringify`): an object made anew on every render would restart the timer on every render.
 */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return settled;
}
