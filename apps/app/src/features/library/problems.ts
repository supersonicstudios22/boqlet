import type { LibraryFocus, LibraryLinkKind } from "./links";

/**
 * A draft preset's problem as the engine checks it (DEC-420): a stable `code`, its `params` (the question, item,
 * code, entry or meaning it concerns, values, limits) and the engine's English `message`. A draft checked before
 * the codes has the message alone.
 */
export type PresetProblem = { code?: string | null; params?: Record<string, unknown> | null; message: string };

/** A problem in words, and the place in the editor it concerns (a deep link's focus, DEC-418), when it has one. */
export type ShownProblem = { text: string; focus?: LibraryFocus };

type Translate = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean };

type Labelled = { label?: string; title?: string };
type Slot = Labelled & { optionLabels?: Record<string, string> };
type Entry = { id?: string; term?: string; match?: Record<string, unknown> };
type Doc = {
  params?: Record<string, Slot>;
  sections?: (Labelled & { id: string })[];
  setupSteps?: (Labelled & { id: string })[];
  items?: (Labelled & { id: string })[];
  derived?: (Labelled & { id: string })[];
  manual?: (Labelled & { id: string })[];
  terms?: (Labelled & { id: string })[];
  entries?: Entry[];
  codeList?: { codes?: { code: string; title?: string }[] };
};

/** What the labels are read from: the draft document and, for a rule set built on another, the parent (flattened). */
export type ProblemSource = { kind: string; doc: unknown; parent?: unknown };

const str = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v));
const byId = <T extends { id: string }>(list: T[] | undefined, id: string) => list?.find((x) => x.id === id);
const named = (x: Labelled | undefined, id: string) => x?.label?.trim() || x?.title?.trim() || id;

/** An entry's name as the Names editor shows it: the first text it matches (`?name=` takes the raw name). */
export function entryName(entry: Entry | undefined): string | undefined {
  const match = entry?.match;
  if (!match) return undefined;
  for (const key of ["exact", "startsWith", "contains"]) {
    const v = match[key];
    if (typeof v === "string") return v;
    if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  }
  return undefined;
}

/** The editor part a formula's path is in (`items[walls].quantity.expr` → how). */
function partOf(path: string): LibraryFocus["part"] {
  const key = path.replace(/^[a-z]+\[[^\]]*\]\.?/i, "").split(/[.[]/)[0];
  if (key === "description") return "text";
  if (key === "lineKey") return "split";
  if (key === "quantity" || key === "unit" || key === "factor" || key === "rounding") return "how";
  if (key === "select" || key === "where" || key === "if" || key === "from") return "what";
  return undefined;
}

/**
 * A preset problem in words (DEC-420), naming questions, items, codes and meanings by their labels from the draft,
 * with the place it concerns. A code without words here (or whose params don't fit) shows the engine's English.
 */
