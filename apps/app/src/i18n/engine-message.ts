"use client";

import { useMemo } from "react";
import { _createCache, _createIntlFormatters, createTranslator, useFormatter, useLocale, useMessages, useTimeZone, useTranslations } from "next-intl";
import { displayUnit } from "@/features/boq-sheet/model";
import { useUnit } from "@/i18n/units";
import { useBoqFormat, type BoqFormatter } from "@/i18n/boq-format";
import { describeInput, type TraceInput } from "@/features/boq-sheet/element-inputs";

/** A question, warning or log entry as the engine writes it (EN-004): a stable code, its params, and an English fallback. */
export type EngineMessage = { code?: string | null; params?: Record<string, unknown> | null; message: string };

/** The rendered text, and whether it came from the catalogue (`key`) or the engine's English (`fallback`). */
export type RenderedMessage = { text: string; source: "key" | "fallback" };

type Translate = { (key: string, values?: Record<string, string | number>): string; has(key: string): boolean };
type Format = { number(value: number, options?: Intl.NumberFormatOptions): string; list(value: Iterable<string>, options?: Intl.ListFormatOptions): string };

/**
 * What a log entry's structured params need from outside the engine catalogue (review E-15): a measured input
 * (`TraceInput`) in words, as the line detail writes it. Without it, the engine's English parts are shown.
 */
export type MessageHelpers = { input?: (input: Record<string, unknown>) => string };

type Derive = (p: Record<string, unknown>, format: Format, t: Translate, h: MessageHelpers) => Record<string, string | number>;

/** A log entry's measured inputs in words (E-15), else its English `fallbackKey` parts. */
const inputsOr = (p: Record<string, unknown>, h: MessageHelpers, fallback: unknown, separator = "; "): string =>
  Array.isArray(p.inputs) && p.inputs.length && h.input
    ? (p.inputs as Record<string, unknown>[]).map(h.input).join(separator)
    : joined(fallback, separator);

/** "true" when the engine gave a value (its params carry null for "none"), for a catalogue `select`. */
const given = (v: unknown) => (v === null || v === undefined || v === "" ? "false" : "true");

/** English parts the engine lists (a measure log's quantities), joined as the engine joins them. */
const joined = (v: unknown, separator = "; ") => (Array.isArray(v) ? v.map(String).join(separator) : String(v ?? ""));

/** A catalogue label (`{block}.{id}`) for an id, else the id. */
const label = (t: Translate, block: string, id: unknown) => (t.has(`${block}.${String(id)}`) ? t(`${block}.${String(id)}`) : String(id ?? ""));

/**
 * Another catalogue entry's text, for a log entry that writes a warning's or a question's message with the
 * same params. Throws when the catalogue has no entry or a param is missing, so the engine's English is shown.
 */
function translated(code: string, params: Record<string, unknown>, format: Format, t: Translate, h: MessageHelpers = {}): string {
  if (!t.has(code)) throw new Error(`no catalogue entry for ${code}`);
  const text = t(code, values(code, params, format, t, h));
  if (text === code || text === `engine.${code}`) throw new Error(`a param of ${code} is missing`);
  return text;
}
const same = (code: string): Derive => (p, format, t, h) => ({ text: translated(code, p, format, t, h) });

/** The unit an alignment's move is given in: metres, or the display unit of an imperial project (QA BUG-065). */
const lengthUnit = (p: Record<string, unknown>) => ({ lengthUnit: displayUnit(typeof p.unit === "string" && p.unit ? p.unit : "m") });

/** A measured quantity the engine may give as null (a flagged line, a missing value). */
const quantity: Derive = (p) => ({ hasQuantity: given(p.quantity) });
/** The English parts of a measure log entry, joined with "; " as the engine joins them. */
const quantities: Derive = (p) => ({ quantities: joined(p.quantities) });

/**
 * Values a message needs that the engine's params carry only in raw form. Each one is computed here
 * so that the catalogue text stays plain ICU.
 */
