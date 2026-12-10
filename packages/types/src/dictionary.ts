/**
 * Dictionary — input (4) of getBoq.
 *
 * Turns the messy, free-text names in an IFC ("BETON MB30", "C25/30",
 * "Concrete - Cast In Situ", "Gipsana ploča", "Z-25") into clean, canonical
 * TERMS ("concrete.in_situ", "plasterboard", "acme.wall.z25"). Rules then match
 * on terms, never on raw names, so one rule set works on any model.
 *
 * It runs BEFORE rules: ParsedModel + dictionaries -> MeasuredElement.
 *
 * Layers, checked most specific first:
 *   project  one-off names in this model (often promoted from user answers)
 *   company  the office's habits and codes
 *   global   shipped seed: authoring-tool defaults, common synonyms in many languages
 *
 * Three building blocks:
 *   Term        the canonical vocabulary, with a hierarchy (concrete.in_situ is under concrete)
 *   Entry       raw text -> term
 *   Extractor   pulls structured values out of names (Revit "Family:Type:Id", "25 cm", "C30/37")
 */

import type { Expr } from "./rules";
import type { Unit } from "./measured";

/* ============================================================================
 * Vocabulary
 * ========================================================================== */

export type TermCategory =
  | "material"
  | "product"        // a manufactured item: brick, plasterboard sheet, window unit
  | "element_type"   // a kind of element: party wall, partition, curtain wall
  | "space"          // room usage: bathroom, kitchen, corridor
  | "system"         // MEP system: domestic cold water, supply air
  | "other";

export interface Term {
  /** Stable canonical id, dotted for hierarchy: "concrete", "concrete.in_situ". */
  id: string;
  category: TermCategory;
  label: string;
  labels?: Record<string, string>;   // per locale
  /**
   * Other words for the term, in any language: synonyms, abbreviations, trade names ("dpc", "damp proofing",
   * "Feuchtigkeitssperre"). The term search matches them (review C-16); names are still resolved by entries.
   * @maxItems 50
   */
  aliases?: string[];
  /** Parent term. Rules can match a term and everything under it (selector op "under"). */
  broader?: string;
  /** Values rules may use, e.g. density for mass-by-volume. User-editable. */
  props?: Record<string, number | string | boolean>;
  /** Links to external dictionaries and classifications. */
  refs?: { system: string; code: string; uri?: string }[];   // e.g. bSDD URI, Uniclass Pr code
  deprecated?: boolean;
}

/* ============================================================================
 * Entries: raw text -> term
 * ========================================================================== */

/** Which raw field an entry or extractor reads. */
export type DictField =
  | "material"           // element material name(s)
  | "layer_material"     // material of each layer in a layer set
  | "type_name"
  | "name"
  | "object_type"
  | "ifc_class"
  | "predefined_type"
  | "system"
  | "space_name"
  | `props.${string}`;   // any property, e.g. "props.PSet_Revit_Identity Data.Description"

export type TextMatch =
  | { exact: string | string[] }
  | { startsWith: string | string[] }
  | { contains: string | string[] }
  /**
   * RE2 syntax (matching in linear time: no look-arounds, no back-references), at most 500 characters; named
   * groups written (?<name>...) or (?P<name>...). \b, \w and \d are ASCII, so write \pL for a letter in any
   * script (the accent-folded name is tried too, so Latin-script names need nothing special). Case-insensitive
   * unless caseSensitive. A pattern RE2 refuses is refused when the dictionary is checked.
   */
  | {
      regex: string;
      /**
       * Deprecated and ignored (review E-23): the engine never reads it (case follows `caseSensitive`); kept so
       * stored dictionaries that have it still validate. The editor does not offer it.
       * @deprecated
       */
      flags?: string;
    };

export interface DictionaryEntry {
  id: string;
  field: DictField | DictField[];
  match: TextMatch;
  /** Default false. */
  caseSensitive?: boolean;
  /** Default true: "beton" also matches "béton", "ploca" matches "ploča". */
  ignoreAccents?: boolean;
  /**
   * Only apply in this context. Variables: ifc_class, predefined_type,
   * discipline, family, plus the raw field values. E.g. CT means ceramic tile
   * only on IfcCovering: `ifc_class = "IfcCovering"`.
   */
  when?: Expr;
  term: string;
  /** How sure we are. Seeds and user answers are 1. AI-confirmed keeps the score. */
  confidence?: number;
  source: "seed" | "user" | "import" | "ai_confirmed";
  createdBy?: string;
  createdAt?: string;
  note?: string;
}

/* ============================================================================
 * Extractors: structured values out of names
 * ========================================================================== */

export type ExtractTarget =
  | "type_name"
  | "family"
  | "thickness"
  | "width"
  | "height"
  | "length"
  | "diameter"
  | "strength_class"
  | "profile"
  | "nominal_size"
  | "term"               // the captured text is itself looked up as a term
  | `props.${string}`;

