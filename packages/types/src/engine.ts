/**
 * getBoq — the engine's outside view.
 *
 *   getBoq({ models, rules, classifications, dictionaries, decisions }) -> BoqResult
 *
 * Inputs:
 *   (1) models           IFC files                      -> ParsedModel (parsed.ts)
 *   (2) rules            OurRuleType                    (rules.ts)
 *   (3) classifications  CodeList + ClassificationMap   (classification.ts)
 *   (4) dictionaries     layered Dictionary + settings  (dictionary.ts)
 *   decisions            user answers filling gaps in 1-4
 *
 * Internally three steps, each a separate module of the Python engine:
 *   parse()       IFC -> ParsedModel                 slow, cached per file version (sha256)
 *   measure()     + dictionaries -> MeasuredElement  cheap, rerun when dictionaries/answers change
 *   applyRules()  + rules + classifications -> BoQ   cheap, rerun on every change
 *
 * The engine is implemented in Python (engine/ifc_boq). These types are the
 * contract between it and any client (the React app now, a Java backend later).
 * JSON Schemas generated from them live in packages/types/schema.
 */

import type { ElementFamily } from "./families";
import type { BuildingMeasures, MeasuredField, MeasuredSource, Provenance, Unit } from "./measured";
import type { OurRuleType, RuleSet, Selector } from "./rules";
import type { ClassificationInput, LineCode } from "./classification";
import type { DictionaryInput } from "./dictionary";
import type { Check } from "./parsed";
import type { LogCode, MessageParams, QuestionCode, WarningCode } from "./messages";

/* ============================================================================
 * Inputs
 * ========================================================================== */

export interface ModelInput {
  id: string;
  ifc: string | Uint8Array;        // path / URL or bytes
  discipline: string;              // architecture | structure | mep | ...
  /** What to take from this model in a federated project, on top of what its discipline owns. */
  scope?: ModelScope;
}

/**
 * Adjusts a model's default ownership (D44): `include` adds elements its discipline does
 * not own, `exclude` drops elements whatever owns them ("ignore furniture in this model").
 */
export interface ModelScope {
  include?: Selector[];
  exclude?: Selector[];
}

/**
 * Federation settings (preset data, presets/settings/federation.json). Several models are
 * combined into one set of elements and measured once (D43): same GlobalId kept once, each
 * element taken from the model whose discipline owns it, overlaps between models asked.
 */
export interface FederationSettings {
  schemaVersion: "1.0";
  id: string;
  name: string;
  version: string;
  /**
   * What each discipline provides by default. `owns`: selectors over MeasuredElement.
   * `rest`: owns whatever no other listed discipline owns (architecture, typically).
   * A model whose discipline is not listed owns everything in it.
   */
  disciplines: Record<string, { label?: string; owns?: Selector[]; rest?: boolean }>;
  /** Storeys of different models within this distance (m) are the same level. */
  storeyTolerance: number;
  /**
   * Two elements of one IFC class from different models whose bounding boxes overlap by at least
   * this share of the smaller box are taken to be the same object (0-1).
   */
  duplicateOverlap: number;
  /**
   * Whether `overlap` questions (one IFC class from two models in one place: a possible double count) keep the
   * run in `needs_input` until answered. Default true (review A-19): an unanswered overlap counts both copies, so
   * "complete" could hide a double count. False: they are informative, and the BoQ header lists them to check.
   * `alignment` questions (two models that disagree on coordinates, review D-52) follow it too: unanswered, overlaps
   * and duplicates between those models cannot be found, the same hidden double count.
   */
  overlapBlocking?: boolean;
}

/** What federation did with one model of a run. */
export interface ModelReport {
  id: string;
  fileName: string;
  discipline: string;
  elements: number;
  /** Elements this model provides to the BoQ. */
  taken: number;
  /** Not owned by this model's discipline and found in the model that owns them. */
  leftToOthers: number;
  /** Removed by the model's scope `exclude`. */
  excludedByScope: number;
  /** Same GlobalId as an element kept from another model. */
  duplicates: number;
  /** Not owned by this model, but the owning model has nothing in its place: taken here (a hole avoided). */
  takenWithoutOwner: number;
}

/**
 * A user's answer to a Question. Decisions are stored per project (or promoted
 * to company level) and re-applied on every run and every new model version,
 * so the same question is never asked twice.
 */
export interface Decision {
  /** Question.id. Ids are deterministic (built from content), so they stay stable across runs. */
  questionId: string;
  scope: "project" | "company";
  answer: string | number | boolean | null | LineOverrideEdit;
  note?: string;
  decidedBy?: string;
  decidedAt?: string;
}

