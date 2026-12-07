import type { EditBatch, LineOverride, LineOverrideInput } from "@/api/hooks/edits";

/**
 * My edits that are sent and not answered yet, and what other people saved to the same lines meanwhile (F06 §14,
 * BR-29: the later edit wins and the earlier editor is told). QA BUG-033: the sheet looked for my edit in the undo
 * stack, where a batch arrives only once its request has resolved; an event that came first (two saves of one line
 * within half a second) found nothing and was dropped, so nobody was told.
 *
 * The event alone doesn't say whose save landed last: the two requests are serialised by the server, and the other
 * person's event can arrive before or after my own answer whichever way it went. So an event for a line in flight is
 * remembered, and when my request has resolved the line's override is read again and `landedAfterMine` decides.
 */
export interface InFlightEdits {
  /** A batch is about to be sent: its lines are mine, in flight. Returns the handle to `finish` it with. */
  start(apply: EditBatch): InFlightBatch;
  /** Someone else's `boq.line_edited`: remembered for the lines in flight. True when any of its lines is. */
  noticed(event: { lineKeys: readonly string[]; by: { id: string; name: string } }): boolean;
  /** My request resolved: per line, the last person whose save was noticed while it was out, with what I sent. */
  finish(batch: InFlightBatch): Map<string, { by: { id: string; name: string }; mine: LineOverrideInput | null }>;
}
export type InFlightBatch = { readonly mine: ReadonlyMap<string, LineOverrideInput | null> };

export function inFlightEdits(): InFlightEdits {
  const out = new Set<InFlightBatch>();
  const seen = new Map<InFlightBatch, Map<string, { id: string; name: string }>>();
  return {
    start(apply) {
      const mine = new Map<string, LineOverrideInput | null>();
      for (const o of apply.overrides ?? []) mine.set(o.lineKey, o);
      for (const k of apply.removeOverrideLineKeys ?? []) mine.set(k, null);
      const batch = { mine };
      out.add(batch);
      seen.set(batch, new Map());
      return batch;
    },
    noticed(event) {
      let any = false;
      for (const batch of out) {
        for (const key of event.lineKeys) {
          if (!batch.mine.has(key)) continue;
          seen.get(batch)!.set(key, event.by);
          any = true;
        }
      }
      return any;
    },
    finish(batch) {
      const noticed = seen.get(batch) ?? new Map<string, { id: string; name: string }>();
      out.delete(batch);
      seen.delete(batch);
      return new Map([...noticed].map(([key, by]) => [key, { by, mine: batch.mine.get(key) ?? null }]));
    },
  };
}

/**
 * Whether the other person's save of a line landed after mine, from the override as it is now (`createdBy` is its
 * last writer; no override means the line was restored). Mine landed last when the override is mine, or when I
 * restored the line and it is still restored.
 */
export function landedAfterMine(now: Pick<LineOverride, "createdBy"> | undefined, mine: LineOverrideInput | null, myId: string | undefined): boolean {
  if (now === undefined) return mine !== null;
  return now.createdBy?.id !== myId;
}