const DERIVED: Record<string, Derive> = {
  // Review D-36: any of the three quantities may be null (a flagged line).
  // QA BUG-076 (contract C126): the edit's line by its description; a run stored before the engine wrote one has
  // the line key alone, which is shown as before.
  "question.orphan_override": (p) => ({ description: typeof p.description === "string" && p.description ? p.description : String(p.lineKey ?? "") }),
  "question.stale_override": (p) => ({ atEditGiven: given(p.atEdit), nowGiven: given(p.now), editedGiven: given(p.edited) }),
  "question.contradiction": (p, format) => {
    const lo = Number(p.minDifference ?? 0);
    const hi = Number(p.maxDifference ?? lo);
    const pct = (v: number) => format.number(v, { style: "percent", maximumFractionDigits: 0, signDisplay: "always" });
    const reported = Number(p.reported);
    const geometry = Number(p.geometry);
    // the example's own difference (review C-15): the geometry against the file
    const example = reported ? geometry / reported - 1 : lo;
    // runs before WP-A1 have neither: the stated value was always used
    const used = p.used === "geometry" ? "geometry" : "reported";
    return {
      minPercent: pct(lo), maxPercent: pct(hi), examplePercent: pct(Number.isFinite(example) ? example : lo),
      same: Math.abs(hi - lo) < 0.005 || Number(p.count ?? 1) <= 1 ? "true" : "false",
      used, unitError: p.unitError === true ? "true" : "false",
      joins: used === "reported" && p.quantity === "volume" && p.unitError !== true ? "true" : "false",
      scale: typeof p.scale === "string" ? p.scale : "",
    };
  },
  // a placeholder name the seed treats as not relevant (review C-16); a name it reads only as a general material (E-05);
  // a name on elements without a measured quantity, asked without blocking (E-13)
  "question.unknown_name": (p) => ({
    placeholder: p.placeholder === true ? "true" : "false",
    general: p.general === true ? "true" : "false",
    unmeasured: p.unmeasured === true ? "true" : "false",
  }),
  // review E-11: IsExternal against the wall's type name (D-04) or a door's or window's wall
  "question.contradiction_external": (p) => ({ against: p.against === "host" ? "host" : "name" }),
  // review E-08: proxies without a type are one question per class, with no name
  "question.unmatched": (p) => ({ named: given(p.name) }),
  // QA BUG-037: what aligning changes. `affected` counts the elements taken differently once aligned; a run from
  // before the engine counted them has none, and the text says only that lines can change.
  "question.alignment": (p) => ({
    ...lengthUnit(p),
    effect: typeof p.affected !== "number" ? "unknown" : p.affected > 0 ? "some" : "none",
    affected: typeof p.affected === "number" ? p.affected : 0,
  }),
  "question.double_claim": (p) => ({ ruleCount: Array.isArray(p.rules) ? p.rules.length : 0 }),
  double_count: (p) => ({ ruleCount: Array.isArray(p.rules) ? p.rules.length : 0 }),
  // Copies of one GlobalId in several models that disagree (review A-18): what differs, and each copy's values.
  "question.duplicate_conflict": (p, format, t) => {
    const fields = Array.isArray(p.fields) ? p.fields.map(String) : [];
    const label = (f: string) => (t.has(`field.${f}`) ? t(`field.${f}`) : f);
    const key: Record<string, [string, string?]> = {
      class: ["ifcClass"], type: ["typeName"], material: ["material"],
      thickness: ["thickness", "m"], volume: ["volume", "m3"], area: ["area", "m2"], length: ["length", "m"],
    };
    const value = (c: Record<string, unknown>, f: string) => {
      const [name, unit] = key[f] ?? [f];
      const v = c[name];
      if (typeof v === "number") return `${format.number(v, { maximumFractionDigits: 3 })}${unit ? ` ${displayUnit(unit)}` : ""}`;
      return typeof v === "string" && v ? (f === "class" ? v : `“${v}”`) : "–";
    };
    const copies = Array.isArray(p.copies) ? (p.copies as Record<string, unknown>[]) : [];
    return {
      fieldList: format.list(fields.map(label), { type: "conjunction" }),
      copyList: copies.map((c) => `${String(c.model ?? "")} ${fields.map((f) => value(c, f)).join(", ")}`).join("; "),
    };
  },
  // An edit moving a line to a code not in the list is not applied (BR-09, TF-052).
  unknown_code: (p) => ({ kind: p.edit === true ? "edit" : p.mapRuleId ? "rule" : "line" }),
  item_text_blank: (p) => ({ blankRef: `{${String(p.blank ?? "")}}` }),
  // Plausibility warnings (review A-07, A-08): an absent width or wall reads "none" for the catalogue's select.
  implausible: (p, format) => ({ width: typeof p.width === "number" ? format.number(p.width) : "none" }),
  // review E-08: a model without openings gets one warning for all its doors and windows (`scope: "model"`)
  unhosted_opening: (p) => ({ wall: typeof p.wall === "string" && p.wall ? p.wall : "none", scope: p.scope === "model" ? "model" : "element" }),

  // The calculation log (review D-08): each entry by its code. Params holding English the engine composed
  // (a measure entry's quantities, a calculation, a note) are shown as they are.
  "log.parse.model": (p) => ({
    hasApp: given(p.authoringApp),
    // the discipline a model runs as, when it is not the one guessed from the file
    runAs: p.discipline && p.discipline !== p.disciplineGuess ? "true" : "false",
  }),
  "log.parse.verification": (p) => ({
    checkList: Object.entries((p.checks as Record<string, unknown> | null) ?? {}).map(([check, n]) => `${check} ×${String(n)}`).join(", "),
  }),
  "log.names.dictionaries": (p, _format, t) => ({
    dictionaryList: (Array.isArray(p.dictionaries) ? (p.dictionaries as Record<string, unknown>[]) : [])
      .map((d) => `${String(d.id)} (${label(t, "layer", d.layer)})`).join(", "),
  }),
  "log.match.rule_set": (p) => ({ chain: joined(p.chain, " → ") }),
  "log.decision.preference_applied": (p) => ({
    answer: typeof p.answer === "string" ? `“${p.answer}”` : p.answer == null ? "–" : JSON.stringify(p.answer),
  }),
  "log.decision.answer_applied": (p, format) => ({
    answer: typeof p.answer === "string" ? `“${p.answer}”` : typeof p.answer === "number" ? format.number(p.answer) : p.answer == null ? "–" : JSON.stringify(p.answer),
  }),
  "log.decision.line_override": (p, format, t) => {
    const fields = Array.isArray(p.fields) ? p.fields.map(String) : [];
    // A unit edit says the new unit, which the params don't carry: the engine's English is shown.
    if (fields.includes("unit")) throw new Error("the new unit is not in the params");
    return {
      edited: fields.includes("quantity") ? "quantity" : "fields",
      beforeKnown: given(p.engineQuantity), afterKnown: given(p.quantity),
      fieldList: format.list(fields.map((f) => label(t, "field", f)), { type: "conjunction" }),
      hasReason: given(p.reason),
    };
  },
  "log.decision.duplicate_copy": (p, format, t) => ({
    fieldList: format.list((Array.isArray(p.fields) ? p.fields : []).map((f) => label(t, "field", f)), { type: "conjunction" }),
  }),
  "log.match.double_count": same("double_count"),
  // review E-15: the element's measured inputs in words, else (older runs, no helper) the engine's calculation
  "log.quantity.element": (p, _format, _t, h) => ({ hasPart: given(p.part), hasQuantity: given(p.quantity), calculation: inputsOr(p, h, p.calculation) }),
  "log.derived.source": (p, _format, _t, h) => ({ calculation: inputsOr(p, h, p.calculation) }),
  "log.quantity.line": quantity,
  "log.derived.line": quantity,
  "log.manual.line": quantity,
  "log.measure.plausibility": (p, format, t) => {
    const { warning, ...params } = p;
    return { text: translated(String(warning), params, format, t) };
  },
  "log.measure.volume_conflict": (p, format) => ({
    differencePercent: format.number(Number(p.difference), { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "always" }),
  }),
  "log.measure.formwork_faces": (p) => ({ faces: joined(p.faces) }),
  // review E-15: its material and measured values in words when the entry carries them
  "log.measure.adopted": (p, _format, _t, h) => {
    if (!(Array.isArray(p.inputs) && h.input)) return quantities(p, _format, _t, h);
    const m = p.material as { raw?: unknown; term?: unknown } | null | undefined;
    const material = m && m.raw ? `“${String(m.raw)}” → ${m.term ? String(m.term) : "?"}` : "";
    return { quantities: [String(p.ifcClass ?? ""), material, ...(p.inputs as Record<string, unknown>[]).map(h.input)].filter(Boolean).join("; ") };
  },
  "log.measure.room": quantities,
  "log.measure.aggregate": quantities,
  "log.measure.building": (p) => ({ hasQuantities: given(p.quantities) }),
  "log.federation.models": (p, _format, t) => ({
    modelList: (Array.isArray(p.models) ? (p.models as Record<string, unknown>[]) : [])
      .map((m) => t("logPart.federation_model", { name: String(m.name ?? ""), discipline: label(t, "discipline", m.discipline), elements: Number(m.elements ?? 0) }))
      .join("; "),
  }),
  // review E-15: the four entries that kept the engine's English now carry what their text states
  "log.invariants.violation": (p, format) => ({
    rules: format.list((Array.isArray(p.rules) ? p.rules : []).map(String), { type: "conjunction" }),
    id: String(p.id ?? ""),
  }),
  "log.federation.duplicate_conflict": same("question.duplicate_conflict"),
  "log.federation.room_contact": (p, format, t) => ({
    contactList: (Array.isArray(p.contacts) ? (p.contacts as Record<string, unknown>[]) : [])
      .map((c) => t("logPart.room_contact", { room: String(c.room ?? c.spaceId ?? ""), side: String(c.side ?? ""), area: Number(c.area ?? 0) }))
      .join(", "),
  }),
  "log.federation.missing_owner": (p, format) => ({ owners: format.list((Array.isArray(p.owners) ? p.owners : []).map(String), { type: "disjunction" }) }),
  federation_hole: (p, format) => ({ owners: format.list((Array.isArray(p.owners) ? p.owners : []).map(String), { type: "disjunction" }) }),
  "log.federation.storey_warning": same("federation_storeys"),
  "log.federation.coordinate_warning": same("federation_coordinates"),
  "log.federation.alignment": same("question.alignment"),
  "log.decision.alignment": lengthUnit,
  "log.federation.overlap": same("question.overlap"),
  "log.federation.unhosted": same("federation_unhosted"),
  "log.federation.linked_opening": (p) => ({ hasOldHost: given(p.oldHost) }),
  "log.federation.embedded_failed": (p) => ({
    pairList: (Array.isArray(p.pairs) ? p.pairs : []).slice(0, 20).map((pair) => joined(pair, " / ")).join(", "),
    more: Number(p.count ?? 0) > 20 ? "true" : "false",
  }),
};