/** A decision a line's element rests on, as its trace names it (review A-06). */
export interface TraceDecision {
  questionId: string;
  /**
   * The answer as the decision holds it: a string ("geometry"), a number (a `missing_data` value), a boolean or
   * null. Typed `unknown` so the schema is `{}`: the API's Java models cannot hold a multi-type field nested
   * in an engine schema (it generates a union class Jackson cannot read).
   */
  answer: unknown;
  /** The person who answered (their name at the time of the run). */
  by?: string;
  /** When they answered (ISO 8601). */
  at?: string;
  /** `settings`: no one answered in this project; the firm's resolution settings did (`contradictionPreferences`, review E-18). */
  source?: "settings";
}

/**
 * One measured input of an element's quantity (review C-10): a field the line's quantity reads, or one it was
 * computed from or checked against, with its value and where it came from (its `MeasuredSource`, flattened).
 */
export interface TraceInput {
  field: MeasuredField;
  /** The value used, in SI units (m, m2, m3, kg, kg/m, kg/m3). */
  value: number;
  provenance?: Provenance;
  /** How it was found; absent for a value measured outside the main path (a room, an aggregate of parts). */
  basis?: MeasuredSource["basis"];
  from?: MeasuredSource["from"];
  uses?: MeasuredSource["uses"];
  geometry?: MeasuredSource["geometry"];
  stated?: MeasuredSource["stated"];
  question?: MeasuredSource["question"];
}

/** An engine decision with a questionId of `override:{lineKey}`. */
export interface LineOverrideEdit {
  quantity?: number | null;
  description?: string;
  unit?: Unit;
  codes?: Record<string, string>;
  excluded?: boolean;
  reason?: string;
  /**
   * The engine's quantity of the line when the quantity was edited (review D-36), set by the backend from the run
   * the edit was made on. When the engine's quantity moves from it by more than 0.5 %, the line is marked `stale`
   * and a non-blocking `stale_override` question asks whether the edit still holds (BR-09).
   */
  engineQuantityAtEdit?: number | null;
  /**
   * The line's description in the run the edit was made on, as the sheet showed it (QA BUG-076), set by the
   * backend. An edit whose line is gone (`orphan_override`) is named by it, not by its line key.
   */
  descriptionAtEdit?: string;
}

/* ============================================================================
 * Output
 * ========================================================================== */

/** Where a line's quantity comes from. */
export type LineSource = "measured" | "derived" | "manual" | "flagged";

/**
 * One step of a line's "How it is calculated" (P25, F06 §5, EN-013), in the order they apply:
 * start (gross, or the elements' sum), add, deduct, factor, round, derive (a derived line's source),
 * edit (a person's quantity edit), result. The UI writes each step as a sentence from `code`.
 */
export interface TraceStep {
  kind: "start" | "add" | "deduct" | "factor" | "round" | "derive" | "edit" | "result";
  /**
   * Message code (EN-004) of the step's sentence: `trace.start.area|volume|length|count|mass|perimeter|value|missing`,
   * `trace.add.reveals|minimum`, `trace.deduct.all|over_threshold|excess`, `trace.factor`, `trace.round`,
   * `trace.derive`, `trace.derive.missing`, `trace.derive.excluded` (an excluded source line, value 0), `trace.manual`, `trace.manual.missing`, `trace.edit.quantity|flagged`,
   * `trace.result`.
   */
  code: string;
  /** Values the sentence names (count, surface, what, mode, threshold, formula, sourceLine, by, reason…). */
  params: Record<string, unknown>;
  /**
   * The step's contribution in `unit` (deductions negative); for `result`, the line quantity.
   * The values of the steps before `result` add up to it (within rounding). null: no value (to confirm).
   */
  value: number | null;
  unit?: Unit;
  /** GlobalIds of the elements the step covers (to expand the step). */
  elements?: string[];
  /** The rule-set slot (Settings question) a value of this step came from, e.g. `wall_opening_threshold`. */
  param?: string;
}

