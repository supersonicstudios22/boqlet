import type { ModelScope } from "@ifc-boq/types";

/** "Whole model" or "N scope rules" (review D-34: the same count everywhere a scope is shown). */
export function scopeCount(scope: ModelScope | Record<string, unknown> | null | undefined): number {
  const s = (scope ?? {}) as ModelScope;
  return (s.exclude?.length ?? 0) + (s.include?.length ?? 0);
}

/** The engine's preview of one scope rule (review E-32): `count` and `classes`, or `problem`. */
export interface RulePreview {
  count?: number;
  classes?: { ifcClass: string; count: number }[];
  problem?: string;
}

/** How many classes a rule's preview names before "N more classes". */
export const PREVIEW_CLASSES = 4;

/** What the scope dialog says under one rule (review E-32): still counting, not complete, nothing, or the counts. */
export type RuleView =
  | { kind: "counting" }
  | { kind: "incomplete" }
  | { kind: "nothing" }
  | { kind: "count"; count: number; classes: { ifcClass: string; count: number }[]; more: number };

/**
 * The view of rule `index` of one side from the preview of the scope as typed so far. `current`: the preview is of the
 * draft on screen (else, while the next one loads, it shows "counting").
 */
export function ruleView(rules: readonly RulePreview[] | undefined, index: number, current: boolean): RuleView {
  const rule = current ? rules?.[index] : undefined;
  if (!rule) return { kind: "counting" };
  if (rule.problem !== undefined || rule.count === undefined) return { kind: "incomplete" };
  if (rule.count === 0) return { kind: "nothing" };
  const classes = rule.classes ?? [];
  return { kind: "count", count: rule.count, classes: classes.slice(0, PREVIEW_CLASSES), more: Math.max(0, classes.length - PREVIEW_CLASSES) };
}
