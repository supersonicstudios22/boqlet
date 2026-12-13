/**
 * Line texts and item texts as words and value pills (ease-of-use plan §5.5, DEC-417): a template such as
 * `Door{expr: IF(family_name = NULL, "", " " + family_name)}{expr: IF(p.lines_by_storey, ", " + storey, "")}` is
 * read as the text "Door", a pill *Family name (when filled in)* and a pill *Storey (when "Lines per storey" is
 * yes)*, and written back in the same stored forms.
 *
 * Only a few shapes are understood, the ones the editors write and the shipped rule sets use; any other blank is a
 * "formula" piece kept exactly as stored. Nothing is evaluated here: the engine fills the blanks (CLAUDE.md rule 4).
 * The blank syntax is the engine's (`engine/ifc_boq/templates.py`): `{name}`, `{name*1000}`, `{expr: …}`, no braces
 * inside a blank.
 */

/** What a pill prints: a value of the line (a field, `p.<slot>`), or a fixed text (DEC-415's old pieces). */
export type PillValue = { kind: "field"; path: string; label?: boolean; mm?: boolean } | { kind: "literal"; text: string };

export interface Pill {
  kind: "pill";
  value: PillValue;
  /** Printed before the value, and only when the value is printed (`", "`). */
  sep: string;
  /** Left out when the value is empty: `IF(x = NULL, "", sep + x)`. */
  skipEmpty?: boolean;
  /** Printed only when this yes/no question is yes: `IF(p.q, sep + x, "")`. */
  when?: string;
  /** Printed only when the type has no name of the firm's (DEC-415): `IF(element_type = NULL, piece, "")`. */
  noOwnName?: boolean;
  /** The blank as stored, braces included. */
  raw: string;
}
export interface TextPiece {
  kind: "text";
  text: string;
}
/** A blank the parser doesn't understand, kept as stored. */
export interface FormulaPiece {
  kind: "formula";
  raw: string;
  /** The expression inside the braces (without `expr:`). */
  expr: string;
}
export type Piece = TextPiece | Pill | FormulaPiece;

const BLANK = /\{([^{}]+)\}/g;
const PATH = /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/;
const STRING = /^"((?:[^"\\]|\\.)*)"$/;
const KEYWORDS = new Set(["NULL", "TRUE", "FALSE", "AND", "OR", "NOT", "WHERE"]);

const isPath = (s: string) => PATH.test(s) && !KEYWORDS.has(s.toUpperCase());

function unquote(s: string): string | null {
  const m = STRING.exec(s.trim());
  return m ? m[1]!.replace(/\\(["\\])/g, "$1").replace(/\\n/g, "\n").replace(/\\t/g, "\t") : null;
}
export const quote = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\t/g, "\\t")}"`;

/** Split `s` at top-level occurrences of `sep` (outside strings and brackets). */
function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c === '"') {
      i++;
      while (i < s.length && s[i] !== '"') i += s[i] === "\\" ? 2 : 1;
      continue;
    }
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && s.startsWith(sep, i)) {
      out.push(s.slice(last, i));
      last = i + sep.length;
      i += sep.length - 1;
    }
  }
  out.push(s.slice(last));
  return out.map((x) => x.trim());
}

/** The arguments of `NAME(…)` when `s` is exactly one call of it. */
function callArgs(s: string, name: string): string[] | null {
  const m = new RegExp(`^${name}\\s*\\(`, "i").exec(s);
  if (!m || !s.endsWith(")")) return null;
  const body = s.slice(m[0].length, -1);
  // the closing bracket must be the call's own: a top-level split of the body finds no stray `)`
  let depth = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === '"') {
      i++;
      while (i < body.length && body[i] !== '"') i += body[i] === "\\" ? 2 : 1;
      continue;
    }
    if (c === "(") depth++;
    else if (c === ")" && --depth < 0) return null;
  }
  return depth === 0 ? splitTop(body, ",") : null;
}

