/**
 * OurRuleType — the universal shape of a measurement rule set.
 *
 * One shape, any standard. DIN-based, NRM-based, regional, client-imposed or a
 * firm's own invented rules are all just *filled-in copies* of this type.
 *
 * Standards differ in three ways, so the type has three kinds of slots:
 *   - NUMBER  slots: thresholds, factors, coefficients      (e.g. opening threshold 0.5 m2)
 *   - CHOICE  slots: which way to measure, from a fixed list (e.g. windows by count | area)
 *   - TEXT    slots: descriptions, labels                    (e.g. "Window {width}x{height}")
 * Plus one safety valve: a FORMULA override for the rare rule no slot covers.
 *
 * Any field typed `Value<T>` can hold a literal OR a reference to a named
 * parameter (`{ param: "opening_threshold" }`). Parameters are the slots a
 * standard fills in; items reference them, so changing a value never means
 * editing a rule.
 *
 * Rules contain no measuring logic. The engine measures every element once into
 * `MeasuredElement` (see measured.ts); rules only select, combine and label.
 */

import type { ElementFamily } from "./families";
import type { MeasuredField, Unit } from "./measured";

/* ============================================================================
 * 1. Slots: parameters and values
 * ========================================================================== */

/**
 * How a slot is presented as a question in the settings questionnaire. All optional:
 * a slot without them still works, it is just listed under "Other settings".
 */
export interface SlotPrompt {
  /** Short name, used in tables and next to fields bound to the slot. */
  label: string;
  /** `RuleSet.sections[].id` this slot is asked in. */
  section?: string;
  /** The question as a person reading their rulebook would answer it. */
  question?: string;
  help?: string;
  /** A worked example, e.g. "A 10 m2 wall with a 0.6 m2 window: …". */
  example?: string;
  /** Only relevant when another slot has one of these values (the questionnaire dims it otherwise). */
  dependsOn?: { param: string; values: (string | number | boolean)[] };
  /**
   * The setup wizard (F16, P42, EN-011): the id of a `RuleSet.setupSteps` entry this question appears
   * on (part 1c), or "skip" to keep an item-switching yes/no question off the checklist (part 1a).
   */
  setup?: string;
}

/** One screen of the setup wizard's "How the main items are measured" (F16 part 1c), in order. */
export interface SetupStep {
  id: string;
  title: string;
  intro?: string;
}

/** A named, editable slot. This is what a standard "fills in". */
export type Param =
  | (SlotPrompt & {
      type: "number";
      value: number;
      unit?: Unit;
      /** Allowed range of the answer; Check reports an answer outside it. */
      min?: number;
      max?: number;
      /**
       * The answer is a factor that people state as a percentage over 1 (review N-64): editors show and take
       * 1.05 as "5 %". Display only: the value stays the factor, and formulas use it as such.
       */
      asPercent?: boolean;
    })
  | (SlotPrompt & {
      type: "choice";
      value: string;
      options: readonly string[];
      /** Readable text per option, e.g. { volume_from_thickness: "m3 from a thickness, m2 below" }. */
      optionLabels?: Record<string, string>;
    })
  | (SlotPrompt & { type: "boolean"; value: boolean })
  | (SlotPrompt & { type: "text"; value: string })
  /**
   * A formula the standard supplies ("tell me your formula for wall formwork").
   * Bound where a rule expects an expression: a `formula` quantity or a derived rule's quantity.
   */
  | (SlotPrompt & {
      type: "formula";
      value: Expr;
      unit?: Unit;
      /** What the formula can use, e.g. "src.* = the wall's measured fields". */
      variables?: string;
      /**
       * Ready-made answers offered as a pick list ("both faces", "one face"). Picking one copies its
       * formula into `value`; the formula stays visible and editable, and an edited one is "custom".
       * Presentation only: the engine reads `value`.
       */
      choices?: { label: string; value: Expr }[];
    });

/** A group of questions in the settings questionnaire, in display order. */
export interface RuleSection {
  id: string;
  title: string;
  intro?: string;
}

/** Reference to a named parameter in `RuleSet.params`. */
export interface ParamRef {
  param: string;
}

/** A literal value, or a slot to be filled from `params`. */
export type Value<T> = T | ParamRef;