export interface BoqLine {
  key: string;                     // stable within a run: rule id + line key values
  ruleId: string;
  ruleKind: "item" | "derived" | "manual";
  description: string;
  unit: Unit;
  quantity: number | null;         // null = flagged (could not be determined)
  /**
   * The line in the project's display units (review D-09): present when the unit system is imperial and the unit
   * has an imperial counterpart (`IMPERIAL_DISPLAY`). `quantity` converted from the line's own, after its
   * minimum and rounding, and rounded as that one reads: to its decimals, at least two (D315; 267.16 m2 is
   * 2875.69 ft2); null when the line's is. The sheet, the share page and the Excel show it; edits,
   * keys and rules stay in `unit`.
   */
  display?: { unit: Unit; quantity: number | null };
  source: LineSource;
  family?: ElementFamily;
  /** Values of the rule's lineKey fields for this line. */
  keys: Record<string, string | number | boolean | null>;
  /** Why this number: the formula, the parameter values used, and every element's share. */
  trace: {
    formula: string;
    params: Record<string, unknown>;
    elements: {
      guid: string; name?: string; quantity: number | null; note?: string; model?: string;
      /**
       * The note in structure, for any language (review E-15): `calculated` (the inputs below say how; `note` is
       * the engine's English calculation), `user_value` / `default_value` (`noteValue`, in the line's unit),
       * `waiting` (a missing_data question is open), `missing` (no value). Absent on runs before E-15.
       */
      noteCode?: "calculated" | "user_value" | "default_value" | "waiting" | "missing";
      noteValue?: number;
      /** The element's share in the line's display unit (`display.unit`), when the line has a `display` (review E-07). */
      display?: number | null;
      /**
       * The decisions that changed how this element was measured (review A-06): a `contradiction` answer
       * (which value was used), a `missing_data` value. `by` / `at`: who answered and when, when the
       * job input carries them (`Decision.decidedBy`, `decidedAt`).
       */
      decisions?: TraceDecision[];
      /** The element's measured inputs and where each came from (review C-10); absent for a breakdown part and a line-scope derived line. */
      inputs?: TraceInput[];
    }[];
    sourceLine?: string;           // derived lines: the line they were derived from
    /** Manual lines whose formula reads other lines (review D-37): the keys of the lines it read. */
    sourceLines?: string[];
    /** "How it is calculated" in steps (P25, F06 §5, EN-013): the values of the steps before `result` add up to it. */
    steps?: TraceStep[];
  };
  codes: Record<string, LineCode>; // keyed by CodeList.id
  /** Where the line's elements are: their storey, or (review D-43) the facility part of elements with no storey
   *  (an IFC4.3 bridge or road part). */
  location?: {
    storey?: string;
    /** The line's storey's elevation in metres (the lowest of that name in a federation): storey sections run
     *  bottom to top by it (review E-17). Absent when the storey states none, or the line is on several. */
    elevation?: number;
    /** Several storeys, bottom to top (by elevation, then name). */
    storeys?: string[];
    part?: string;
    parts?: string[];
  };
  tags: string[];
  notes: string[];
  /**
   * A line with a quantity that still needs a look (rule 5, review A-05): some of its elements had no
   * value (`measured` of `elements` were measured), or an element's quantity rests on an open
   * `contradiction` question (`questions`, its ids). Absent when neither. The sheet shows the line
   * "To confirm", the Excel in yellow; `stats.flaggedLines` counts it.
   */
  toConfirm?: { measured: number; elements: number; questions?: string[] };
  overridden?: {
    fields: ("quantity" | "description" | "unit" | "codes" | "excluded" | "order")[];
    engineQuantity?: number | null;
    quantity?: number | null;
    engineDescription?: string;
    engineUnit?: Unit;
    engineCodes?: Record<string, string | null>;
    reason?: string;
    /** The engine's quantity when the quantity was edited, when the backend knew it (review D-36). */
    engineQuantityAtEdit?: number | null;
    /** The engine's quantity has moved since the edit and no one has said the edit still holds (`stale_override`). */
    stale?: boolean;
  };
  excluded?: boolean;
}

export type QuestionKind =
  | "unknown_name"            // dictionary could not resolve a name the rules need
  | "missing_data"            // a rule needs a value the element does not have (onMissing: "ask")
  | "unmatched"               // an element no enabled rule measures
  | "double_claim"            // two rules claim the same element for the same purpose
  | "unclassified"            // a line no map rule codes (onUnmapped: "ask")
  | "classification_conflict"
  | "orphan_override"        // a previously edited line no longer exists
  | "stale_override"         // an edited quantity whose engine value moved since the edit (review D-36)
  | "contradiction"           // file contradicts itself (reported vs geometry, IsExternal vs the type, a type name's material, D-04)
  | "overlap"                 // federation: the same IFC class from two models in one place
  | "duplicate_conflict"      // federation: copies of one GlobalId in several models disagree (review A-18)
  | "alignment";              // federation: two models disagree on coordinates; align them for the checks (review D-52)

/** What kind of answer a question expects; drives the UI control. */
export type AnswerType =
  | { kind: "term"; category?: string }            // pick a dictionary term
  | { kind: "number"; unit?: Unit }
  | { kind: "rule" }                               // pick an item rule id (or "exclude")
  | { kind: "code"; system: string }               // pick a code from a code list
  | { kind: "choice"; options: { value: string; label: string; recommended?: boolean }[] };

