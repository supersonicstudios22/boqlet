/**
 * ReadinessReport — the free, public IFC quantity readiness check (no account): how ready one model is for
 * quantity takeoff. Computed by the engine (`engine/ifc_boq/readiness.py`) from its own parse and one run of an
 * illustrative default preset; the API stores it for an hour and the app renders it
 * (`apps/app/src/features/readiness`). Counts and shares only: no element ids, no quantities.
 *
 * Shares are 0..1 (rounded to 3 decimals); a share over no elements is absent.
 */

/** The trades the check scores. */
export type ReadinessTrade = "structure" | "walls" | "openings" | "finishes";

/** What a top fix is about; the app words it (messages `readiness.fixes.<code>`), the engine only picks and counts. */
export type ReadinessFixCode =
  | "base_quantities"            // few elements carry IFC base quantity sets
  | "proxy_elements"             // elements exported as IfcBuildingElementProxy (or IfcBuiltElement)
  | "missing_materials"          // elements that need a material have none
  | "missing_type_names"         // elements without a type name
  | "unrecognised_names"         // names the seed dictionaries don't recognise
  | "no_storeys"                 // elements on no storey (or a model without storeys)
  | "open_geometry"              // bodies that are not closed: volumes can't be trusted
  | "orphan_openings"            // openings in no host element
  | "unhosted_doors_windows"     // doors and windows that fill no opening
  | "open_questions";            // a default run asks many questions

export interface ReadinessClassRow {
  /** Normalised IFC class (`IfcWallStandardCase` counts as `IfcWall`). */
  ifcClass: string;
  count: number;
  /** Elements of the class with at least one IFC base quantity set (`BaseQuantities`, `Qto_*`). */
  withBaseQuantities: number;
  baseQuantityShare: number;
}

export interface ReadinessTradeScore {
  trade: ReadinessTrade;
  /** Elements of the model in the trade's classes. */
  elements: number;
  /** 0..100; absent when the model has no element of the trade. */
  score?: number;
  /** `good` from 80, `fair` from 50, else `poor`; absent with the score. */
  band?: "good" | "fair" | "poor";
  /** The shares the score is made of (see `scoreRule`); a part no element of the trade needs is absent. */
  parts?: {
    baseQuantities?: number;
    geometry?: number;
    materials?: number;
    typeNames?: number;
    storeys?: number;
    questions?: number;
  };
}

export interface ReadinessFix {
  code: ReadinessFixCode;
  severity: "high" | "medium" | "low";
  /** Elements, names, openings or questions the finding is about. */
  count: number;
  /** Their share of the model's elements (or of the names, the openings), when it has one. */
  share?: number;
  /** Slugs of public guides on booqlet.com (`/{lang}/blog/{slug}`) that explain the fix. */
  links: string[];
}

export interface ReadinessReport {
  schemaVersion: "1";
  /** The version of the scoring rule (docs/product/readiness-check.md); a change of weights bumps it. */
  scoreRule: "readiness-score/1";
  engineVersion: string;
  header: {
    ifcSchema: string;
    /** The authoring application (IfcApplication), else the header's originating system. */
    authoringApp?: string;
    modelView?: string;
    sizeBytes: number;
  };
  elements: {
    total: number;
    /** Most elements first. */
    byClass: ReadinessClassRow[];
  };
  baseQuantities: { elements: number; share?: number };
  proxies: { count: number; share?: number };
  /** Elements of the classes that need a material (walls, slabs, beams, columns, coverings…) without one. */
  materials: { checked: number; missing: number; share?: number };
  typeNames: { missing: number; share?: number };
  names: {
    /** Distinct (field, name) pairs the model uses: materials, layer materials, type names, room names. */
    distinct: number;
    unrecognised: number;
    /** Unrecognised names, the ones a rule reads first, then by how many elements carry them (at most 20). */
    top: { field: string; name: string; count: number; readByRules: boolean }[];
  };
  storeys: {
    count: number;
    /** By elevation. */
    list: { name?: string; elevation?: number; elements: number }[];
    elementsWithoutStorey: number;
  };
  questions: {
    total: number;
    blocking: number;
    /** At most 10 kinds, most questions first. */
    byKind: { kind: string; count: number }[];
    /** The preset the default run used (`id@version`) and its dictionaries. */
    ruleSet: string;
    dictionaries: string[];
  };
  openings: {
    total: number;
    withoutHost: number;
    withoutFilling: number;
    doorsAndWindows: number;
    doorsAndWindowsWithoutOpening: number;
  };
  trades: ReadinessTradeScore[];
  /** Most severe first. */
  fixes: ReadinessFix[];
}