/**
 * A formula in the small, safe expression language.
 *
 * Grammar (evaluated only by the engine, never by `eval`):
 *   literals      12  0.5  "text"  true  false   ("text": any characters as written, "béton" included;
 *                 the only escapes are \"  \\  \n  \t  \uXXXX)
 *   operators     + - * /  ( )  = != > >= < <=  AND OR NOT
 *   functions     IF(c,a,b)  MIN(a,b,..)  MAX(a,b,..)  ROUND(x,step)  CEIL(x,step)
 *                 FLOOR(x,step)  ABS(x)  SQRT(x)  PI()  COALESCE(a,b,..)
 *                 UNDER(term, "concrete")   true if a dictionary term is that term or beneath it
 *   variables     any MeasuredField           e.g. net_area, thickness, length
 *                 props["Pset_WallCommon.FireRating"]
 *                 p.<param>                   e.g. p.opening_threshold
 *                 building.<field>            whole-building values (BuildingMeasures), e.g. building.gross_volume
 *                 src.<field> / src.qty       (derived rules only: the source element / line)
 *   aggregates    SUM | COUNT | MIN | MAX | AVG over a collection, with optional WHERE:
 *                   SUM(openings.area WHERE area > p.opening_threshold)
 *                   SUM(layers.volume WHERE material = "concrete")
 *                   COUNT(openings WHERE kind = "door")
 *                   SUM(faces.net_area WHERE side = "a")
 *                 collections: openings, layers, faces, children
 */
export type Expr = string;

/** Template text with {placeholders}: any MeasuredField, p.<param>, or {expr:...}. */
export type Template = string;

/* ============================================================================
 * 2. Selecting elements
 * ========================================================================== */

export type SelectorField =
  | MeasuredField
  | "ifc_class"
  | "predefined_type"
  | "type_name"
  | "family"
  | "family_name"
  | "material"
  | "element_type"
  | "space_type"
  | "discipline"
  | "storey"
  | "space"
  | "zone"
  | "status"
  | "is_external"
  | "load_bearing"
  | "system"
  | "profile"
  | "nominal_size"
  | "tag"
  | `props.${string}`;

export type SelectorOp =
  | "eq" | "neq"
  | "in" | "not_in"
  | "gt" | "gte" | "lt" | "lte"
  | "between"
  | "contains" | "starts_with" | "matches" // matches = regex: RE2 syntax, case-insensitive (as TextMatch's)
  | "exists" | "missing"
  | "under"; // dictionary term or anything beneath it: material under "concrete" matches "concrete.in_situ"

export type Selector =
  | { all: Selector[] }
  | { any: Selector[] }
  | { not: Selector }
  | { field: SelectorField; op: SelectorOp; value?: Value<unknown> }
  | { family: ElementFamily | ElementFamily[] }
  /**
   * Elements of these IFC classes; classes are normalised by the engine (IfcWallStandardCase -> IfcWall). A class
   * takes its subtypes in every schema the engine reads (IfcFurnishingElement takes IfcFurniture; IfcBuiltElement
   * every wall, slab and door), unless `exact` is true: then only elements of exactly these classes (the generic
   * IfcBuiltElement of an IFC4.3 file, not the walls). A selector that names a class and one of its own
   * supertypes without `exact` is refused by the check (D316).
   */
  | { ifcClass: string | string[]; exact?: boolean }
  | { expr: Expr }; // escape hatch: any boolean expression

/* ============================================================================
 * 3. Quantities: what gets measured
 * ========================================================================== */

/** Which surface of a planar element is measured. */
export type AreaSurface =
  | "main"        // engine's default face (centreline / mean for walls, top for slabs)
  | "side_a"      // one face
  | "side_b"      // the other face
  | "both"        // sum of both faces (e.g. formwork, paint both sides)
  | "larger"      // the larger face
  | "smaller"     // the smaller face
  | "mean"        // average of both faces
  | "top"
  | "bottom"
  | "edges"       // edge faces (e.g. slab edge formwork)
  | "footprint"   // plan projection
  | "developed";  // true sloped / unfolded area (roofs, stairs)

/** Which dimension of a linear element is measured. */
export type LengthBasis =
  | "axis"        // along the element axis
  | "overall"     // full length incl. overlaps
  | "clear"       // clear span between supports
  | "centreline"
  | "girth"       // developed width of a profile (flashings, gutters)
  | "perimeter";