export interface Question {
  id: string;
  kind: QuestionKind;
  /** Blocking questions stop the BoQ from being "complete"; others are informative. */
  blocking: boolean;
  message: string;
  /**
   * Structured message fields may be absent on saved runs from older engines. In an imperial project a question
   * that quotes quantities (a contradiction's `reported` and `geometry`, a stale edit's `atEdit`, `now`, `edited`,
   * an alignment's `dx`, `dy`, `dz`) also has `params.display`: `{ unit, <the same names> }`, the display unit and
   * each quantity converted as a line's `display` is. The text reads those in place of the params of the same
   * name; the params, the answer and the id stay in the measured unit (review D-09, QA BUG-065).
   */
  code?: QuestionCode;
  params?: MessageParams;
  answer: AnswerType;
  guids?: string[];
  /** For unknown_name: the field and raw text. */
  field?: string;
  raw?: string;
  occurrences?: number;
  /** What the engine would use if nobody answers. */
  suggestion?: string | number;
  /**
   * The lines the question's elements feed in this run (review C-15), in BoQ order, at most 10: what an answer
   * can move. Absent when the question names no elements (a code, an edit); empty when they feed no line.
   */
  affectedLines?: AffectedLine[];
  /** How many lines the elements feed in all (`affectedLines` lists the first 10). */
  affectedLineCount?: number;
  /**
   * True when no answer changes a number or a code under the current rules (a name in a field no rule reads):
   * the Questions tab lists it under "For information", collapsed (review C-15).
   */
  noEffect?: boolean;
  /**
   * For unknown_name: up to 3 term ids that fit the name, best first, from the words of the name against the
   * terms' labels, translations and aliases, and from the elements' IFC data (class, IsExternal) (review C-16).
   * Offered as one-click answers; never used without an answer.
   */
  candidates?: string[];
  /**
   * The firm's answer when its resolution settings answered this question (`contradictionPreferences`, review E-46):
   * already used in this run, never blocking, listed so a project can answer otherwise (its decision wins). The API
   * lists a run that applied the project's decision on it without `settingsAnswer`, as the project's question
   * (`question.settings_for_project`, review G-105).
   */
  settingsAnswer?: string;
  /**
   * In a federated run: the models (`ModelReport.id`) whose elements the question names, in model order (review
   * C-19), so questions can be filtered and grouped by discipline. Absent in a single-model run.
   */
  modelIds?: string[];
}

/** A line a question's answer can move (review C-15). */
export interface AffectedLine {
  key: string;
  description: string;
  unit: string;
  quantity: number | null;
  /** The line in the project's display units, as `BoqLine.display` (review E-07). */
  display?: { unit: Unit; quantity: number | null };
}

export interface Warning {
  code: WarningCode;
  message: string;
  params?: MessageParams;
  guids?: string[];
  ruleId?: string;
}

/**
 * Calculation log: an ordered, human-readable record of what the engine did.
 * Meant for developers and for users checking a number; not a debug dump.
 */
export type LogStage =
  | "parse"      // model loaded, verification summary
  | "names"      // dictionary resolution per distinct name
  | "measure"    // quantity adoption per element (reported vs geometry)
  | "match"      // which rule took which elements, skipped parts, exclusions
  | "quantity"   // formula evaluation per element / line
  | "derived"    // derived lines
  | "manual"     // manual items
  | "classify"   // code assignment per line and system
  | "decision"   // user answers applied
  | "summary";

export interface LogEntry {
  seq: number;
  stage: LogStage;
  level: "info" | "detail" | "warning";
  message: string;
  code?: LogCode;
  params?: MessageParams;
  ruleId?: string;
  lineKey?: string;
  guid?: string;
  data?: Record<string, unknown>;
}

export interface BoqResult {
  status: "complete" | "needs_input";
  /** Ordered calculation log (see LogEntry). */
  log: LogEntry[];
  /** Flattened rule set actually used (snapshot, for reproducibility). */
  ruleSet: RuleSet;
  lines: BoqLine[];
  /** All questions; `blocking` ones are why status is "needs_input". */
  questions: Question[];
  /**
   * The questions this run raised that a decision answered (they are not in `questions`), so a run's
   * question list shows the decisions it used, not every decision of the project (TF-137).
   */
  answeredQuestionIds: string[];
  warnings: Warning[];
  /** Verification checks from parsing (volume mismatches, overlaps, ...). */
  checks: Check[];
  /** The models combined into this BoQ (one entry for a single model). */
  models: ModelReport[];
  /** Whole-building values formulas can use as building.<field>. */
  building?: BuildingMeasures;
  stats: {
    elements: number;
    measuredElements: number;
    excludedElements: number;
    unmatchedElements: number;
    lines: number;
    flaggedLines: number;
    decisionsApplied: number;
    durationMs: number;
  };
}

/* ============================================================================
 * Functions (implemented in Python: engine/ifc_boq)
 * ========================================================================== */

export declare function getBoq(input: {
  models: ModelInput[];
  rules: OurRuleType;
  classifications: ClassificationInput[];
  dictionaries: DictionaryInput;
  decisions?: Decision[];
}): Promise<BoqResult>;
