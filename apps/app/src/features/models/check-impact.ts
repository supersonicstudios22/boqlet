/**
 * Which input checks can move a quantity (review C-41), for the version page's one-line summary. The codes are the
 * engine's `CheckCode` (packages/types/src/parsed.ts); this only sorts them for reading and changes no number.
 *
 * May affect quantities: a reported value that disagrees with the geometry (the engine picks one, a question asks),
 * geometry that is open, missing or failed, overlapping solids (double counting), no material or a contradicting
 * flag (rules select by them), proxies (unknown objects, unmatched until answered).
 * Information only: faces flipped (repaired), names and sets read back, placeholders, no reported quantities (the
 * geometry is measured), no storey (only the location).
 */
export const AFFECTS_QUANTITIES: ReadonlySet<string> = new Set([
  "volume_mismatch",
  "area_mismatch",
  "not_watertight",
  "no_geometry",
  "geometry_error",
  "overlap",
  "no_material",
  "flag_conflict",
  "proxy_element",
]);

/** A check may move a quantity when its code says so or the engine calls it an error. */
export const affectsQuantities = (code: string, severity?: string) => severity === "error" || AFFECTS_QUANTITIES.has(code);

/** IFC classes with a plain name in `models.report.classes` (the rest show the IFC name alone). */
export const PLAIN_CLASSES: ReadonlySet<string> = new Set([
  "IfcBeam", "IfcBuildingElementPart", "IfcBuildingElementProxy", "IfcChimney", "IfcColumn", "IfcCovering", "IfcCurtainWall",
  "IfcDiscreteAccessory", "IfcDistributionControlElement", "IfcDoor", "IfcElementAssembly", "IfcEnergyConversionDevice",
  "IfcFlowController", "IfcFlowFitting", "IfcFlowMovingDevice", "IfcFlowSegment", "IfcFlowTerminal", "IfcFooting",
  "IfcFurnishingElement", "IfcFurniture", "IfcLightFixture", "IfcMember", "IfcPile", "IfcPlate", "IfcRailing", "IfcRamp",
  "IfcRampFlight", "IfcReinforcingBar", "IfcRoof", "IfcSlab", "IfcSpace", "IfcStair", "IfcStairFlight",
  "IfcSystemFurnitureElement", "IfcWall", "IfcWallStandardCase", "IfcWindow", "IfcOpeningElement", "IfcPipeSegment",
  "IfcPipeFitting", "IfcDuctSegment", "IfcDuctFitting", "IfcAirTerminal", "IfcSanitaryTerminal", "IfcShadingDevice",
]);