/** How a mass is obtained. */
export type MassBasis =
  | "nominal_per_length" // length x nominal kg/m from the section designation
  | "volume_density"     // volume x density
  | "reported";          // a mass property already in the model

/**
 * How openings / voids / embedded parts are treated. Covers the common patterns
 * across measurement standards without encoding any particular one.
 */
export type DeductionMode =
  | "none"            // never deduct
  | "all"             // deduct every opening
  | "over_threshold"  // deduct openings larger than threshold, in full
  | "excess_only"     // deduct only the part of each opening above the threshold
  | "per_element_sum";// deduct if the SUM of openings in the element exceeds threshold

export interface DeductionRule {
  /** What is deducted. */
  what:
    | "openings"      // all openings
    | "doors"
    | "windows"
    | "voids"         // openings without a filling (shafts, holes)
    | "embedded"      // elements passing through (columns through slabs, beams in walls, columns in rooms)
    | "recesses";     // recesses: area of the recess, or area x recess depth for volumes ("openings" never includes them)
  mode: Value<DeductionMode>;
  /** Threshold value, compared using `compareBy`. */
  threshold?: Value<number>;
  compareBy?: Value<"area" | "width" | "height" | "length" | "volume">;
  /** Add reveal / jamb surfaces back when an opening is deducted. */
  addReveals?: Value<boolean>;
  /** Restrict which openings this rule applies to. */
  where?: Expr;
}

export interface Rounding {
  step: Value<number>;                 // e.g. 0.01
  mode: Value<"nearest" | "up" | "down">;
  /** Round each element before summing, or the summed line. */
  at: Value<"element" | "line">;
}

/**
 * The quantity specification. A discriminated union by measurement kind, plus
 * the two structural slots (`choose`, `when`) that let standards differ in the
 * *way* of measuring, and the `formula` safety valve.
 */
export type QuantitySpec =
  | { kind: "count"; unit?: Unit }
  | {
      kind: "length";
      basis?: Value<LengthBasis>;
      deductions?: DeductionRule[];
      unit?: Unit;
    }
  | {
      kind: "area";
      surface?: Value<AreaSurface>;
      /** Gross ignores openings unless `deductions` say otherwise. */
      start?: Value<"gross" | "net">;
      deductions?: DeductionRule[];
      unit?: Unit;
    }
  | {
      kind: "volume";
      start?: Value<"gross" | "net">;
      deductions?: DeductionRule[];
      unit?: Unit;
    }
  | {
      kind: "mass";
      basis: Value<MassBasis>;
      density?: Value<number>;           // kg/m3, used with volume_density
      unit?: Unit;
    }
  | { kind: "perimeter"; unit?: Unit }
  /** CHOICE slot: pick one of several ways of measuring. */
  | {
      kind: "choose";
      pick: Value<string>;
      options: Record<string, QuantitySpec>;
    }
  /** Conditional way of measuring, e.g. m3 above a thickness, m2 below. */
  | {
      kind: "when";
      if: Expr;
      then: QuantitySpec;
      else: QuantitySpec;
    }
  /** Safety valve: any formula, written here or taken from a formula slot. */
  | { kind: "formula"; expr: Value<Expr>; unit: Unit };

/* ============================================================================
 * 4. Item rules: element -> BoQ line
 * ========================================================================== */

/** What one rule produces lines from. */
export type Breakdown =
  | "element"   // one source per element (whole wall)
  | "layer"     // one source per material layer (brick, insulation, block...)
  | "face"      // one source per face (side a, side b) — for room-based finishes
  | "material"  // one source per distinct material
  | "child";    // one source per aggregated part (stair flight, stringer)

/** What happens when a needed value is missing on an element. */
export type OnMissing =
  | "flag"                         // keep the line, quantity blank, reason stated
  | "skip"                         // leave this element out (still reported in QA)
  | "ask"                          // pre-flight question to the user
  | { default: Value<number> };    // use a logged default value

/** Split lines into bands by a numeric field, e.g. work above 3.5 m height. */
export interface Band {
  field: MeasuredField;
  edges: Value<number>[];          // [0.1, 0.25] => <0.1, 0.1-0.25, >0.25
  labels?: string[];
}

export interface ItemRule {
  id: string;
  label: string;
  /** Informative; also lets the editor offer only valid quantity kinds. */
  family?: ElementFamily | ElementFamily[];

