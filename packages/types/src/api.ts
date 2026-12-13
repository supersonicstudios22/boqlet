/**
 * Shapes the engine reports about models and runs (the model summary and scene, run requests),
 * first the proof of concept's HTTP contract (its server, engine/ifc_boq/api.py, was removed in
 * FE-046); the product's HTTP contract is packages/api/openapi.yaml. Job-shaped:
 *   upload a model  -> modelId (content hash)    = "model version"
 *   run             -> runId + BoqResult         = "run" (immutable)
 *   export          -> xlsx of a run
 */

import type { BoqResult, Decision, ModelScope } from "./engine";
import type { ManualItem, RuleSet } from "./rules";
import type { DictField, Dictionary, Resolution } from "./dictionary";
import type { Code } from "./classification";
import type { Check, CheckCode } from "./parsed";

export interface PresetInfo {
  id: string;
  name: string;
  description?: string;
  /** Rule sets: parent id when this one is a patch. */
  extends?: string;
  /** Dictionaries: layer. */
  layer?: "global" | "company" | "project";
  /** "shipped" = in the repo's presets/ (never overwritten); "user" = saved from the Library to presets/user. */
  origin: "shipped" | "user";
}

export interface ClassificationPresetInfo extends PresetInfo {
  /** False when the code list is not installed (e.g. Uniclass must be imported first). */
  available: boolean;
  reason?: string;
}

/** GET /api/presets */
export interface PresetsResponse {
  ruleSets: PresetInfo[];
  dictionaries: PresetInfo[];
  classifications: ClassificationPresetInfo[];
  /** Terms available for answering unknown_name questions. */
  terms: { id: string; label: string; category: string }[];
}

/**
 * POST /api/presets/{kind}/check (kind: rules | dictionaries | classifications)
 *
 * Asks the engine whether a draft preset is acceptable: schema, rule-set inheritance
 * and integrity, expression syntax, terms and codes that exist. Nothing is saved.
 * A classification draft is `{ codeList, map }`.
 */
export interface CheckPresetRequest {
  doc: unknown;
  /** Other unsaved drafts of the same kind, so a draft patch can extend a draft. */
  library?: unknown[];
}

/**
 * One problem of a draft preset (DEC-420): a stable `code` and its `params` (the question, item, code, entry or
 * meaning it concerns, values, limits), which the app writes in words; `message` is the engine's English, shown
 * when the app doesn't know the code.
 */
export interface PresetProblem {
  code: string;
  params: Record<string, unknown>;
  message: string;
}

export interface CheckPresetResponse {
  ok: boolean;
  problems: string[];
  /** The same problems, in the same order, with their codes (DEC-420). */
  problemDetails?: PresetProblem[];
  /** Rule sets only: the draft with its extends chain resolved (what the engine would run), or null. */
  flattened?: RuleSet | null;
}

/**
 * PUT /api/presets/{kind}/{id}: save a draft to presets/user (dev build). Same checks as /check; nothing is
 * written when there are problems. A shipped preset's id is refused (save the draft under a new id).
 * DELETE /api/presets/{kind}/{id} removes a saved one.
 */
export interface SavePresetRequest {
  doc: unknown;
}

export interface SavePresetResponse {
  saved: boolean;
  problems: string[];
}

/**
 * POST /api/models/{modelId}/names
 *
 * Every distinct name in a model (materials, layer materials, type names) and how the given
 * dictionaries resolve it. Dictionaries are sent as documents so unsaved drafts can be tried.
 */
export interface NamesRequest {
  dictionaries: Dictionary[];
}

export interface NameUse {
  field: DictField;
  raw: string;
  /** null = no dictionary entry matched. */
  term: string | null;
  method: Resolution["method"];
  layer?: "project" | "company" | "global" | "decision";
  /** Id of the dictionary whose entry matched. */
  dictionary?: string;
  entryId?: string;
  /** Number of elements that use this name. */
  count: number;
  classes: string[];
  /** Unresolved and of a kind the resolution settings ask about (askFor). */
  worthAsking: boolean;
  /** Values extractors pull out of the name, e.g. { thickness: 0.25 }. */
  extracted: Record<string, string | number>;
}

export interface NamesResponse {
  names: NameUse[];
}

/**
 * Code-list import from a spreadsheet, in two steps so columns can be mapped while seeing the file.
 * POST /api/codelists/read (multipart, field "file": .csv, .tsv, .txt, .xlsx) -> TableReadResponse
 * POST /api/codelists/build (CodeListBuildRequest) -> CodeListBuildResponse
 */