/** `x`, `x*1000`, `LABEL(x)`, `"text"`. */
function parseValue(s: string): PillValue | null {
  const e = s.trim();
  if (isPath(e)) return { kind: "field", path: e };
  const mm = /^([A-Za-z_][\w.]*)\s*\*\s*1000$/.exec(e);
  if (mm && isPath(mm[1]!)) return { kind: "field", path: mm[1]!, mm: true };
  const label = callArgs(e, "LABEL");
  if (label?.length === 1 && isPath(label[0]!)) return { kind: "field", path: label[0]!, label: true };
  const text = unquote(e);
  if (text !== null) return { kind: "literal", text };
  return null;
}

/** `sep + value` or `value`. */
function parseGlued(s: string): { sep: string; value: PillValue } | null {
  const terms = splitTop(s, "+");
  if (terms.length === 1) {
    const value = parseValue(terms[0]!);
    return value ? { sep: "", value } : null;
  }
  if (terms.length !== 2) return null;
  const sep = unquote(terms[0]!);
  const value = parseValue(terms[1]!);
  return sep !== null && value && value.kind === "field" ? { sep, value } : null;
}

const pathOf = (v: PillValue) => (v.kind === "field" ? v.path : null);
const IS_NULL = /^([A-Za-z_][\w.]*)\s*=\s*NULL$/i;
const NOT_NULL = /^([A-Za-z_][\w.]*)\s*!=\s*NULL$/i;
const SLOT = /^p\.([A-Za-z_]\w*)$/;

/** The pill an expression (the inside of a blank) stands for, or null. */
export function parseExpr(expr: string): Omit<Pill, "raw"> | null {
  const e = expr.trim();
  const plain = parseGlued(e);
  if (plain) return plain.sep ? null : { kind: "pill", value: plain.value, sep: "" };
  const args = callArgs(e, "IF");
  if (!args || args.length !== 3) return null;
  const [cond, then, other] = args as [string, string, string];
  const empty = (s: string) => unquote(s) === "";
  // DEC-415: IF(element_type = NULL, piece, "")
  const own = IS_NULL.exec(cond);
  if (own?.[1] === "element_type" && empty(other) && !empty(then)) {
    const inner = parseExpr(then);
    return inner && !inner.noOwnName ? { ...inner, noOwnName: true } : null;
  }
  // IF(x = NULL, "", sep + x)
  if (own && empty(then)) {
    const g = parseGlued(other);
    return g && pathOf(g.value) === own[1] ? { kind: "pill", ...g, skipEmpty: true } : null;
  }
  if (!empty(other)) return null;
  const g = parseGlued(then);
  if (!g || g.value.kind !== "field") return null;
  // IF(x != NULL, sep + x, "")
  const filled = NOT_NULL.exec(cond);
  if (filled) return filled[1] === g.value.path ? { kind: "pill", ...g, skipEmpty: true } : null;
  // IF(p.q, sep + x, "")
  const slot = SLOT.exec(cond);
  if (slot) return { kind: "pill", ...g, when: slot[1]! };
  // IF(p.q AND x != NULL, sep + x, "")
  const both = splitTop(cond, " AND ");
  if (both.length === 2) {
    const q = SLOT.exec(both[0]!);
    const f = NOT_NULL.exec(both[1]!);
    if (q && f && f[1] === g.value.path) return { kind: "pill", ...g, when: q[1]!, skipEmpty: true };
  }
  return null;
}

