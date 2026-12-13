/**
 * Where a line's text comes from, and the stored forms "Rename for every BoQ" writes (ease-of-use plan §5.3,
 * DEC-415). Pure and tested: nothing here evaluates a formula (CLAUDE.md rule 4); the templates are only taken apart
 * into their pieces and written again, the engine renders them (`templates.py`).
 */
import type { SheetLine } from "./edits";

/** What the Description cell shows: an edit in this BoQ, the item text of a code, the BoQ item's line text, or a line entered by hand. */
export type TextOrigin = "edited" | "itemText" | "rule" | "manual";

/** The same order as `shownDescription` (model.ts): an edited description, else the item text in `system`, else the line text. */
export function textOrigin(line: Pick<SheetLine, "codes" | "ruleKind"> & { edit?: { fields: readonly string[] } }, system: string | null): TextOrigin {
  if (line.edit?.fields.includes("description")) return "edited";
  if (system && line.codes[system]?.text) return "itemText";
  return line.ruleKind === "manual" ? "manual" : "rule";
}

const BLANK = /\{([^{}]+)\}/g;

export type TemplatePiece = { text: string } | { blank: string; source: string };

/** A template's literal text and blanks, as the engine splits it (`templates.py` BLANK; `expr:` taken off a blank's source). */
export function templatePieces(template: string): TemplatePiece[] {
  const out: TemplatePiece[] = [];
  let last = 0;
  for (const m of template.matchAll(BLANK)) {
    if (m.index! > last) out.push({ text: template.slice(last, m.index) });
    out.push({ blank: m[0], source: m[1]!.trim().replace(/^expr:/, "").trim() });
    last = m.index! + m[0].length;
  }
  if (last < template.length) out.push({ text: template.slice(last) });
  return out;
}

/** The plain field names a template's blanks read (`p.` answers, functions and string literals left out), in order. */
export function templateFields(template: string): string[] {
  const out: string[] = [];
  for (const piece of templatePieces(template)) {
    if (!("blank" in piece)) continue;
    const source = piece.source.replace(/"(?:[^"\\]|\\.)*"/g, " ");
    for (const m of source.matchAll(/(?<![\w.])([A-Za-z_][A-Za-z0-9_]*)(?![\w.(])/g)) {
      const name = m[1]!;
      if (/^(AND|OR|NOT|NULL|null|true|false|TRUE|FALSE|p)$/.test(name)) continue;
      if (!out.includes(name)) out.push(name);
    }
  }
  return out;
}

/** A literal as an expression string (expr.py escapes: \" \\ \n \t). */
const quoted = (text: string) => `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;

/** What a line prints where the type has a meaning: its label (a blank reading `element_type` prints the label, E-14). */
export const MEANING_PIECE = '{expr: IF(element_type = NULL, "", element_type)}';
const wrap = (expr: string) => `{expr: IF(element_type = NULL, ${expr}, "")}`;
const readsStorey = (source: string) => /(?<![\w.])storey(?![\w(])/.test(source);

/** Whether a line text already prints the meaning first (written by `meaningFirst`). */
export function printsMeaning(template: string): boolean {
  return template.startsWith(MEANING_PIECE);
}

/**
 * DEC-415: a BoQ item's line text that prints the meaning of the type where it has one, and the old text otherwise.
 * Every piece is wrapped in `IF(element_type = NULL, piece, "")` (a literal as a quoted string, `{expr: E}` as E, `{name}`
 * as name) except a trailing storey piece (and, before a plain `{storey}`, the literal that leads to it), which stays
 * as it is; `IF(element_type = NULL, "", element_type)` comes first. A text that already has this form is returned
 * unchanged. null when the text can't be written this way (a brace in its literal text).
 */
export function meaningFirst(template: string): string | null {
  if (printsMeaning(template)) return template;
  const pieces = templatePieces(template);
  if (pieces.some((p) => "text" in p && /[{}]/.test(p.text))) return null;
  // The trailing storey piece: the last blank, when it reads the storey and only literal text (if any) follows.
  let keepFrom = pieces.length;
  let lastBlank = -1;
  pieces.forEach((p, i) => {
    if ("blank" in p) lastBlank = i;
  });
  if (lastBlank >= 0) {
    const last = pieces[lastBlank] as { blank: string; source: string };
    if (readsStorey(last.source)) {
      keepFrom = lastBlank;
      // "Wall {type_name}, {storey}": the ", " before a storey that always prints goes with it.
      const before = pieces[lastBlank - 1];
      if (last.source === "storey" && before && "text" in before) keepFrom = lastBlank - 1;
    }
  }
  const body = pieces.slice(0, keepFrom).map((p) => {
    if ("text" in p) return wrap(quoted(p.text));
    return wrap(p.source);
  });
  const kept = pieces.slice(keepFrom).map((p) => ("text" in p ? p.text : p.blank));
  return MEANING_PIECE + body.join("") + kept.join("");
}

/** The name fields "Merge them into one line" folds together: their line-key parts give way to the meaning. */
const NAME_KEYS = new Set(["family_name", "type_name"]);

/**
 * DEC-415 "Merge them into one line": the item's line key with `family_name` and `type_name` wrapped as
 * `IF(element_type = NULL, x, "")` and `element_type` added, so types with one meaning share a line. Unchanged when
 * it already has that form.
 */
export function mergedLineKey(lineKey: readonly string[]): string[] {
  if (lineKey.includes("element_type")) return [...lineKey];
  return [...lineKey.map((k) => (NAME_KEYS.has(k) ? `IF(element_type = NULL, ${k}, "")` : k)), "element_type"];
}

/** Whether a line text's pieces read the model's type name (the Rename for every BoQ needs one to give a name to). */
export function readsTypeName(template: string): boolean {
  return templatePieces(template).some((p) => "blank" in p && /(?<![\w.])(type_name|family_name)(?![\w(])/.test(p.source));
}

/** "Door 2, Door T2, Level 1" → the trailing ", Level 1" when the line's text ends with its storey. */
export function storeySuffix(description: string, storey: string | undefined): string {
  if (!storey) return "";
  const tail = `, ${storey}`;
  return description.endsWith(tail) ? tail : "";
}

/** The element kind's meaning id for an IFC class, when the dictionaries define one: IfcDoor → `door`, IfcWallStandardCase → `wall`. */
export function kindMeaning(ifcClass: string | undefined, terms: ReadonlyMap<string, { category?: string }>): string | undefined {
  if (!ifcClass) return undefined;
  const bare = ifcClass.replace(/^Ifc/, "").replace(/StandardCase$|ElementedCase$/, "");
  const snake = bare.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
  for (const id of [snake, snake.split("_")[0]!]) {
    const term = terms.get(id);
    if (term && (term.category === undefined || term.category === "element_type")) return id;
  }
  return undefined;
}