/** Params that hold an id the catalogue names (a discipline, a dictionary layer): the block of its labels. */
const LABELLED: Record<string, string> = { discipline: "discipline", disciplineGuess: "discipline", layer: "layer" };

/** Params as ICU values: lists in the user's language, booleans for `select`, units with superscripts, empty for null. */
function values(code: string, raw: Record<string, unknown>, format: Format, t: Translate, h: MessageHelpers = {}): Record<string, string | number> {
  // QA BUG-065: in an imperial project the engine also gives the quantities a text quotes in the display unit
  // (`params.display`: the unit and each quantity under its own name). The text reads those; only the engine converts.
  const { display, ...measured } = raw;
  const params = display && typeof display === "object" && !Array.isArray(display) ? { ...measured, ...(display as Record<string, unknown>) } : raw;
  const out: Record<string, string | number> = {};
  for (const [name, v] of Object.entries(params)) {
    if (v === null || v === undefined) out[name] = "";
    else if (typeof v === "number") out[name] = v;
    else if (typeof v === "boolean") out[name] = v ? "true" : "false";
    else if (Array.isArray(v)) out[name] = format.list(v.map(String), { type: "conjunction" });
    else if (typeof v === "string") out[name] = name === "unit" ? displayUnit(v) : LABELLED[name] ? label(t, LABELLED[name], v) : v;
    else out[name] = JSON.stringify(v);
  }
  return { ...out, ...(DERIVED[code]?.(params, format, t, h) ?? {}) };
}

