"use client";

import { useRef, useState } from "react";

/**
 * Ticks of a whole section of the server-grouped sheet (a group, or every line the filters leave; review E-30b), by
 * line key, without loading its lines. A section is named by `id` (its path under the filters it was ticked with).
 *
 * The box answers at once (review G-004): a tick shows while its keys are read (`/lines/keys`), and goes back if they
 * can't be read (`load` resolves to null; the caller says why). A section's keys are read once: a run's lines don't
 * change, so a second tick or an untick of a known section applies its keys at once, with no request. Of two ticks of
 * one section while its keys are read, the last one wins.
 */
export function useSectionTicks(checked: ReadonlySet<string>, check: (keys: readonly string[], on: boolean) => void) {
  const [known, setKnown] = useState<ReadonlyMap<string, readonly string[]>>(new Map());
  const [pending, setPending] = useState<ReadonlyMap<string, boolean>>(new Map());
  const latest = useRef(new Map<string, number>());

  const isTicked = (id: string): boolean => {
    const shown = pending.get(id);
    if (shown !== undefined) return shown;
    const keys = known.get(id);
    return !!keys && keys.length > 0 && keys.every((k) => checked.has(k));
  };
  const isLoading = (id: string) => pending.has(id);

  const tick = (id: string, on: boolean, load: () => Promise<readonly string[] | null>) => {
    const keys = known.get(id);
    const attempt = (latest.current.get(id) ?? 0) + 1;
    latest.current.set(id, attempt);
    if (keys) {
      if (pending.has(id)) setPending((m) => without(m, id));
      check(keys, on);
      return;
    }
    setPending((m) => new Map(m).set(id, on));
    void load()
      .catch(() => null)
      .then((loaded) => {
        if (loaded) setKnown((m) => new Map(m).set(id, loaded));
        if (latest.current.get(id) !== attempt) return; // a later tick of this section is on its way
        setPending((m) => without(m, id));
        if (loaded) check(loaded, on);
      });
  };

  return { isTicked, isLoading, tick };
}

function without<V>(map: ReadonlyMap<string, V>, id: string): ReadonlyMap<string, V> {
  const next = new Map(map);
  next.delete(id);
  return next;
}