export interface Extractor {
  id: string;
  field: DictField | DictField[];
  /** RE2 regular expression (as TextMatch's) with NAMED groups, e.g. "(?<t>\\d+)\\s?mm". Case-insensitive. */
  regex: string;
  /**
   * Deprecated and ignored (review E-23): the engine never reads it (an extractor always ignores case); kept so
   * stored dictionaries that have it still validate. The editor does not offer it.
   * @deprecated
   */
  flags?: string;
  outputs: Record<string, {
    target: ExtractTarget;
    unit?: Unit;          // unit of the captured number, converted to SI
  }>;
  when?: Expr;
  /** Default false: never overwrite a value the model already has (geometry wins over names). */
  override?: boolean;
  note?: string;
}

/* ============================================================================
 * The dictionary
 * ========================================================================== */

export interface Dictionary {
  schemaVersion: "1.0";
  id: string;
  name: string;
  version: string;
  layer: "global" | "company" | "project";
  locales?: string[];
  /** Vocabulary. Usually in the global layer; companies may add their own terms. */
  terms?: Term[];
  entries: DictionaryEntry[];
  extractors?: Extractor[];
}

/* ============================================================================
 * Resolution: how names get resolved, and what comes out
 * ========================================================================== */

export interface ResolutionSettings {
  /** The preset's slug and name: the Library writes both into every resolution preset it creates. */
  id?: string;
  name?: string;
  /** Default ["project", "company", "global"]: first layer with a match wins. */
  layerOrder?: ("project" | "company" | "global")[];
  /** Within a layer. Default ["exact", "startsWith", "regex", "contains"]. */
  matchOrder?: ("exact" | "startsWith" | "regex" | "contains")[];
  /** AI suggestions for names no entry matches. */
  ai?: {
    enabled: boolean;
    /** Above this: accept and log. Default 1 (never auto-accept). */
    autoAcceptAbove?: number;
    /** Above this: ask with the suggestion pre-selected. Below: ask without one. */
    suggestAbove?: number;
  };
  /** What to do with a name nothing resolves. */
  unresolved: "ask" | "flag" | "keep_raw";
  /**
   * Which unresolved names are worth a question. Others keep their raw text
   * (rules can still match raw names). A door's type name rarely needs a term;
   * a wall's usually does. Default: every field, always.
   */
  askFor?: { field: DictField; when?: Expr }[];
  /**
   * Reported quantity vs geometry (measure): a stated volume, area or thickness differing from the
   * geometry by more than this percentage raises a `contradiction` question. Default 10.
   * @minimum 1
   * @maximum 100
   */
  contradictionWarnPct?: number;
  /**
   * Above this percentage a `contradiction` question blocks the BoQ ("needs input"), unless the stated
   * value is an exporter unit error (the geometry is then used and the question stays optional).
   * Default 50; never below `contradictionWarnPct`.
   * @minimum 1
   * @maximum 1000
   */
  contradictionBlockPct?: number;
  /**
   * The firm's answers to `contradiction` questions (review E-18): applied when a project has no answer of its own
   * (a project's answer always wins), named on the trace as the firm's resolution settings and logged. Empty by
   * default. Each matches one question id, or every question of a quantity (and, optionally, an IFC class).
   * @maxItems 500
   */
  contradictionPreferences?: ContradictionPreference[];
  /**
   * Plausibility warnings (review A-07): never a number, never blocking. `maxSlabThickness` (m, default 1.5): a
   * slab thicker than this; `storeySlabAreaFactor` (default 3): a storey whose floor slabs exceed this times the
   * footprint; `slabNameWords`: whole words in a slab's name or type that say it is something else (default: pile,
   * pad and cap in several languages, `engine/ifc_boq/plausibility.py`; an empty list turns the check off).
   */
  plausibility?: {
    /** @exclusiveMinimum 0 */
    maxSlabThickness?: number;
    /** @minimum 1 */
    storeySlabAreaFactor?: number;
    /** @maxItems 200 */
    slabNameWords?: string[];
  };
}

/** A firm's standing answer to contradiction questions (review E-18). The most specific match wins: a question id, then a quantity with a class, then a quantity alone. */
export interface ContradictionPreference {
  /** One question: `contradiction:thickness:IfcSlab:Floor-Grnd-Susp`. */
  questionId?: string;
  /** Every question about this quantity (with `ifcClass`: of that class only). Ignored when `questionId` is set. */
  quantity?: "thickness" | "volume" | "area" | "length";
  ifcClass?: string;
  answer: "geometry" | "reported";
  /** Why the firm answers so (shown in the Library). */
  note?: string;
}

export interface Resolution {
  field: DictField;
  raw: string;
  term: string | null;
  method: "exact" | "startsWith" | "regex" | "contains" | "ai" | "decision" | "none";
  layer?: "project" | "company" | "global";
  entryId?: string;
  confidence: number;
  alternatives?: { term: string; confidence: number }[];
}

/** What getBoq receives. */
export interface DictionaryInput {
  dictionaries: Dictionary[];
  settings?: ResolutionSettings;
}
