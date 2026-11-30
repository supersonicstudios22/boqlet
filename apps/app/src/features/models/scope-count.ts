import type { ModelScope } from "@ifc-boq/types";

/** "Whole model" or "N scope rules" (review D-34: the same count everywhere a scope is shown). */
export function scopeCount(scope: ModelScope | Record<string, unknown> | null | undefined): number {
  const s = (scope ?? {}) as ModelScope;
  return (s.exclude?.length ?? 0) + (s.include?.length ?? 0);
}