  /** Which elements (or parts) this rule takes. */
  match: Selector;
  /**
   * Elements that are parts of an aggregate (a roof's slab, a stair's flights and
   * railings) are skipped by default when some enabled rule measures the parent,
   * to avoid counting twice. "include" measures them anyway (e.g. stair railings).
   */
  parts?: "skip" | "include";
  breakdown?: Value<Breakdown>;
  /** Filter applied after breakdown, e.g. only layers with material = "plasterboard". */
  partFilter?: Expr;

  /** How the quantity is measured. */
  quantity: QuantitySpec;
  /** Multiplier, e.g. allowance or overlap factor. Default 1. */
  factor?: Value<number>;
  /** Minimum chargeable quantity per element or per line, stated in the line's unit (review A-28). */
  minimum?: { value: Value<number>; per: Value<"element" | "line"> };
  rounding?: Rounding;

  /** What splits elements into separate lines (same key = summed together). */
  lineKey?: (SelectorField | Expr)[];
  bands?: Band[];

  /** Line text. */
  description: Value<Template>;

  /**
   * Double-counting guard. Each element may be claimed once per claim name
   * (e.g. "structure", "finish_side_a"). Two rules claiming the same name on
   * the same element is a pre-flight warning.
   */
  claims?: string[];

  onMissing?: OnMissing;
  /** Free labels used by classification maps and grouping. */
  tags?: string[];
  /** Disable without deleting (useful in derived rule sets). */
  enabled?: Value<boolean>;
  /**
   * What happens to the elements this rule matches while it is disabled. "exclude" (default): they are
   * left out of the BoQ and counted as excluded (furniture, MEP switched off). "ask": they are left to
   * coverage, so each kind becomes an `unmatched` question whose answer can measure them by any rule
   * (as-modelled's unclassified objects, A-16).
   */
  whenDisabled?: "exclude" | "ask";
  /**
   * "in" (default): takes only elements this BoQ covers. "out": takes only the elements the rule
   * set's `scope` leaves out, e.g. demolition of elements marked for demolition.
   */
  scope?: "in" | "out";
  notes?: string;
}

/* ============================================================================
 * 5. Derived rules: quantities for work that is not modelled
 * ========================================================================== */

export interface DerivedRule {
  id: string;
  label: string;
  /** Source item rules this derives from. */
  from: string[];
  /**
   * "element": evaluated per source element (src.* = that element's measured fields).
   * "line":    evaluated per source BoQ line (src.qty = the line quantity).
   */
  scope: "element" | "line";
  /** Optional narrowing of sources. */
  where?: Expr;
  quantity: Value<Expr>;           // e.g. "src.qty * p.rebar_slab_kg_per_m3", or a formula slot
  unit: Unit;
  factor?: Value<number>;
  rounding?: Rounding;
  /**
   * Absent: one derived line per source line (keeps the source's split).
   * Present: group all sources by these fields of the source; [] = a single line.
   */
  lineKey?: (SelectorField | Expr)[];
  description: Value<Template>;
  onMissing?: OnMissing;
  tags?: string[];
  enabled?: Value<boolean>;
  notes?: string;
}

/* ============================================================================
 * 6. Manual items: lines with no model behind them
 * ========================================================================== */

export interface ManualItem {
  id: string;
  /** Preferred code by classification system. Unspecified systems still use their maps. */
  codes?: Record<string, string>;
  kind: "preliminary" | "provisional_sum" | "lump_sum" | "daywork" | "other";
  description: Value<Template>;
  unit: Unit;
  /** Empty (and no formula) = flagged line for the user to fill. */
  quantity?: Value<number>;
  /** Quantity from a formula over answers (p.*) and whole-building values (building.*), e.g.
   *  "building.gross_volume / 100" for an item priced per 100 m3 of building. Wins over `quantity`.
   *  Review D-37: it may also read other lines: `LINE("line key")` is a line's quantity after its edits
   *  (an excluded line counts 0), `LINES("rule id", "unit")` the sum of a rule's lines (the unit is needed
   *  when the rule's lines differ in unit). Manual lines read each other in dependency order; a cycle, a
   *  missing or unquantified line flags the line with a note. Only manual formulas read lines: elsewhere
   *  LINE and LINES are null. */
  formula?: Value<Expr>;
  /** Provisional and lump sums may carry an amount instead of a quantity. */
  amount?: Value<number>;
  tags?: string[];
  enabled?: Value<boolean>;
}

