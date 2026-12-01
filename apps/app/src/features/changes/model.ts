import type { DiffLineQuery, ElementChange, LineChange } from "@/api/hooks/diffs";

/** F08 §4 filters of the lines table: change type, |Δ%| at or above a threshold (default 1 %), group. */
export interface ChangeFilters {
  change?: "added" | "removed" | "changed";
  /** Changed lines below this |Δ%| are hidden; added and removed lines always pass. */
  minDeltaPct: number;
  /** A top-level code of the grouping system ("" = lines without one). */
  group?: string;
}

export const DEFAULT_THRESHOLD = 1;

const sideOf = (l: LineChange) => (l.after ?? l.before)!;

/**
 * A changed line as it is shown (review E-07, D-09): in the project's display unit when every side present carries
 * the same `display` unit (an imperial project), else in the unit it is measured in. Δ is the difference of the shown
 * values; nothing is converted here.
 */
export function shownChange(l: Pick<LineChange, "before" | "after" | "delta">): { unit: string; before: number | null; after: number | null; delta: number | null } {
  const sides = [l.before, l.after].filter((s): s is NonNullable<typeof s> => !!s);
  const unit = sides[0]?.display?.unit;
  if (unit && sides.every((s) => s.display?.unit === unit)) {
    const before = l.before ? (l.before.display?.quantity ?? null) : null;
    const after = l.after ? (l.after.display?.quantity ?? null) : null;
    const delta = l.delta === null || l.delta === undefined ? null : (after ?? 0) - (before ?? 0);
    return { unit, before, after, delta };
  }
  return { unit: sides[0]?.unit ?? "", before: l.before?.quantity ?? null, after: l.after?.quantity ?? null, delta: l.delta ?? null };
}

/** The line's top-level group in a classification (as the sheet groups it), or "" when it has none. */
export function groupOf(l: LineChange, system: string | null): { code: string; title: string } | null {
  if (!system) return null;
  const codes = sideOf(l).codes as Record<string, { path?: { code: string; title: string }[] }> | undefined;
  return codes?.[system]?.path?.[0] ?? null;
}

/**
 * An edited line's engine value under the edit, before and after (BR-09, TF-093): its shown quantity
 * is the person's, but the models still moved under it. Null when neither run carries one or it didn't move.
 */
export function engineChange(l: LineChange): { before: number | null; after: number | null; delta: number | null } | null {
  if (l.before?.engineQuantity === undefined && l.after?.engineQuantity === undefined) return null;
  // a side without an edit: its quantity is the engine's (an edit made in one run only moved the shown value)
  const before = l.before ? (l.before.engineQuantity ?? l.before.quantity) : undefined;
  const after = l.after ? (l.after.engineQuantity ?? l.after.quantity) : undefined;
  if (before === after) return null;
  const b = before ?? null;
  const a = after ?? null;
  return { before: b, after: a, delta: b !== null && a !== null ? a - b : null };
}

/** |Δ%| of the engine value under an edit; Infinity when it appears or goes. */
function enginePct(l: LineChange): number {
  const e = engineChange(l);
  if (!e) return 0;
  if (e.before === null || e.after === null || e.delta === null) return Infinity;
  return e.before === 0 ? (e.delta === 0 ? 0 : Infinity) : Math.abs((e.delta / e.before) * 100);
}

/** A changed line whose quantity (and engine value under an edit) moved, but by less than the threshold: kept out by default. */
export function passes(l: LineChange, f: ChangeFilters, system: string | null): boolean {
  if (f.change && l.change !== f.change) return false;
  if (l.change === "changed" && l.deltaPct !== null && l.deltaPct !== undefined && Math.abs(l.deltaPct) < f.minDeltaPct && l.delta !== null && sameText(l) && enginePct(l) < f.minDeltaPct) return false;
  if (f.group !== undefined && (groupOf(l, system)?.code ?? "") !== f.group) return false;
  return true;
}

/**
 * Changed lines the threshold alone keeps out (review C-12): the summary's "Lines changed" counts every
 * changed line, so it says how many of them the table hides ("2 changed (1 under 1 % hidden)").
 */
export function hiddenByThreshold(lines: readonly LineChange[], minDeltaPct: number): number {
  return lines.filter((l) => l.change === "changed" && !passes(l, { minDeltaPct }, null)).length;
}

/** A changed line with the same description and unit (only its quantity moved). */
const sameText = (l: LineChange) => l.before?.description === l.after?.description && l.before?.unit === l.after?.unit;

/** The lines under their groups, in the report's order (groups in order of first appearance). */
export function groupLines(lines: readonly LineChange[], system: string | null) {
  const groups = new Map<string, { code: string; title: string; lines: LineChange[] }>();
  for (const l of lines) {
    const g = groupOf(l, system);
    const key = g?.code ?? "";
    const entry = groups.get(key) ?? { code: key, title: g?.title ?? "", lines: [] };
    entry.lines.push(l);
    groups.set(key, entry);
  }
  return [...groups.values()];
}

