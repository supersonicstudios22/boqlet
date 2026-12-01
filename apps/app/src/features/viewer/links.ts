/**
 * Links between BoQ lines and model elements, from the line traces (F07 §3–5; ported from the PoC's
 * `links.ts`, no engine logic here):
 *   line -> elements   trace.elements[].guid; derived "per line" rules have no element rows,
 *                      so they take the elements of their source line (trace.sourceLine)
 *   element -> lines   the reverse, including lines that measure the element's aggregate parent
 *   element -> meshes  SceneIndex parts (a roof is drawn by its slabs)
 * Pure functions: no React, no three.js.
 */
import type { SceneIndex } from "@/api/hooks/viewer";
import { DEFAULT_PALETTE, type ViewerPalette } from "./palette";
import { elementPasses, type ElementFilter } from "@/features/boq-sheet/shared-filter";

/** What links need of a line (a run line, possibly with the sheet's current edits). */
export interface LinkLine {
  key: string;
  ruleKind: "item" | "derived" | "manual";
  source: "measured" | "derived" | "manual" | "flagged";
  quantity: number | null;
  codes: Record<string, { code: string; title: string; path: { code: string; title: string }[] }>;
  trace: { elements: { guid: string; model?: string }[]; sourceLine?: string };
  /** The line carries a person's edit (F06 §6). */
  edited?: boolean;
  /** The rule's line-key values (the material a line is keyed by, review D-54). */
  keys?: Record<string, unknown>;
}

export type SceneElements = SceneIndex["elements"];

export interface Links {
  elementsOf: (key: string) => string[];
  linesOf: (guid: string) => LinkLine[];
  /** The lines that measure this element itself (not through its aggregate parent). */
  directLinesOf: (guid: string) => LinkLine[];
  meshesOf: (guids: Iterable<string>) => Set<string>;
}

export function buildLinks(lines: readonly LinkLine[], elements: SceneElements): Links {
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const memo = new Map<string, string[]>();
  const elementsOf = (line: LinkLine, depth = 0): string[] => {
    const hit = memo.get(line.key);
    if (hit) return hit;
    let guids = [...new Set(line.trace.elements.map((e) => e.guid).filter(Boolean))];
    if (!guids.length && line.trace.sourceLine && depth < 5) {
      const src = byKey.get(line.trace.sourceLine);
      if (src) guids = elementsOf(src, depth + 1);
    }
    memo.set(line.key, guids);
    return guids;
  };
  const lineMap = new Map<string, LinkLine[]>();
  for (const l of lines) for (const g of elementsOf(l)) lineMap.set(g, [...(lineMap.get(g) ?? []), l]);
  const linesOf = (guid: string) => {
    const out: LinkLine[] = [];
    for (let g: string | undefined = guid, n = 0; g && n < 10; g = elements[g]?.parent, n++) out.push(...(lineMap.get(g) ?? []));
    return [...new Set(out)];
  };
  const meshesOf = (guids: Iterable<string>) => {
    const out = new Set<string>();
    for (const g of guids) for (const p of elements[g]?.parts ?? [g]) out.add(p);
    return out;
  };
  return { elementsOf: (key) => (byKey.has(key) ? elementsOf(byKey.get(key)!) : []), linesOf, directLinesOf: (guid) => lineMap.get(guid) ?? [], meshesOf };
}

/** The element a mesh draws: the mesh itself, or the aggregate whose parts include it (picking a roof slab picks the roof). */
export function elementOfMesh(mesh: string, elements: SceneElements, links: Links): string {
  if (links.directLinesOf(mesh).length) return mesh;
  const parent = elements[mesh]?.parent;
  return parent && elements[parent]?.parts?.includes(mesh) ? parent : mesh;
}

/**
 * The elements the shared filter leaves in the model (review D-54, F07 §9): the elements of the lines it leaves
 * (`scope`, null: every line), and of those only the ones of the filtered IFC class and type. Null when nothing narrows.
 */
export function scopedElements(scope: readonly string[] | null, links: Links, elements: SceneElements, filter: ElementFilter | null): Set<string> | null {
  const ef = filter && (filter.ifcClass || filter.typeName) ? filter : null;
  if (!scope && !ef) return null;
  const guids = scope ? new Set(scope.flatMap((k) => links.elementsOf(k))) : new Set(Object.keys(elements));
  if (!ef) return guids;
  return new Set([...guids].filter((g) => elementPasses(elements[g], ef)));
}

/* ---------------------------------------------------------------- colour modes (F07 §5) */

export type ColorMode = "type" | "coverage" | "code" | "source" | "edited" | "model" | "changes";

export interface LegendEntry {
  key: string;
  /** A message key (`viewer.legend.*`) or, for code groups and models, the label itself. */
  label: string;
  translate: boolean;
  color: number;
  /** The elements of this entry (a click selects them). */
  guids: string[];
}

/** The light theme's colours (review C-55: from the design tokens, `palette.ts`); `colorsFor` takes the page's. */
export const COVERAGE_COLORS = DEFAULT_PALETTE.coverage;
export const SOURCE_COLORS = DEFAULT_PALETTE.source;
export const EDITED_COLORS = DEFAULT_PALETTE.edited;
/** F08 §4 / design-guidelines.md: added blue, changed orange, removed (a ghost of the old version) red. */
export const CHANGE_COLORS = DEFAULT_PALETTE.change;