/* ============================================================================
 * 7. The rule set
 * ========================================================================== */

export interface RuleSetMeta {
  /** Free text, e.g. "Based on our reading of NRM2". Not a compliance claim. */
  basedOn?: string;
  author?: string;
  locale?: string;                 // description language, e.g. "en", "de", "sr"
  unitSystem: "metric" | "imperial";
  description?: string;
  /** Set by the engine on flattened snapshots: "as-modelled -> demo-tweaked". */
  chain?: string;
  /**
   * Set by the engine on flattened snapshots, for people: each level's name and version, the rule set first:
   * "Petra rules v3 → As modelled v1" (review A-34; `chain` holds ids, which can be `version-<uuid>`).
   */
  chainLabel?: string;
}

/**
 * What a BoQ covers. Elements matching any `exclude` condition are left out: not measured, not
 * asked about, counted in the log (e.g. existing and demolished elements in a renovation BoQ).
 * Items with `scope: "out"` measure exactly those.
 */
export interface RuleScope {
  exclude?: Selector[];
}

/**
 * How a line-key value reads in a description (review C-24). When lines of one rule share a description, each
 * gets the key values that tell them apart appended in words: "Edge formwork to slabs, 127mm Slab on Grade".
 */
export interface LineKeyWords {
  /** A template over `{value}`, the same syntax as a line text: `"{value*1000} mm"`, `"{IF(value, \"external\", \"internal\")}"`. */
  value?: string;
  /** The words for a missing value; without them a missing value adds nothing. */
  none?: string;
}

export interface RuleSetDefaults {
  rounding?: Rounding;
  onMissing?: OnMissing;
  breakdown?: Breakdown;
}

/** OurRuleType: a complete, self-contained rule set. */
export interface RuleSet {
  schemaVersion: "1.0";
  id: string;
  name: string;
  version: string;
  meta: RuleSetMeta;
  defaults?: RuleSetDefaults;

  /** The slots. A standard is mostly a set of values for these. */
  params: Record<string, Param>;
  /** The setup wizard's measuring screens (F16 part 1c, EN-011), in order. */
  setupSteps?: SetupStep[];
  /** How the slots are grouped into questions (settings questionnaire), in order. */
  sections?: RuleSection[];
  /** What the BoQ covers (elements left out). */
  scope?: RuleScope;
  /**
   * Review D-46: the models' input requirements as a buildingSMART IDS 1.0 document (XML text). Every run checks each
   * model against it (facets entity, attribute, property, material; others are said to be unchecked) and lists the
   * elements that fail a specification as an `ids` warning (Show in 3D). A patch's IDS replaces its parent's.
   */
  inputRequirements?: { ids: string; fileName?: string };

  items: ItemRule[];
  derived?: DerivedRule[];
  manual?: ManualItem[];
  /**
   * Words per line-key field (review C-24), for lines of one rule that would share a description. A field without
   * an entry reads as its value (a number formatted, `true` as the field's name without `is_`).
   */
  lineKeyWords?: Record<string, LineKeyWords>;
}

/**
 * A rule set that extends another. Only differences are stated:
 *   params   merge by name (value override, or new param)
 *   items / derived / manual   override by id, new ids added
 *   remove   ids to drop from the parent
 * The engine flattens the chain into a RuleSet and stores that snapshot.
 */
export interface RuleSetPatch {
  schemaVersion: "1.0";
  id: string;
  name: string;
  version: string;
  extends: string;
  meta?: Partial<RuleSetMeta>;
  defaults?: RuleSetDefaults;
  params?: Record<string, Param | { value: Param["value"]; setup?: string }>;
  /** Replaces the parent's setup wizard screens (F16 part 1c, EN-011). */
  setupSteps?: SetupStep[];
  /** Merge by field with the parent's (review C-24). */
  lineKeyWords?: Record<string, LineKeyWords>;
  /** Sections merge by id (title / intro override, new ones appended), so a patch can group its own questions. */
  sections?: RuleSection[];
  /** Replaces the parent's scope when present. */
  scope?: RuleScope;
  /** Review D-46: replaces the parent's input requirements (IDS) when present. */
  inputRequirements?: { ids: string; fileName?: string };
  items?: ItemRule[];
  derived?: DerivedRule[];
  manual?: ManualItem[];
  remove?: string[];
}

export type OurRuleType = RuleSet | RuleSetPatch;
