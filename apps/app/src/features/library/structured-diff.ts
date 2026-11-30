/**
 * Review D-35 (F10 §5): two versions of a preset compared by what a library editor recognises: the rules, codes,
 * entries, terms and slots each added, removed or changed (with the fields that changed), and the document's other
 * settings. The same for every kind, read from the document's shape: a list of objects with an `id` (or `code`)
 * is matched by it, an object of objects (`params`, `lineKeyWords`) by key, anything else is one setting. The
 * line-by-line JSON diff (`json-diff.ts`) stays underneath for the detail.
 */

export type EntryChange = "added" | "removed" | "changed";

export interface EntryDiff {
  id: string;
  /** The entry's own name for people (`name`, `title` or `label`), from the newer side when there is one. */
  label?: string;
  change: EntryChange;
  /** For a changed entry: its top-level fields that differ, sorted. */
  fields?: string[];
}

export interface SectionDiff {
  /** The document key: `items`, `codes`, `entries`, `terms`, `params`… */
  key: string;
  entries: EntryDiff[];
  /** Entries present in both versions and equal (shown as a count, review C-12). */
  unchanged: number;
}

export interface StructuredDiff {
  sections: SectionDiff[];
  /** Top-level keys that are not collections and differ (`name`, `scope`, `meta`…), sorted. */
  settings: string[];
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const ID_FIELDS = ["id", "code", "key"] as const;
/** Keys that never count as a change of their own: versions and ids move with every publish. */
const IGNORED = new Set(["version", "schemaVersion"]);

function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
}

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

function idField(list: unknown[]): string | null {
  if (list.length === 0 || !list.every(isObj)) return null;
  for (const f of ID_FIELDS) if (list.every((x) => typeof (x as Obj)[f] === "string")) return f;
  return null;
}

function label(entry: unknown): string | undefined {
  if (!isObj(entry)) return undefined;
  for (const f of ["name", "title", "label"]) if (typeof entry[f] === "string" && entry[f]) return entry[f] as string;
  return undefined;
}

function compareKeyed(a: Map<string, unknown>, b: Map<string, unknown>): Omit<SectionDiff, "key"> {
  const entries: EntryDiff[] = [];
  let unchanged = 0;
  for (const [id, before] of a) {
    if (!b.has(id)) entries.push({ id, label: label(before), change: "removed" });
  }
  for (const [id, after] of b) {
    if (!a.has(id)) {
      entries.push({ id, label: label(after), change: "added" });
      continue;
    }
    const before = a.get(id);
    if (same(before, after)) {
      unchanged += 1;
      continue;
    }
    const fields = isObj(before) && isObj(after) ? [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((f) => !same(before[f], after[f])).sort() : [];
    entries.push({ id, label: label(after), change: "changed", fields });
  }
  const order: Record<EntryChange, number> = { added: 0, changed: 1, removed: 2 };
  entries.sort((x, y) => order[x.change] - order[y.change] || x.id.localeCompare(y.id));
  return { entries, unchanged };
}

/** How a top-level value is compared: as a collection keyed by a field, as an object of objects, or as one setting. */
function collection(a: unknown, b: unknown): Map<string, unknown>[] | null {
  const lists = [a ?? [], b ?? []];
  if (lists.every(Array.isArray)) {
    const both = [...(lists[0] as unknown[]), ...(lists[1] as unknown[])];
    const field = idField(both);
    if (!field) return null;
    return (lists as Obj[][]).map((list) => new Map(list.map((x) => [x[field] as string, x])));
  }
  const objs = [a ?? {}, b ?? {}];
  if (objs.every(isObj) && [...Object.values(objs[0] as Obj), ...Object.values(objs[1] as Obj)].some(isObj) && [...Object.values(objs[0] as Obj), ...Object.values(objs[1] as Obj)].every(isObj)) {
    return (objs as Obj[]).map((o) => new Map(Object.entries(o)));
  }
  return null;
}

/**
 * A nested object that is not a collection (a classification's `codeList` and `map`) is looked into, its keys
 * named by path (`codeList.codes`, `map.rules`), two levels deep.
 */
export function structuredDiff(older: unknown, newer: unknown, prefix = "", depth = 0): StructuredDiff {
  const a = isObj(older) ? older : {};
  const b = isObj(newer) ? newer : {};
  const sections: SectionDiff[] = [];
  const settings: string[] = [];
  for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (IGNORED.has(key)) continue;
    const path = prefix + key;
    const maps = collection(a[key], b[key]);
    if (maps) {
      const result = compareKeyed(maps[0]!, maps[1]!);
      if (result.entries.length || result.unchanged) sections.push({ key: path, ...result });
    } else if (same(a[key], b[key])) {
      continue;
    } else if (depth < 1 && (isObj(a[key]) || a[key] === undefined) && (isObj(b[key]) || b[key] === undefined)) {
      const inner = structuredDiff(a[key], b[key], `${path}.`, depth + 1);
      sections.push(...inner.sections);
      settings.push(...inner.settings);
    } else {
      settings.push(path);
    }
  }
  return { sections, settings };
}