export interface ColorInput {
  mode: ColorMode;
  /** The page's colours (`viewerPalette()`); the light theme's when left out. */
  palette?: ViewerPalette;
  elements: SceneElements;
  links: Links;
  /** Coverage mode: the run's coverage (GET /runs/{id}/coverage). */
  coverage?: { measured: string[]; excluded: string[]; unmatched: string[]; coveredByParent: string[] };
  /** Code mode: the classification to colour by. */
  system?: string;
  /** Model mode: each element's model, and the models' labels in order. */
  modelOf?: (guid: string) => string | undefined;
  models?: { id: string; label: string }[];
  /** Changes mode: the elements a change report found (removed ones are drawn as ghosts, not coloured here). */
  changes?: { added: readonly string[]; changed: readonly string[]; removed: readonly string[] };
}

/** Mesh colours for a mode, and its legend. "type" = the viewer's own colours by IFC class. */
export function colorsFor({ mode, elements, links, coverage, system, modelOf, models, changes, palette = DEFAULT_PALETTE }: ColorInput) {
  const PALETTE = palette.codes;
  const NO_CODE = palette.noCode;
  const colors = new Map<string, number>();
  const groups = new Map<string, LegendEntry>();
  const put = (guid: string, entry: Omit<LegendEntry, "guids">) => {
    for (const m of links.meshesOf([guid])) colors.set(m, entry.color);
    const g = groups.get(entry.key) ?? { ...entry, guids: [] };
    g.guids.push(guid);
    groups.set(entry.key, g);
  };
  if (mode === "type") return { colors, legend: [] as LegendEntry[] };

  if (mode === "coverage") {
    if (!coverage) return { colors, legend: [] as LegendEntry[] };
    for (const k of ["measured", "coveredByParent", "excluded", "unmatched"] as const)
      for (const guid of coverage[k]) put(guid, { key: k, label: `coverage.${k}`, translate: true, color: palette.coverage[k] });
    return { colors, legend: (["measured", "coveredByParent", "excluded", "unmatched"] as const).map((k) => groups.get(k)).filter((g): g is LegendEntry => !!g) };
  }

  if (mode === "changes") {
    if (!changes) return { colors, legend: [] as LegendEntry[] };
    for (const k of ["added", "changed"] as const) for (const guid of changes[k]) put(guid, { key: k, label: `changes.${k}`, translate: true, color: palette.change[k] });
    // Removed elements aren't in the newer models: their entry counts them, and selects nothing.
    if (changes.removed.length) groups.set("removed", { key: "removed", label: "changes.removed", translate: true, color: palette.change.removed, guids: [...changes.removed] });
    return { colors, legend: (["added", "changed", "removed"] as const).map((k) => groups.get(k)).filter((g): g is LegendEntry => !!g) };
  }

  if (mode === "source") {
    for (const guid of Object.keys(elements)) {
      const ls = links.directLinesOf(guid);
      if (!ls.length) continue;
      const k = ls.some((l) => l.edited) ? "edited" : ls.some((l) => l.ruleKind === "item") ? "measured" : "derived";
      put(guid, { key: k, label: `source.${k}`, translate: true, color: palette.source[k] });
    }
    return { colors, legend: (["measured", "derived", "edited"] as const).map((k) => groups.get(k)).filter((g): g is LegendEntry => !!g) };
  }

  if (mode === "edited") {
    // F07 §5 "Edited": elements whose lines carry an edit (F06 §6).
    for (const guid of Object.keys(elements)) {
      const ls = links.directLinesOf(guid);
      if (!ls.length) continue;
      const k = ls.some((l) => l.edited) ? "edited" : "unedited";
      put(guid, { key: k, label: `edited.${k}`, translate: true, color: palette.edited[k] });
    }
    return { colors, legend: (["edited", "unedited"] as const).map((k) => groups.get(k)).filter((g): g is LegendEntry => !!g) };
  }

  if (mode === "model") {
    const order = models ?? [];
    for (const guid of Object.keys(elements)) {
      const m = modelOf?.(guid);
      const i = order.findIndex((x) => x.id === m);
      if (i < 0) continue;
      put(guid, { key: order[i]!.id, label: order[i]!.label, translate: false, color: PALETTE[i % PALETTE.length]! });
    }
    return { colors, legend: order.map((m) => groups.get(m.id)).filter((g): g is LegendEntry => !!g) };
  }

  // Code group: the top-level code of the element's first measured line in the chosen classification.
  const tops: string[] = [];
  for (const guid of Object.keys(elements)) {
    const ls = links.directLinesOf(guid);
    if (!ls.length) continue;
    const line = ls.find((l) => l.ruleKind === "item") ?? ls[0]!;
    const top = system ? line.codes[system]?.path[0] : undefined;
    if (!top) {
      put(guid, { key: "", label: "code.none", translate: true, color: NO_CODE });
      continue;
    }
    if (!tops.includes(top.code)) tops.push(top.code);
    put(guid, { key: top.code, label: `${top.code} ${top.title}`, translate: false, color: PALETTE[tops.indexOf(top.code) % PALETTE.length]! });
  }
  const legend = [...groups.values()].sort((a, b) => (a.key === "" ? 1 : b.key === "" ? -1 : a.key.localeCompare(b.key, undefined, { numeric: true })));
  return { colors, legend };
}