/** Top-level groups present in the report, for the group filter. */
export function groupsIn(lines: readonly LineChange[], system: string | null) {
  return groupLines(lines, system).map(({ code, title, lines: ls }) => ({ code, title, count: ls.length }));
}

export interface Candidate {
  runId: string;
  kind: "saved" | "earlier" | "boq";
  /** Saved version label, other BoQ's name; earlier runs carry their time. */
  label: string;
  at: string;
}

/**
 * What the current run can be compared with (F08 §3, §6): the saved versions' frozen runs, the working
 * version's earlier finished runs, and the current runs of the project's other BoQs. The default is the
 * run of `basedOnRevisionId` (the last saved version), else nothing: the person picks.
 */
export function candidates(input: {
  currentRunId: string;
  revisions: { id: string; label: string; status: string; currentRun?: { id: string; status: string; createdAt: string; finishedAt?: string } | null }[];
  runs: { id: string; status: string; createdAt: string; finishedAt?: string }[];
  otherBoqs: { name: string; currentRun?: { id: string; status: string; createdAt: string; finishedAt?: string } | null }[];
  basedOnRevisionId?: string | null;
}): { list: Candidate[]; defaultRunId: string | null } {
  const done = (s: string) => s === "complete" || s === "needs_input";
  const list: Candidate[] = [];
  const seen = new Set([input.currentRunId]);
  const add = (c: Candidate) => {
    if (seen.has(c.runId)) return;
    seen.add(c.runId);
    list.push(c);
  };
  for (const r of input.revisions)
    if (r.status !== "draft" && r.currentRun && done(r.currentRun.status)) add({ runId: r.currentRun.id, kind: "saved", label: r.label, at: r.currentRun.finishedAt ?? r.currentRun.createdAt });
  for (const r of input.runs) if (done(r.status)) add({ runId: r.id, kind: "earlier", label: "", at: r.finishedAt ?? r.createdAt });
  for (const b of input.otherBoqs) if (b.currentRun && done(b.currentRun.status)) add({ runId: b.currentRun.id, kind: "boq", label: b.name, at: b.currentRun.finishedAt ?? b.currentRun.createdAt });
  const based = input.revisions.find((r) => r.id === input.basedOnRevisionId)?.currentRun;
  return { list, defaultRunId: based && based.id !== input.currentRunId && done(based.status) ? based.id : null };
}

/** One line of a changed element, before and after (F07 §9: clicking a changed element in the Changes tab). */
export interface ElementLineChange {
  key: string;
  description: string;
  unit: string;
  change: LineChange["change"] | "unchanged";
  before: number | null;
  after: number | null;
  delta: number | null;
}

/**
 * The lines an element of the report feeds in either run (its `lineKeys`), with their quantities before
 * and after and the delta from the report; a line the report doesn't list is unchanged, with its
 * quantity in the newer run (`current`).
 */
export function elementLineChanges(
  guid: string,
  elements: readonly ElementChange[],
  lines: readonly LineChange[],
  current: ReadonlyMap<string, { description: string; unit: string; quantity: number | null; display?: { unit: string; quantity: number | null } }>,
): ElementLineChange[] {
  const keys = [...new Set(elements.filter((e) => e.guid === guid).flatMap((e) => e.lineKeys ?? []))];
  const byKey = new Map(lines.map((l) => [l.lineKey, l]));
  return keys.flatMap((key): ElementLineChange[] => {
    const l = byKey.get(key);
    if (l) {
      const side = sideOf(l);
      return [{ key, description: side.description ?? key, change: l.change, ...shownChange(l) }];
    }
    const now = current.get(key);
    const shown = now?.display ?? (now ? { unit: now.unit, quantity: now.quantity } : null);
    return now && shown ? [{ key, description: now.description, unit: shown.unit, change: "unchanged", before: shown.quantity, after: shown.quantity, delta: shown.quantity === null ? null : 0 }] : [];
  });
}

/** The table's filters as the server's (review E-30b): the same lines `passes` leaves in the browser. */
export function diffQuery(filters: ChangeFilters, system: string | null): DiffLineQuery {
  return {
    ...(filters.change ? { change: filters.change } : {}),
    minDeltaPct: filters.minDeltaPct,
    ...(system ? { groupBy: system, ...(filters.group !== undefined ? { group: filters.group } : {}) } : {}),
  };
}

/** The lines the picked elements feed in either run (the report's `lineKeys`), at most 100 (one request). */
export function lineKeysOf(guids: readonly string[], elements: readonly ElementChange[]): string[] {
  const picked = new Set(guids);
  return [...new Set(elements.filter((e) => picked.has(e.guid)).flatMap((e) => e.lineKeys ?? []))].slice(0, 100);
}