/**
 * Unit symbols inside an engine text ("4.9364 m3", "-> 11 m2", "kg/m3") written as the sheet writes them
 * (m³, m², kg/m³; review C-11): a symbol standing alone, not part of a name or a GlobalId.
 */
const UNIT_TOKEN = /(?<![\w.$])(?:mm|cm|km|m|ft|yd|in)[23](?![\w$])/g;

export function labelUnits(text: string, unitLabel: (unit: string) => string = displayUnit): string {
  return text.replace(UNIT_TOKEN, (unit) => unitLabel(unit));
}

/**
 * An engine message in the user's language (F15 §4): `engine.{code}` with its params when the
 * catalogue has the key, else the engine's English `message`. Messages from runs before EN-004 have
 * no code and always use the fallback.
 */
export function renderEngineMessage(t: Translate, format: Format, m: EngineMessage, unitLabel?: (unit: string) => string, helpers: MessageHelpers = {}): RenderedMessage {
  const code = m.code;
  const fallback = (): RenderedMessage => ({ text: labelUnits(m.message, unitLabel), source: "fallback" });
  if (!code || !t.has(code)) return fallback();
  try {
    const text = t(code, values(code, m.params ?? {}, format, t, helpers));
    // A param the text needs is missing (an older engine): next-intl reports it and returns the key.
    if (text === code || text === `engine.${code}`) return fallback();
    return { text: labelUnits(text, unitLabel), source: "key" };
  } catch {
    return fallback();
  }
}

