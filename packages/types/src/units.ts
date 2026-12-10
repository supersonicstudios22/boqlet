/**
 * The unit registry (review A-28): every unit a BoQ line, a quantity or a manual item may be stated in, with what
 * it measures and its factor from SI. One table for the engine (`npm run codegen` writes
 * engine/ifc_boq/data/units.json) and the app's labels (`apps/app/messages/<locale>/units.json`, keyed by the
 * same ids). Ids are language-neutral keys; the app shows each in the user's language.
 *
 * The engine measures in SI (m, m2, m3, kg, nr); a line's value in a unit = the SI value x `perSi`.
 * `presets.check` refuses a unit that is not here, and one of the wrong dimension for its quantity
 * (cm on an area, l on a length); a run of an older preset with such a unit warns (`rule_set`).
 */

export type Dimension =
  | "count"     // pieces: nr
  | "lump"      // an item or sum priced as one: item, sum
  | "time"      // daywork: h
  | "length"
  | "area"
  | "volume"
  | "mass";

export interface UnitInfo {
  dimension: Dimension;
  /** The value in this unit of 1 SI unit of its dimension (m, m2, m3, kg; 1 for count, lump and time). */
  perSi: number;
}

/** The international inch, foot, yard and pound (1959), exact by definition (review E-07). */
const INCH = 0.0254;
const FOOT = 0.3048;
const YARD = 0.9144;
const POUND = 0.45359237;

export const UNITS = {
  nr: { dimension: "count", perSi: 1 },
  item: { dimension: "lump", perSi: 1 },
  sum: { dimension: "lump", perSi: 1 },
  h: { dimension: "time", perSi: 1 },
  mm: { dimension: "length", perSi: 1000 },
  cm: { dimension: "length", perSi: 100 },
  m: { dimension: "length", perSi: 1 },
  km: { dimension: "length", perSi: 0.001 },
  in: { dimension: "length", perSi: 1 / INCH },
  ft: { dimension: "length", perSi: 1 / FOOT },
  yd: { dimension: "length", perSi: 1 / YARD },
  mm2: { dimension: "area", perSi: 1_000_000 },
  cm2: { dimension: "area", perSi: 10_000 },
  m2: { dimension: "area", perSi: 1 },
  ft2: { dimension: "area", perSi: 1 / FOOT ** 2 },
  yd2: { dimension: "area", perSi: 1 / YARD ** 2 },
  l: { dimension: "volume", perSi: 1000 },
  m3: { dimension: "volume", perSi: 1 },
  ft3: { dimension: "volume", perSi: 1 / FOOT ** 3 },
  yd3: { dimension: "volume", perSi: 1 / YARD ** 3 },
  g: { dimension: "mass", perSi: 1000 },
  kg: { dimension: "mass", perSi: 1 },
  t: { dimension: "mass", perSi: 0.001 },
  lb: { dimension: "mass", perSi: 1 / POUND },
  /** The short (US) ton, 2,000 lb (review D-09). `t` is the metric tonne. */
  tn: { dimension: "mass", perSi: 1 / 2000 / POUND },
} as const satisfies Record<string, UnitInfo>;

export type RegisteredUnit = keyof typeof UNITS;

/**
 * The unit a line is shown and exported in when the project's unit system is imperial (review D-09): lines are
 * measured, rounded and keyed in their rule's unit, and the engine adds `BoqLine.display` in this unit. Units
 * not listed (counts, lumps, time, litres, units already imperial) are shown as they are.
 */
export const IMPERIAL_DISPLAY = {
  mm: "in",
  cm: "in",
  m: "ft",
  km: "ft",
  mm2: "ft2",
  cm2: "ft2",
  m2: "ft2",
  m3: "yd3",
  g: "lb",
  kg: "lb",
  t: "tn",
} as const satisfies Partial<Record<RegisteredUnit, RegisteredUnit>>;

/** What each quantity kind measures; `formula`, derived and manual quantities may use any registered unit. */
export const KIND_DIMENSION = {
  count: "count",
  length: "length",
  perimeter: "length",
  area: "area",
  volume: "volume",
  mass: "mass",
} as const satisfies Record<string, Dimension>;
