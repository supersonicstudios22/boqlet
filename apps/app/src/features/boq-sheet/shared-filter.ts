/**
 * The filters the sheet and the 3D view share (review D-54, F07 §9 "one filter bar drives both"): by IFC class and
 * type (from the models' scene index, through each line's elements), by material (the dictionary term a line is
 * keyed by), and "changed since" a saved version (the change report's lines). Pure functions: no React, no three.js.
 *
 * What each filter reads, and only that (rule 6: a view, never a number):
 * - class and type: `SceneIndex.elements[guid].ifcClass | type` of the line's elements; a derived line without
 *   elements of its own takes its source line's (as `links.ts` does);
 * - material: the line's `keys` that hold a material term (a rule keyed by `material`, `layer_material`, or an
 *   expression over them, e.g. `IF(p.roof_breakdown = "layer", material, "")`). A line whose rule does not key by
 *   material has no material here: the scene index carries no material per element (see known limitations);
 * - changed since: the keys of the lines added or changed in the diff of this run against the version's run.
 */

/** The element fields of the scene index the filters read. */
export interface ElementInfo {
  ifcClass?: string;
  type?: string;
}

/** What the filters know about a line beyond its own fields. */
export interface LineFacts {
  classes: ReadonlySet<string>;
  types: ReadonlySet<string>;
}

/** The fields of a line the shared filters read. */
export interface FactLine {
  key: string;
  keys?: Record<string, unknown>;
  trace: { elements: readonly { guid: string }[]; sourceLine?: string };
}

/** Line-key fields that hold a material term (dictionary fields `material` and `layer_material`, F03). */
const MATERIAL_FIELDS = ["material", "layer_material"] as const;
const IDENT = /[A-Za-z_][A-Za-z0-9_.]*/g;

/** Whether a line-key name (a field, `src.material`, or an expression) reads a material term. */
export function isMaterialKey(name: string): boolean {
  for (const token of name.match(IDENT) ?? []) {
    const field = token.split(".").pop()!;
    if ((MATERIAL_FIELDS as readonly string[]).includes(field)) return true;
  }
  return false;
}

/** The material terms a line is keyed by (empty when its rule does not key by material). */
export function materialsOf(line: { keys?: Record<string, unknown> }): string[] {
  const out: string[] = [];
  for (const [name, value] of Object.entries(line.keys ?? {})) {
    if (typeof value !== "string" || !value.trim() || !isMaterialKey(name)) continue;
    if (!out.includes(value)) out.push(value);
  }
  return out;
}

/**
 * Each line's IFC classes and types, from its elements in the scene index (a derived line without elements takes its
 * source line's, up to 5 steps, like `links.ts`). Lines whose elements the index doesn't know get empty sets.
 */
export function lineFacts(lines: readonly FactLine[], elements: Readonly<Record<string, ElementInfo | undefined>>): Map<string, LineFacts> {
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const out = new Map<string, LineFacts>();
  const of = (line: FactLine, depth: number): LineFacts => {
    const hit = out.get(line.key);
    if (hit) return hit;
    let facts: LineFacts;
    if (!line.trace.elements.length && line.trace.sourceLine && depth < 5 && byKey.has(line.trace.sourceLine)) {
      facts = of(byKey.get(line.trace.sourceLine)!, depth + 1);
    } else {
      const classes = new Set<string>();
      const types = new Set<string>();
      for (const e of line.trace.elements) {
        const info = elements[e.guid];
        if (info?.ifcClass) classes.add(info.ifcClass);
        if (info?.type) types.add(info.type);
      }
      facts = { classes, types };
    }
    out.set(line.key, facts);
    return facts;
  };
  for (const l of lines) of(l, 0);
  return out;
}

const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** The values the class, type and material filters offer: those the lines have. */
export function factOptions(lines: readonly FactLine[], facts: ReadonlyMap<string, LineFacts> | null) {
  const classes = new Set<string>();
  const types = new Set<string>();
  const materials = new Set<string>();
  for (const l of lines) {
    for (const m of materialsOf(l)) materials.add(m);
    const f = facts?.get(l.key);
    if (!f) continue;
    for (const c of f.classes) classes.add(c);
    for (const t of f.types) types.add(t);
  }
  return { classes: [...classes].sort(natural), types: [...types].sort(natural), materials: [...materials].sort(natural) };
}

/** The element-level part of the filter (the 3D view shows only the elements of a line that match, review D-54). */
export interface ElementFilter {
  ifcClass?: string;
  typeName?: string;
}

/** Whether an element passes the class and type filters (an element the index doesn't know passes neither). */
export function elementPasses(info: ElementInfo | undefined, f: ElementFilter): boolean {
  if (f.ifcClass && info?.ifcClass !== f.ifcClass) return false;
  if (f.typeName && info?.type !== f.typeName) return false;
  return true;
}

/** The lines a change report found added or changed (removed lines are not in this run's sheet). */
export function changedKeys(changes: readonly { lineKey: string; change: string }[]): Set<string> {
  return new Set(changes.filter((c) => c.change === "added" || c.change === "changed").map((c) => c.lineKey));
}

/** A run the "changed since" filter can compare with: a saved version's run. */
export interface SinceOption {
  runId: string;
  label: string;
}

/** The saved versions (not the working one) with a finished run other than this one, newest first. */
export function sinceOptions(
  revisions: readonly { label: string; number?: number; status: string; currentRun?: { id: string; status: string } | null }[],
  currentRunId: string,
): SinceOption[] {
  const done = (s: string) => s === "complete" || s === "needs_input";
  return [...revisions]
    .filter((r) => r.status !== "draft" && r.currentRun && done(r.currentRun.status) && r.currentRun.id !== currentRunId)
    .sort((a, b) => (b.number ?? 0) - (a.number ?? 0))
    .map((r) => ({ runId: r.currentRun!.id, label: r.label }));
}