/** The message with `params.system` (a classification id) as its name, when known (TF-110). */
export function withSystemName<M extends EngineMessage>(m: M, names: ReadonlyMap<string, string>): M {
  const id = m.params?.system;
  const name = typeof id === "string" ? names.get(id) : undefined;
  return name ? { ...m, params: { ...m.params, system: name } } : m;
}

/**
 * The engine catalogue's translator with every ICU number (`{x, number}`, a plural's `#`) in the firm's number
 * format rather than the UI locale's (review G-011): a log entry's "0.057 m³" reads as the line detail's inputs do,
 * and a firm whose thousands separator is "," never sees a locale's "1,234" meaning 1.234. Words and plural forms
 * stay the reader's language. A cache of its own, as compiled messages hold their formatters.
 */
export function engineTranslator(locale: string, messages: Record<string, unknown>, number: BoqFormatter["number"], timeZone?: string): Translate {
  const formatters = _createIntlFormatters(_createCache());
  // only `format` is called on it (intl-messageformat and next-intl's ICU formatting)
  formatters.getNumberFormat = (_locales, options) => ({ format: (value: number | bigint) => number(Number(value), options) }) as Intl.NumberFormat;
  return createTranslator({ locale, messages, namespace: "engine" as never, timeZone, _formatters: formatters }) as unknown as Translate;
}

/**
 * `renderEngineMessage` with the current language and numbers in the firm's format (review G-011); measured inputs
 * as the line detail writes them (review E-15).
 */
export function useEngineMessage(): (m: EngineMessage) => RenderedMessage {
  const locale = useLocale();
  const messages = useMessages() as Record<string, unknown>;
  const timeZone = useTimeZone();
  const ti = useTranslations("boqs.detail.input") as unknown as Parameters<typeof describeInput>[1];
  const tl = useTranslations("library") as unknown as Translate;
  const intl = useFormatter() as unknown as Format;
  const boq = useBoqFormat();          // measured values in the firm's number format (TF-021)
  const t = useMemo(() => engineTranslator(locale, messages, boq.number, timeZone), [locale, messages, boq, timeZone]);
  // derived values (percentages, a copy's values) in the firm's format too; lists in the reader's language
  const format = useMemo<Format>(() => ({ number: boq.number, list: (value, options) => intl.list(value, options) }), [boq, intl]);
  const unitLabel = useUnit();
  const fieldLabel = (f: string) => (tl.has(`names.${f}.label`) ? tl(`names.${f}.label`) : f);
  const helpers: MessageHelpers = {
    input: (i) => describeInput(i as unknown as TraceInput, ti, fieldLabel, (v) => boq.number(v, { maximumFractionDigits: 3 }), unitLabel),
  };
  return (m) => renderEngineMessage(t, format, m, unitLabel, helpers);
}