export interface TableColumnGuess {
  /** 0-based row index of the header row. */
  headerRow: number;
  code?: number;
  title?: number;
  parent?: number;
  description?: number;
  level?: number;
  /** Review D-38: the unit column (a client's BoQ); the line import also guesses `quantity`. */
  unit?: number;
  quantity?: number;
  /** Separator that derives parents from codes, if one fits ("." for B.01 under B). */
  separator?: string | null;
}

export interface TableReadResponse {
  sheets: { name: string; rows: string[][]; guess: TableColumnGuess }[];
}

export type CodeHierarchy = "separator" | "parent" | "level" | "flat";

export interface CodeListBuildRequest {
  rows: string[][];
  headerRow: number;
  /** Column indexes. code and title are required; extra columns are kept as Code.extra. */
  mapping: { code: number; title: number; parent?: number; description?: number; level?: number; unit?: number; extra?: number[] };
  hierarchy: CodeHierarchy;
  separator?: string | null;
  /** Review D-35: keep every column the mapping doesn't use as Code.extra, under its header. */
  keepOtherColumns?: boolean;
}

/**
 * Review D-37, "Import lines": POST /boqs/{boqId}/line-import/read (a TableReadResponse whose guess names
 * description / unit / quantity / code) and /line-import/build (LineImportBuildRequest -> LineImportBuildResponse).
 */
export interface LineImportBuildRequest {
  rows: string[][];
  headerRow: number;
  /** Column indexes; description is required. */
  description: number;
  unit?: number;
  quantity?: number;
  code?: number;
  /** The code list id the code column belongs to. */
  system?: string;
  kind?: "other" | "preliminary" | "provisional_sum" | "lump_sum" | "daywork";
  /** The unit of rows with a quantity and no unit. */
  defaultUnit?: string;
}

export interface LineImportBuildResponse {
  items: { input: { item: import("./rules").ManualItem; codes?: Record<string, string> }; row: number }[];
  problems: { row: number; message: string }[];
  stats: { lines: number; toConfirm: number; skipped: number; problems: number };
}

export interface CodeListBuildResponse {
  codes: Code[];
  problems: string[];
  stats: { codes: number; top: number; levels: number; skipped: number; duplicates: number };
}

/**
 * GET /api/models/{modelId}/scene - connects geometry.glb (GET /api/models/{modelId}/geometry.glb,
 * one mesh node per GlobalId) to BoQ lines, whose traces list element GlobalIds.
 */
export interface SceneIndex {
  elements: Record<
    string,
    {
      ifcClass: string;
      name?: string;
      type?: string;
      storey?: string;
      /** Aggregate parent (the roof of a roof slab). */
      parent?: string;
      /** Mesh nodes that draw it: itself, or its parts when it has no body (roofs, stairs). */
      parts?: string[];
    }
  >;
  spaces: string[];
  openings: string[];
}

/** POST /api/models (multipart, field "file") */
export interface ModelSummary {
  modelId: string;                 // sha256 of the file
  fileName: string;
  sizeBytes: number;
  ifcSchema: string;
  authoringApp?: string;
  disciplineGuess?: string;
  storeys: { name?: string; elevation?: number }[];
  elementCount: number;
  openingCount: number;
  spaceCount: number;
  byClass: Record<string, number>;
  checks: Partial<Record<CheckCode, number>>;
  /** The checks with their elements (at most 200 per code; `checks` has the whole count), without `data`. */
  checkDetails?: Omit<Check, "data">[];
  parseMs: number;
  cached: boolean;
}

/** One uploaded model in a run. Discipline defaults to the model's disciplineGuess. */
export interface RunModel {
  modelId: string;
  discipline?: string;
  scope?: ModelScope;
}

/** POST /api/runs  (dev server; the production backend will define its own) */
export interface RunRequest {
  /** One model (kept for the single-model UI and scripts). */
  modelId?: string;
  /** Several models combined into one BoQ (federation). Takes precedence over modelId. */
  models?: RunModel[];
  ruleSet: string;                 // preset id
  dictionaries: string[];          // preset ids, any layer order
  classifications: string[];       // preset ids
  decisions: Decision[];
  manualItems?: ManualItem[];
}

export interface RunResponse {
  runId: string;
  result: BoqResult;
  /** GET this to download the Excel BoQ. */
  xlsxUrl: string;
}

export interface ApiError {
  detail: string;
}