export function describeProblem(problem: PresetProblem, source: ProblemSource, t: Translate): ShownProblem {
  const code = problem.code ?? "";
  const p = problem.params ?? {};
  if (!code || !t.has(code)) return { text: problem.message };
  const doc = (source.doc ?? {}) as Doc;
  const parent = (source.parent ?? {}) as Doc;
  const classification = (source.doc ?? {}) as Doc;

  const slot = (k: string): Slot | undefined => doc.params?.[k] ?? parent.params?.[k];
  const question = (k: unknown) => named(slot(str(k)), str(k));
  const item = (id: unknown) => {
    const all = [...(doc.items ?? []), ...(doc.derived ?? []), ...(doc.manual ?? []), ...(parent.items ?? []), ...(parent.derived ?? []), ...(parent.manual ?? [])];
    return named(all.find((x) => x.id === str(id)), str(id));
  };
  const codeLabel = (c: unknown) => {
    const found = classification.codeList?.codes?.find((x) => x.code === str(c));
    return found?.title?.trim() ? `${found.code} ${found.title.trim()}` : str(c);
  };
  const meaning = (id: unknown) => named(byId(doc.terms, str(id)), str(id));
  const entry = (id: unknown) => doc.entries?.find((e) => e.id === str(id));
  const name = (id: unknown) => entryName(entry(id)) ?? str(id);

  let values: Record<string, string | number> = {};
  let focus: LibraryFocus | undefined;
  const q = p.question !== undefined ? str(p.question) : undefined;
  switch (code) {
    case "schema":
      values = { path: str(p.path), problem: str(p.problem) };
      break;
    case "formula_syntax":
    case "regex_invalid": {
      const id = str(p.id);
      const collection = str(p.collection);
      let owner = "";
      if (id && (collection === "items" || collection === "derived" || collection === "manual")) {
        owner = item(id);
        focus = { item: id, part: partOf(str(p.path)) };
      } else if (id && collection === "entries") {
        owner = name(id);
        focus = { name: entryName(entry(id)) };
      } else if (id && collection === "terms") {
        owner = meaning(id);
        focus = { meaning: id };
      } else if (id) owner = id;
      values = { owner, hasOwner: owner ? "true" : "false", problem: str(p.problem) };
      break;
    }
    case "extends_unknown":
      values = { parent: str(p.parent) };
      break;
    case "rule_set_unreadable":
    case "ids_unreadable":
      values = { problem: str(p.problem) };
      break;
    case "derived_source_missing":
      values = { item: item(p.item), source: str(p.source) };
      focus = { item: str(p.item), part: "what" };
      break;
    case "question_undefined":
      values = { owner: q !== undefined ? question(q) : item(p.item), param: str(p.param) };
      focus = q !== undefined ? { question: q } : { item: str(p.item) };
      break;
    case "unit_unknown":
    case "unit_dimension":
      values = { item: item(p.item), unit: str(p.unit), units: Array.isArray(p.units) ? p.units.map(str).join(", ") : "" };
      focus = { item: str(p.item), part: "how" };
      break;
    case "setup_step_empty":
      values = { step: named(byId(doc.setupSteps ?? parent.setupSteps, str(p.step)), str(p.step)) };
      break;
    case "setup_step_unknown":
      values = { question: question(q), step: str(p.step) };
      focus = { question: q };
      break;
    case "section_unknown":
      values = { question: question(q), section: str(p.section) };
      focus = { question: q };
      break;
    case "answer_not_option": {
      const labels = slot(str(q))?.optionLabels ?? {};
      const options = Array.isArray(p.options) ? p.options.map((o) => labels[str(o)] ?? str(o)) : [];
      values = { question: question(q), value: labels[str(p.value)] ?? str(p.value), options: options.join(", ") };
      focus = { question: q };
      break;
    }
    case "answer_out_of_range": {
      const hasMin = p.min !== null && p.min !== undefined;
      const hasMax = p.max !== null && p.max !== undefined;
      values = { question: question(q), value: str(p.value), min: str(p.min), max: str(p.max), bounds: hasMin && hasMax ? "both" : hasMin ? "min" : "max" };
      focus = { question: q };
      break;
    }
    case "setup_skip_needs_switch":
    case "question_new_untyped":
    case "answer_not_number":
    case "answer_not_yes_no":
    case "answer_not_text":
    case "answer_formula_syntax":
    case "choice_formula_syntax":
      values = { question: question(q), value: str(p.value), choice: str(p.choice), problem: str(p.problem) };
      focus = { question: q };
      break;
    case "meaning_broader_unknown":
      values = { meaning: meaning(p.meaning), broader: str(p.broader) };
      focus = { meaning: str(p.meaning) };
      break;
    case "entry_meaning_unknown":
      values = { name: name(p.entry), meaning: str(p.meaning) };
      focus = { name: entryName(entry(p.entry)) };
      break;
    case "entry_duplicate":
      values = { name: name(p.entry) };
      focus = { name: entryName(entry(p.entry)) };
      break;
    case "contradiction_block_below_warn":
      values = { block: str(p.block), warn: str(p.warn) };
      break;
    case "storey_tolerance_negative":
    case "duplicate_overlap_range":
      values = { value: str(p.value) };
      break;
    case "item_text_syntax":
    case "item_text_field":
    case "code_no_title":
    case "code_duplicate":
    case "code_parent_missing":
      values = { code: codeLabel(p.code), blank: str(p.blank), problem: str(p.problem), field: str(p.field), parent: str(p.parent) };
      focus = { code: str(p.code) };
      break;
    case "map_code_list_mismatch":
      values = { mapCodeList: str(p.mapCodeList), codeList: str(p.codeList) };
      break;
    case "map_code_missing":
    case "unmapped_code_missing":
      values = { code: str(p.code) };
      break;
  }
  try {
    const text = t(code, values);
    // next-intl returns the key (or its path) when a value is missing: show the engine's English instead.
    if (!text || text === code || text.endsWith(`.${code}`)) return { text: problem.message };
    return { text, focus: focus && Object.values(focus).some(Boolean) ? focus : undefined };
  } catch {
    return { text: problem.message };
  }
}

/** The kinds whose editors take a deep link (DEC-418); others show the problem without one. */
export function linkKind(kind: string): LibraryLinkKind | null {
  return kind === "rule_set" || kind === "classification" || kind === "dictionary" ? kind : null;
}

/**
 * A draft's problems with their codes when the server gave them for every problem (same order as the messages),
 * else the messages alone.
 */
export function withDetails(problems: string[], details: PresetProblem[] | null | undefined): PresetProblem[] {
  return details && details.length === problems.length ? details : problems.map((message) => ({ message }));
}
