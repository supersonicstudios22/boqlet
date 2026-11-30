import type { Schemas } from "@ifc-boq/api";

type Summary = Schemas["ModelSummary"];

export interface CompareRow {
  /** `elements` | `openings` | `spaces` | `storeys` for the totals; an IFC class or a check code otherwise. */
  key: string;
  from: number;
  to: number;
}

export interface SummaryComparison {
  totals: CompareRow[];
  /** Classes whose count differs, largest change first. */
  classes: CompareRow[];
  /** Classes present in either version with the same count (shown as a count, review C-12). */
  classesUnchanged: number;
  /** Check codes whose count differs, largest change first. */
  checks: CompareRow[];
  checksUnchanged: number;
}

function changed(from: Record<string, number>, to: Record<string, number>) {
  const rows: CompareRow[] = [];
  let same = 0;
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const row = { key, from: from[key] ?? 0, to: to[key] ?? 0 };
    if (row.from === row.to) same += 1;
    else rows.push(row);
  }
  rows.sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || a.key.localeCompare(b.key));
  return { rows, same };
}

/**
 * Review D-32: two versions' input-check summaries side by side, what the model page's "Compare" shows. Counts from
 * the parse, not quantities: the change report of a BoQ (F08) says what moved in the bill.
 */
export function compareSummaries(from: Summary, to: Summary): SummaryComparison {
  const totals: CompareRow[] = [
    { key: "elements", from: from.elementCount, to: to.elementCount },
    { key: "openings", from: from.openingCount ?? 0, to: to.openingCount ?? 0 },
    { key: "spaces", from: from.spaceCount ?? 0, to: to.spaceCount ?? 0 },
    { key: "storeys", from: from.storeys?.length ?? 0, to: to.storeys?.length ?? 0 },
  ];
  const classes = changed(from.byClass, to.byClass);
  const checks = changed(from.checks, to.checks);
  return { totals, classes: classes.rows, classesUnchanged: classes.same, checks: checks.rows, checksUnchanged: checks.same };
}