/** A template as text pieces, pills and formula pieces, in order. Joining the pieces' stored forms gives it back. */
export function parseTemplate(text: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(BLANK)) {
    if (m.index > last) out.push({ kind: "text", text: text.slice(last, m.index) });
    const inner = m[1]!.trim();
    const expr = inner.replace(/^expr:/, "").trim();
    const pill = parseExpr(expr);
    out.push(pill ? { ...pill, raw: m[0] } : { kind: "formula", raw: m[0], expr });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

const valueExpr = (v: PillValue): string => (v.kind === "literal" ? quote(v.text) : v.label ? `LABEL(${v.path})` : v.mm ? `${v.path}*1000` : v.path);

/** The expression of a pill, without braces. */
function pillExpr(p: Omit<Pill, "raw">): string {
  const v = valueExpr(p.value);
  const glued = p.sep ? `${quote(p.sep)} + ${v}` : v;
  const path = pathOf(p.value);
  let e: string;
  if (p.when && p.skipEmpty && path) e = `IF(p.${p.when} AND ${path} != NULL, ${glued}, "")`;
  else if (p.when) e = `IF(p.${p.when}, ${glued}, "")`;
  else if (p.skipEmpty && path) e = `IF(${path} = NULL, "", ${glued})`;
  else e = glued;
  return p.noOwnName ? `IF(element_type = NULL, ${e}, "")` : e;
}

/** The stored blank of a pill: the short `{name}` / `{name*1000}` when it can be, else `{expr: …}`. */
export function writePill(p: Omit<Pill, "raw">): string {
  const e = pillExpr(p);
  return p.value.kind === "field" && !p.value.label && e === valueExpr(p.value) ? `{${e}}` : `{expr: ${e}}`;
}

/** A pill with its stored form brought up to date. */
export const withRaw = (p: Omit<Pill, "raw">): Pill => ({ ...p, raw: writePill(p) });

/** The template the pieces stand for. */
export const writeTemplate = (pieces: Piece[]): string => pieces.map((p) => (p.kind === "text" ? p.text : p.raw)).join("");

/** Pieces with neighbouring texts joined and empty texts dropped. */
export function normalize(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of pieces) {
    const prev = out[out.length - 1];
    if (p.kind === "text" && !p.text) continue;
    if (p.kind === "text" && prev?.kind === "text") out[out.length - 1] = { kind: "text", text: prev.text + p.text };
    else out.push(p);
  }
  return out;
}

/** Whether "skip when empty" can apply: the engine only glues text to text, so a number in mm can't take it. */
export const canSkipEmpty = (p: Pill, numeric: (path: string) => boolean) => p.value.kind === "field" && !p.value.mm && !p.value.path.startsWith("p.") && !numeric(p.value.path);

const TRAILING_SEP = /(,\s*|;\s*|\s+[-–]\s+|\s+)$/;

/**
 * Turn "skip when empty" on or off for the pill at `i`. On, the separator in the text just before it moves into the
 * pill (so an empty value leaves no stray ", "); off, the pill's separator moves back out into the text.
 */
export function setSkipEmpty(pieces: Piece[], i: number, on: boolean): Piece[] {
  const p = pieces[i];
  if (!p || p.kind !== "pill") return pieces;
  const next = [...pieces];
  if (on) {
    const prev = next[i - 1];
    let sep = p.sep;
    if (!sep && prev?.kind === "text") {
      const m = TRAILING_SEP.exec(prev.text);
      if (m) {
        sep = m[0];
        next[i - 1] = { kind: "text", text: prev.text.slice(0, -m[0].length) };
      }
    }
    next[i] = withRaw({ ...p, sep, skipEmpty: true });
  } else {
    const keepsSep = !!(p.when || p.noOwnName);
    next[i] = withRaw({ ...p, skipEmpty: false, sep: keepsSep ? p.sep : "" });
    if (!keepsSep && p.sep) next.splice(i, 0, { kind: "text", text: p.sep });
  }
  return normalize(next);
}

/** A new pill for a field, put at `at` (a text piece's index and the caret in it), or at the end. */
export function insertPill(pieces: Piece[], value: PillValue, at?: { index: number; caret: number }): Piece[] {
  const pill = withRaw({ kind: "pill", value, sep: "" });
  const target = at ? pieces[at.index] : undefined;
  if (!at || !target || target.kind !== "text") {
    const last = pieces[pieces.length - 1];
    const gap = last && !(last.kind === "text" && /[\s,(]$/.test(last.text)) ? [{ kind: "text", text: ", " } as TextPiece] : [];
    return normalize([...pieces, ...gap, pill]);
  }
  const before = target.text.slice(0, at.caret);
  const after = target.text.slice(at.caret);
  return normalize([...pieces.slice(0, at.index), { kind: "text", text: before }, pill, { kind: "text", text: after }, ...pieces.slice(at.index + 1)]);
}
