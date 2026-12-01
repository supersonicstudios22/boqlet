/**
 * Classification — input (3) of getBoq.
 *
 * Classification only LABELS BoQ lines. It never changes a quantity.
 * Two separate things:
 *
 *   CodeList            the code list itself, loaded once and shared
 *                       (Uniclass, ICMS, CCI, OmniClass, a company's own codes,
 *                       a client's tender chapters)
 *   ClassificationMap   how BoQ lines get codes from one CodeList
 *                       (written by you, a company, or imported from a tender)
 *
 * getBoq takes any number of { codeList, map } pairs, so one line can carry a
 * Uniclass code, a company code and a tender position at the same time.
 * Grouping and subtotals then use the hierarchy of whichever list is chosen.
 */

import type { Expr } from "./rules";

/* ============================================================================
 * Code lists
 * ========================================================================== */

export interface Code {
  code: string;                     // "EF_25_10", "B.03", "03 30 00"
  title: string;
  /** Parent code. Omit to derive it from `CodeList.separator`. */
  parent?: string;
  /** 0 = top level. Omit to derive it. */
  level?: number;
  /**
   * The item text (P14, BR-11): the written description of the BoQ item that is priced, a template
   * with blanks the engine fills per line, same syntax as a rule's line text (`{thickness}`,
   * `{thickness*1000}`, `{expr: …}`). Its lines show the filled text (`LineCode.text`).
   */
  description?: string;
  /**
   * The unit lines under this code are priced in (review D-37/D-38), e.g. "m2" from a client's BoQ: Add line
   * offers it with the item text. A label like the rest: it never converts or changes a quantity (rule 6).
   */
  unit?: string;
  /** Translations of the title, by locale. */
  titles?: Record<string, string>;
  deprecated?: boolean;
  /** Free extra columns from the source, e.g. Uniclass "NRM" or "NBS Code". */
  extra?: Record<string, string>;
}

export interface CodeList {
  schemaVersion: "1.0";
  id: string;                       // "uniclass2015-ef", "acme-cost-codes"
  name: string;                     // "Uniclass 2015 – Elements/functions"
  kind: "official" | "company" | "client" | "other";
  publisher?: string;
  version?: string;                 // e.g. "v1.10 (2021-07)"
  locale?: string;
  /**
   * How lines, sections and position numbers are ordered (review E-21): `code` (default) by the codes in natural
   * order, `list` by the codes' order in this list (a client's numbering that is not sortable). With `list`, each
   * line's code path step carries its `order` (its index here).
   */
  order?: "code" | "list";
  licence?: {
    name: string;                   // "CC BY 4.0", "NBS terms", "Proprietary – licensed to ACME"
    url?: string;
    attribution?: string;
    /** May this list be shipped to other organisations? */
    redistributable: boolean;
  };
  /** Names of hierarchy levels, top first, e.g. ["Group", "Sub group", "Section", "Object"]. */
  levels?: string[];
  /** Separator used to derive parents from codes, e.g. "_" (EF_25_10 -> EF_25). */
  separator?: string;
  codes: Code[];
}

/* ============================================================================
 * Mapping BoQ lines to codes
 * ========================================================================== */

/**
 * What a map rule can look at. Lines are matched, not elements, because
 * classification labels lines. Fields available to `where`:
 *   rule_id, rule_kind ("item" | "derived" | "manual"), manual_kind, tags,
 *   unit, source ("measured" | "derived" | "manual" | "flagged"),
 *   family, ifc_class, predefined_type, material, element_type (dictionary terms),
 *   storey, storey_elevation, and keys.<lineKey field>
 *   e.g. keys.type_name, keys.material, keys.thickness
 * Fields with several values across the line's elements hold the most common one,
 * and the engine warns when a map rule depends on such a mixed field: the fix is
 * to add that field to the rule's lineKey so the line splits.
 */
export type LineMatch =
  | { ruleId: string | string[] }
  | { tag: string | string[] }
  | { manualKind: string | string[] }
  | { where: Expr }
  | { all: LineMatch[] }
  | { any: LineMatch[] }
  | { not: LineMatch };

/** A fixed code, a code looked up from a line field, or (derived lines) the source line's code. */
export type CodeTarget =
  | string
  | { fromSource: true }
  | {
      /** Line field to look up, e.g. "material" or "keys.type_name". */
      lookup: string;
      table: Record<string, string>;
      default?: string;
    };

export interface MapRule {
  id: string;
  match: LineMatch;
  code: CodeTarget;
  /** Higher wins when several rules match. Default 0; ties go to the first rule. */
  priority?: number;
  note?: string;
  /**
   * A condition every line this rule codes should meet (same fields as `where`), e.g.
   * `NOT (is_external = true)` on internal walls. A line the rule codes that does not meet it keeps
   * the code and gets a `code_check` warning: the code contradicts the model (review A-21).
   */
  expect?: Expr;
}

export interface ClassificationMap {
  schemaVersion: "1.0";
  id: string;
  name: string;
  version: string;
  /** CodeList.id this map points into. Every code must exist in that list. */
  codeList: string;
  /** Inherit rules from another map; rules override by id. */
  extends?: string;
  remove?: string[];

  /**
   * Where codes may come from, in priority order:
   *   "decision"  a user's answer for this project
   *   "map"       the rules below
   *   "ifc"       classification references already on the elements in the IFC
   */
  sources?: ("decision" | "map" | "ifc")[];
  ifc?: {
    /** IfcClassification names that count as this code list, e.g. ["Uniclass", "Uniclass 2015"]. */
    systemNames: string[];
    /** A line has many elements; how to pick one code when they disagree. */
    agreement: "all" | "majority" | "ask";
  };

  rules: MapRule[];

  /** Line matched by no rule. */
  onUnmapped: "flag" | "ask" | { code: string };
  /** Several rules with equal priority match. */
  onConflict: "first" | "ask";
}

/** What getBoq receives per classification system. */
export interface ClassificationInput {
  codeList: CodeList;
  map: ClassificationMap;
}

/** What each BoQ line carries per system (see engine.ts BoqLine.codes). */
export interface LineCode {
  system: string;                   // CodeList.id
  code: string;
  title: string;
  /** Full path from the top level, used for grouping and subtotals. */
  path: {
    code: string;
    title: string;
    /** The code's index in its list, when the list is kept in its own order (`CodeList.order: "list"`, review E-21). */
    order?: number;
  }[];
  source: "decision" | "map" | "ifc" | "default" | "item";
  mapRuleId?: string;
  /** The code's item text filled with this line's values (EN-010); absent when the code has none. */
  text?: string;
}
