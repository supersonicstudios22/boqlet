import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createFormatter, createTranslator } from "next-intl";
import engine from "../../messages/en/engine.json";
import srEngine from "../../messages/sr/engine.json";
import { boqFormatter } from "./boq-format";
import { engineTranslator, labelUnits, renderEngineMessage, type EngineMessage } from "./engine-message";

const t = createTranslator({ locale: "en", messages: { engine }, namespace: "engine", onError: () => {} });
const format = createFormatter({ locale: "en" });
const render = (m: EngineMessage) => renderEngineMessage(t as never, format as never, m);

/** Codes in a union type of `packages/types/src/messages.ts`, read from the source (the union has no runtime value). */
function union(name: string): string[] {
  const source = readFileSync(path.resolve(__dirname, "../../../../packages/types/src/messages.ts"), "utf8");
  const body = source.match(new RegExp(`export type ${name} =([^;]+);`))![1]!;
  return [...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);
}

/** Warnings whose params don't carry the whole message (or carry English text): they keep the engine's English. */
const WARNINGS_ON_FALLBACK = ["rule_set"];

/** Params as the engine writes them (`engine/ifc_boq`), one example per code. */
const EXAMPLES: Record<string, Record<string, unknown>> = {
  "question.unknown_name": { field: "space_name", raw: "Roof", count: 1, blocking: false },
  "question.settings_answered": { count: 3, ifcClass: "IfcWall", typeName: "Party Wall", quantity: "thickness", answer: "geometry" },
  // written by the API (Decisions.forProject, review G-105), with the params of the settings-answered question
  "question.settings_for_project": { count: 3, ifcClass: "IfcWall", typeName: "Party Wall", quantity: "volume", answer: "geometry" },
  "question.unmatched": { count: 2, ifcClass: "IfcBeam", name: "W310X60" },
  "question.contradiction": { count: 3, ifcClass: "IfcWall", typeName: "Party Wall", quantity: "thickness", minDifference: -0.1554, maxDifference: -0.1036, reported: 0.55, geometry: 0.493, source: "material layer set", unit: "m" },
  "question.contradiction_external": { count: 2, ifcClass: "IfcWall", typeName: "Exterior wall 300", says: "external", isExternal: false },
  "question.contradiction_material": { count: 1, ifcClass: "IfcRoof", typeName: "SG Metal Panels roof", nameMaterial: "metal", materials: ["board.plasterboard", "timber"] },
  "question.unclassified": { system: "ACME cost codes", description: "Concrete (-) in IfcFooting" },
  "question.classification_conflict": { system: "ACME cost codes", description: "Walls", rules: ["a", "b"], priority: 2 },
  "question.missing_data": { rule: "Walls", name: "Wall 1", reason: "no area", unit: "m2" },
  "question.orphan_override": { lineKey: "walls|brick", description: "Brick wall" },
  "question.stale_override": { lineKey: "walls|brick", description: "Brick wall", unit: "m2", atEdit: 512, now: 600.25, edited: 520 },
  "question.overlap": { first: "architecture", second: "structure", count: 4, ifcClass: "IfcColumn", percent: 80 },
  "question.double_claim": { count: 2, ifcClass: "IfcSlab", name: "Floor", claim: "slab", rules: ["Slabs", "Floors"] },
  "question.duplicate_conflict": {
    name: "CL_W1", ifcClass: "IfcWall", guid: "0NWseyvsH7_gBW225aGtuD", fields: ["type", "area"], kept: "structure", count: 2,
    copies: [
      { model: "architecture", ifcClass: "IfcWall", typeName: "Foundation", material: "Concrete", thickness: 0.28, volume: 6.8, area: 24.2916, length: 9.9 },
      { model: "structure", ifcClass: "IfcWall", typeName: "CL_W1", material: "Concrete", thickness: 0.28, volume: 12.67, area: 45.25207, length: 9.6 },
    ],
  },
  "question.alignment": {
    reference: "structure", model: "architecture", method: "globalIds", dx: -10, dy: 0, dz: 0, rotation: 0, rotated: false, distance: 10,
    pairs: 6, agree: 6, residual: 0, examples: ["0DyViLJJ175RvWQi1rE7a6", "2F44QMqSH3TOkM$SZoqCBe"],
  },
  unknown_code: { system: "acme", description: "Walls", code: "Z.99" },
  mixed_line: { system: "acme", description: "Walls", fields: ["material", "thickness"], mapRuleId: "walls" },
  item_text_blank: { system: "acme", lineKey: "walls|brick", description: "Walls", blank: "fire_rating" },
  code_check: { system: "acme", description: "Party Wall", code: "D.02", mapRuleId: "internal-walls", expect: "NOT (is_external = true)" },
  federation_storeys: { name: "Level 1", levels: ["Level 1", "Level 1 (structure)"] },
  federation_coordinates: { first: "a.ifc", second: "b.ifc" },
  federation_overlap: { first: "architecture", second: "structure", count: 4, ifcClass: "IfcColumn" },
  federation_unhosted: { count: 1 },
  federation_hole: { count: 3, ifcClass: "IfcColumn", fileName: "arch.ifc", discipline: "architecture", owners: ["structure"] },
  double_claim: { count: 2, claim: "slab", rules: ["slabs", "floors"] },
  double_count: { count: 228, family: "area", rules: ["Walls", "All walls"], ruleIds: ["all-walls", "walls"], ifcClass: "IfcWall", name: "Basic Wall" },
  implausible: { check: "slab_thickness", count: 11, ifcClass: "IfcSlab", typeName: "600mm Diameter", thickness: 6.002, width: 0.296, max: 1.5 },
  unhosted_opening: { ifcClass: "IfcWindow", name: "Window 1", wall: "Basic Wall:Exterior" },
  ids: { specification: "Walls: IsExternal", count: 3, applicable: 12, model: "none" },
};

/** Log entries whose params don't carry what the engine's English says: none since review E-15. */
const LOGS_ON_FALLBACK: Record<string, Record<string, unknown>> = {};

/** Params as the engine writes them in the calculation log (`engine/ifc_boq`, `log.add(code=, params=)`), one example per code. */
const LOG_EXAMPLES: Record<string, Record<string, unknown>> = {
  "log.parse.model": { fileName: "Duplex_A.ifc", schema: "IFC2X3", authoringApp: "Autodesk Revit 2011", elements: 286, openings: 43, spaces: 21, disciplineGuess: "architecture", discipline: "architecture" },
  "log.parse.verification": { checks: { volume_mismatch: 3, open_mesh: 1 } },
  "log.names.dictionaries": { dictionaries: [{ id: "global-materials", layer: "global" }, { id: "acme", layer: "company" }], decisions: 2 },
  "log.names.resolved": { field: "material", raw: "Concrete C30/37", term: "concrete", method: "startsWith", layer: "global", dictionary: "global-materials", entryId: "concrete", count: 12 },
  "log.names.unresolved": { field: "type_name", raw: "Pad 2", count: 2 },
  "log.names.summary": { resolved: 18, total: 21 },
  "log.match.rule_set": { name: "Duplex", chain: ["base", "duplex"], items: 14, derived: 3, manual: 1 },
  "log.match.rule_set_problem": { problem: "derived rule 'formwork' reads a rule that does not exist: 'beams'" },
  "log.match.ids": { specification: "Walls: IsExternal", count: 3, applicable: 12, model: "none" },
  "log.match.ids_note": { note: "IDS facets not checked by boqlet: classification" },
  "log.match.coverage": { measured: 240, covered: 12, excluded: 4, unmatched: 2 },
  "log.decision.answer_applied": { questionId: "name:material:Beton", answer: "concrete" },
  "log.decision.preference_applied": { questionId: "contradiction:thickness:IfcSlab:Floor-Grnd-Susp", answer: "geometry" },
  "log.decision.line_override": { description: "Walls", fields: ["quantity"], engineQuantity: 12.5, quantity: 13, reason: "Site measure" },
  "log.decision.edit_not_applied": { system: "ACME cost codes", description: "Walls", code: "Z.99" },
  "log.summary.question": { blocking: true, questionCode: "question.unmatched", message: "2 x IfcBeam 'W310X60' not measured by any rule. Assign a rule or exclude." },
  "log.summary.result": { lines: 42, flagged: 3, questions: 5, blocking: 1, status: "needs_input" },
  "log.classify.assigned": { system: "acme", description: "Walls", code: "D.02", title: "Internal walls", source: "map", mapRuleId: "internal-walls" },
  "log.classify.unassigned": { system: "acme", description: "Railings" },
  "log.classify.summary": { system: "ACME cost codes", coded: 40, total: 42 },
  "log.federation.models": { models: [{ name: "arch.ifc", discipline: "architecture", elements: 286 }, { name: "str.ifc", discipline: "structure", elements: 1 }] },
  "log.federation.duplicate": { name: "CL_W1", count: 2, kept: "str.ifc", dropped: ["arch.ifc"] },
  "log.decision.duplicate_copy": { name: "CL_W1", model: "structure", fields: ["type", "area"] },
  "log.federation.scope": { name: "Grid A", fileName: "str.ifc" },
  "log.federation.owner": { name: "Column C1", ifcClass: "IfcColumn", fileName: "str.ifc", discipline: "structure", match: "1hQ9$Kq0D0kRmR4bEKmD5g" },
  "log.federation.aggregate_part": { name: "Mullion 3", ifcClass: "IfcMember" },
  "log.federation.detached_part": { name: "Stringer 1", parent: "0NWseyvsH7_gBW225aGtuD", fileName: "str.ifc" },
  "log.federation.overlap_method": { byMesh: 120, byBox: 4 },
  "log.federation.model_report": { fileName: "arch.ifc", discipline: "architecture", taken: 250, elements: 286, leftToOthers: 30, duplicates: 1, excludedByScope: 5, takenWithoutOwner: 0 },
  "log.federation.aligned_storey": { source: "L1", sourceElevation: 3.05, fileName: "str.ifc", target: "Level 1", targetElevation: 3 },
  "log.federation.storey_warning": { name: "Level 1", levels: ["Level 1", "Level 1 (structure)"] },
  "log.federation.coordinate_warning": { first: "arch.ifc", second: "str.ifc" },
  "log.federation.alignment": EXAMPLES["question.alignment"]!,
  "log.federation.alignment_checked": { model: "mep", reference: "architecture", method: "globalIds", agree: 3, pairs: 3, follows: false },
  "log.decision.alignment": { ...EXAMPLES["question.alignment"], aligned: true },
  "log.decision.overlap_owner": { first: "architecture", second: "structure", count: 4, ifcClass: "IfcColumn", model: "structure" },
  "log.decision.overlap_both": { first: "architecture", second: "structure", count: 4, ifcClass: "IfcColumn" },
  "log.federation.overlap": { first: "architecture", second: "structure", count: 4, ifcClass: "IfcColumn", percent: 80 },
  "log.federation.aggregate_excluded": { name: "Roof", ifcClass: "IfcRoof", omitted: 3 },
  "log.federation.aggregate_resummed": { name: "Stair 1", ifcClass: "IfcStair", omitted: 2, kept: 5 },
  "log.federation.aggregate_summary": { count: 1 },
  "log.federation.missing_meshes": { models: ["mep.ifc"] },
  "log.federation.linked_opening": { name: "Door 7", ifcClass: "IfcDoor", fileName: "arch.ifc", opening: "3cUkl32yn9qRSPvBJVyWYp", host: "Wall W2", hostFileName: "str.ifc", oldHost: "2O2Fr$t4X7Zf8NOew3FK80" },
  "log.federation.opening_summary": { count: 6 },
  "log.federation.unhosted": { count: 2 },
  "log.federation.room_summary": { count: 9 },
  "log.federation.embedded": { name: "Column C1", ifcClass: "IfcColumn", fileName: "str.ifc", host: "Slab 2", hostFileName: "arch.ifc", volume: 0.0864 },
  "log.federation.embedded_summary": { count: 14 },
  "log.federation.embedded_failed": { count: 2, pairs: [["0NWseyvsH7_gBW225aGtuD", "1hQ9$Kq0D0kRmR4bEKmD5g"], ["3cUkl32yn9qRSPvBJVyWYp", "2O2Fr$t4X7Zf8NOew3FK80"]] },
  "log.match.out_of_scope": { count: 7 },
  "log.match.measured_by_parts": { name: "Roof", ifcClass: "IfcRoof", parts: 2 },
  "log.match.rule_selected": { ruleId: "walls", label: "Walls", count: 36 },
  "log.match.rule_disabled": { ruleId: "finishes", count: 12 },
  "log.decision.excluded": { count: 3 },
  "log.decision.claim_selected": { count: 2, claim: "slab", rules: ["slabs", "floors"], selected: "slabs" },
  "log.decision.claim_all": { count: 2, claim: "slab", rules: ["slabs", "floors"] },
  "log.match.double_count": { count: 228, family: "area", rules: ["Walls", "All walls"], ruleIds: ["all-walls", "walls"], ifcClass: "IfcWall", name: "Basic Wall" },
  "log.quantity.skipped": { name: "Wall 1", reason: "no area" },
  "log.quantity.parts_volume": { name: "Wall 1", breakdown: "layer", parts: 3, total: 4.912, element: 4.587 },
  "log.quantity.element": { name: "Wall 1", part: "Brick", calculation: "net area 11 m2 x thickness 0.1 m", quantity: 1.1, unit: "m3" },
  "log.quantity.line": { description: "Brick walls", quantity: 24.6, unit: "m3", elements: 12 },
  "log.derived.disabled": { ruleId: "formwork" },
  "log.derived.source": { ruleId: "formwork", source: "Column C1", calculation: "vertical_face_area = 4.8" },
  "log.derived.no_sources": { ruleId: "formwork" },
  "log.derived.line": { description: "Formwork to columns", quantity: 96.4, unit: "m2" },
  "log.manual.line": { description: "Site set-up", kind: "lump_sum", quantity: 1, unit: "item" },
  "log.measure.volume_conflict": { name: "Wall 1", geometry: 4.4, reported: 5, difference: -0.12 },
  "log.measure.unit_scale": { name: "Simple floor", quantity: "volume", stated: 13243.372, geometry: 13.243, scale: "1000", source: "BaseQuantities.GrossVolume", unit: "m3" },
  "log.measure.plausibility": { warning: "implausible", ...EXAMPLES.implausible },
  "log.measure.adopted": { name: "Wall 1", quantities: ["volume 4.587 m3 from PSet_Revit_Dimensions.Volume", "net area = (11 + 11) / 2 = 11 m2"] },
  "log.measure.embedded": { name: "Slab 2", count: 3, volume: 0.259 },
  "log.measure.formwork_faces": { name: "Column C1", faces: ["vertical faces 4.8 m2 = 4.8 m2", "soffit 0.16 m2 = 0.16 m2"] },
  "log.measure.room": { name: "Kitchen (room -> kitchen)", quantities: ["floor 12.4 m2", "ceiling 12.4 m2"], boundedBy: 6 },
  "log.measure.aggregate": { name: "Roof", quantities: ["area = sum of 2 planar part(s) = 40 + 40 = 80 m2"] },
  "log.measure.building": { quantities: "gross_floor_area 240.5 (derived), height 7.2 (stated)" },
  "log.measure.building_note": { note: "footprint_area = largest floor slab plan area of one storey (approximate)" },
  // review E-15: the four that kept the engine's English
  "log.invariants.violation": { check: "line_sum", id: "walls|brick", description: "Brick walls", quantity: 24.6, total: 24.5, unit: "m3" },
  "log.federation.missing_owner": EXAMPLES.federation_hole!,
  "log.federation.duplicate_conflict": EXAMPLES["question.duplicate_conflict"]!,
  "log.federation.room_contact": { name: "Wall 1", fileName: "arch.ifc", contacts: [{ spaceId: "2O2Fr$t4X7Zf8NOew3FK80", room: "Kitchen", side: "a", area: 11.2 }] },
};

describe("engine messages (F15 §4, contract change C01)", () => {
  it("has a catalogue entry for every question code and every warning code but the listed ones", () => {
    for (const code of [...union("QuestionCode"), ...union("WarningCode").filter((c) => !WARNINGS_ON_FALLBACK.includes(c))]) {
      expect(t.has(code as never), code).toBe(true);
      expect(EXAMPLES[code], `example params for ${code}`).toBeDefined();
    }
  });

  it("has a catalogue entry for every log code but the listed ones (review D-08)", () => {
    for (const code of union("LogCode")) {
      if (code in LOGS_ON_FALLBACK) {
        expect(t.has(code as never), code).toBe(false);
        continue;
      }
      expect(t.has(code as never), code).toBe(true);
      expect(LOG_EXAMPLES[code], `example params for ${code}`).toBeDefined();
    }
  });

  it("renders every catalogue entry from the engine's params, without the fallback", () => {
    for (const [code, params] of Object.entries({ ...EXAMPLES, ...LOG_EXAMPLES })) {
      const shown = render({ code, params, message: "FALLBACK" });
      expect(shown.source, code).toBe("key");
      expect(shown.text, code).not.toMatch(/FALLBACK|engine\./);
      // No placeholder left unfilled (the blank named by item_text_blank is shown in braces on purpose).
      if (code !== "item_text_blank") expect(shown.text, code).not.toMatch(/[{}]/);
    }
  });

  it("writes the Duplex's questions in full", () => {
    // Review C-15: what the file says, what the geometry measures, the difference, and what is used meanwhile
    expect(render({ code: "question.contradiction", params: EXAMPLES["question.contradiction"], message: "" }).text).toBe(
      "3 × IfcWall “Party Wall”: the file says 0.55 m thick; the geometry measures 0.493 m (-10%; -16% to -10% across the 3). Until you answer, the stated value is used. Which should we use?",
    );
    // WP-A1 A-02: a stated value 1000 times the geometry is a unit error, and the geometry is used
    expect(render({ code: "question.contradiction", message: "", params: {
      count: 1, ifcClass: "IfcSlab", typeName: "Simple floor", quantity: "volume", minDifference: -0.999, maxDifference: -0.999,
      reported: 13243.372, geometry: 13.243, source: "BaseQuantities.GrossVolume", unit: "m3", used: "geometry", unitError: true, scale: "1000",
    } }).text).toBe(
      "1 × IfcSlab “Simple floor”: the file gives the volume as 13,243.372 m³; the geometry measures 13.243 m³ (-100%). The stated value looks like a unit error (×1000), so the measured value is used until you answer. Which should we use?",
    );
    expect(render({ code: "question.contradiction", message: "", params: {
      count: 1, ifcClass: "IfcWall", typeName: "Basic Wall", quantity: "volume", minDifference: -0.12, maxDifference: -0.12,
      reported: 5, geometry: 4.4, source: "Qto_WallBaseQuantities.NetVolume", unit: "m3", used: "reported", unitError: false,
    } }).text).toBe(
      "1 × IfcWall “Basic Wall”: the file gives the volume as 5 m³; the geometry measures 4.4 m³ (-12%). Until you answer, the stated value is used (a stated volume usually allows for joins). Which should we use?",
    );
    // One count (the row shows the elements), and "not used by the rules" is the FYI group's heading, not the text
    expect(render({ code: "question.unknown_name", params: EXAMPLES["question.unknown_name"], message: "" }).text).toBe("What is “Roof” (space name)?");
    expect(render({ code: "question.unknown_name", params: { field: "material", raw: "Beton", count: 3, blocking: true }, message: "" }).text).toBe(
      "What is “Beton” (material)?",
    );
    // Review C-16: a placeholder is treated as not relevant meanwhile, and still asked
    expect(render({ code: "question.unknown_name", params: { field: "layer_material", raw: "Default", count: 2, blocking: false, placeholder: true }, message: "" }).text).toBe(
      "“Default” (layer material) looks like a placeholder and is treated as not relevant until you answer. What is it?",
    );
    // Review E-05: a name the seed reads only as a general material (a member's bare "metal") is used meanwhile, and asked
    expect(render({ code: "question.unknown_name", params: { field: "material", raw: "Metal Stud Layer", count: 61, blocking: false, general: true }, message: "" }).text).toBe(
      "“Metal Stud Layer” (material) names only a general material and is measured as that until you answer. Which material is it?",
    );
    // Review E-13: a name only on elements without a measured quantity is asked, and says why it does not block
    expect(render({ code: "question.unknown_name", params: { field: "material", raw: "Juice", count: 8, blocking: false, unmeasured: true }, message: "" }).text).toBe(
      "What is “Juice” (material)? None of its elements has a measured quantity yet, so it does not hold up the BoQ.",
    );
    // WP-A5 A-18: both copies' values, in the order the engine sends them
    expect(render({ code: "question.duplicate_conflict", params: EXAMPLES["question.duplicate_conflict"], message: "" }).text).toBe(
      "IfcWall “CL_W1” is in 2 models under one GlobalId, and the copies differ in type and area: architecture “Foundation”, 24.292 m²; structure “CL_W1”, 45.252 m². Which copy should be measured? Unanswered, the structure copy is used.",
    );
    // WP-D13 D-52: the measured transform, and what an answer does
    expect(render({ code: "question.alignment", params: EXAMPLES["question.alignment"], message: "" }).text).toBe(
      "The architecture model is not where the structure model is: 6 of 6 elements both contain under one GlobalId agree, moving architecture by (-10 m, 0 m, 0 m) puts it on structure. Align them for the checks between models (ownership, overlaps, duplicates, openings, rooms)? The models themselves are not moved. Aligned, an element one model has in the other's place is counted once, so lines can change. Unanswered, they are compared as modelled.",
    );
    expect(render({ code: "question.alignment", message: "", params: { ...EXAMPLES["question.alignment"], method: "mapConversion", dx: 12.5, dy: -3, dz: 0.25, rotation: 90, rotated: true } }).text).toBe(
      "The architecture model is not where the structure model is: by their map conversions (georeferencing), moving architecture by (12.5 m, -3 m, 0.25 m) and turning it 90° about the vertical puts it on structure. Align them for the checks between models (ownership, overlaps, duplicates, openings, rooms)? The models themselves are not moved. Aligned, an element one model has in the other's place is counted once, so lines can change. Unanswered, they are compared as modelled.",
    );
    // QA BUG-065: in an imperial project the engine's display values and unit are read in place of the measured ones
    expect(render({ code: "question.contradiction", message: "", params: {
      count: 1, ifcClass: "IfcWall", typeName: "Basic Wall", quantity: "volume", minDifference: -0.12, maxDifference: -0.12,
      reported: 2.011, geometry: 1.77, source: "Qto_WallBaseQuantities.NetVolume", unit: "m3", used: "reported", unitError: false,
      display: { unit: "yd3", reported: 2.63, geometry: 2.315 },
    } }).text).toBe(
      "1 × IfcWall “Basic Wall”: the file gives the volume as 2.63 yd³; the geometry measures 2.315 yd³ (-12%). Until you answer, the stated value is used (a stated volume usually allows for joins). Which should we use?",
    );
    expect(render({ code: "question.stale_override", message: "", params: { description: "Walls", atEdit: 10, now: 12, edited: 11, unit: "m2", display: { unit: "ft2", atEdit: 107.64, now: 129.17, edited: 118.4 } } }).text).toContain(
      "the engine gave 107.64 ft² when it was edited and gives 129.17 ft² now. The edit (118.4 ft²) still applies.",
    );
    expect(render({ code: "question.alignment", message: "", params: { ...EXAMPLES["question.alignment"], display: { unit: "ft", dx: -32.81, dy: 0, dz: 0, distance: 32.81, residual: 0 } } }).text).toContain(
      "moving architecture by (-32.81 ft, 0 ft, 0 ft) puts it on structure.",
    );
    // QA BUG-037: the question no longer says "Quantities do not change"; with the engine's count it says how many
    // elements are taken differently, and that the lines listed change
    const effect = (affected?: number) => render({ code: "question.alignment", message: "", params: { ...EXAMPLES["question.alignment"], ...(affected === undefined ? {} : { affected }) } }).text;
    expect(effect()).not.toMatch(/do not change/i);
    expect(effect(4)).toContain("The models themselves are not moved. Aligned, 4 elements one model has in the other's place are counted once, not twice: the lines listed change. Unanswered");
    expect(effect(1)).toContain("Aligned, 1 element one model has in the other's place is counted once, not twice: the lines listed change.");
    expect(effect(0)).toContain("Aligned, no element is taken differently; an opening, a room or an embedded element found across the models can still change a line.");
    expect(render({ code: "question.double_claim", params: EXAMPLES["question.double_claim"], message: "" }).text).toBe(
      "2 elements (e.g. IfcSlab “Floor”) are claimed for “slab” by 2 rules (Slabs and Floors): they are counted 2 times. Which rule should measure them?",
    );
    expect(render({ code: "question.missing_data", params: EXAMPLES["question.missing_data"], message: "" }).text).toBe(
      "Rule “Walls” needs a quantity for Wall 1: no area. Enter it in m².",
    );
    expect(render({ code: "item_text_blank", params: EXAMPLES.item_text_blank, message: "" }).text).toBe("[acme] “Walls”: no value for {fire_rating}.");
    expect(render({ code: "implausible", params: EXAMPLES.implausible, message: "" }).text).toBe(
      "11 × IfcSlab “600mm Diameter”: 6.002 m thick but 0.296 m wide. Is it a slab? Check the class before pricing it as one.",
    );
    expect(render({ code: "implausible", params: { check: "slab_name", count: 2, ifcClass: "IfcSlab", typeName: "Pad 2", word: "pad" }, message: "" }).text).toBe(
      "2 × IfcSlab “Pad 2”: the name says “pad”. Is it a slab? Check the class before pricing it as one.",
    );
    expect(render({ code: "unhosted_opening", params: { ...EXAMPLES.unhosted_opening, wall: null }, message: "" }).text).toBe("IfcWindow “Window 1” fills no opening: no wall is reduced by it.");
    expect(render({ code: "question.contradiction_external", params: { count: 1, ifcClass: "IfcWindow", typeName: "W1", says: "external", isExternal: false, against: "host" }, message: "" }).text).toBe(
      "1 × IfcWindow “W1”: its wall says external, but IsExternal is false. Until you answer, its own IsExternal decides. Which is right? It changes the item number, not a quantity.",
    );
    expect(render({ code: "question.unmatched", params: { count: 86, ifcClass: "IfcBuildingElementProxy", name: null }, message: "" }).text).toBe(
      "86 × IfcBuildingElementProxy without a type not measured by any BoQ item. Choose an item, or exclude them.",
    );
    expect(render({ code: "unhosted_opening", params: { scope: "model", count: 464, model: "S10.ifc", ifcClass: null, name: null, wall: null }, message: "" }).text).toBe(
      "464 doors and windows in “S10.ifc” fill no opening: the model has no openings, so no wall is reduced by them.",
    );
  });

  it("writes the calculation log in the user's language (review D-08)", () => {
    const log = (code: string, params: Record<string, unknown> = LOG_EXAMPLES[code]!) => render({ code, params, message: "FALLBACK" }).text;
    expect(log("log.parse.model")).toBe("Duplex_A.ifc: IFC2X3, Autodesk Revit 2011, 286 elements, 43 openings, 21 spaces (discipline guess: architecture)");
    expect(log("log.parse.model", { ...LOG_EXAMPLES["log.parse.model"], authoringApp: null, elements: 1, discipline: "structure" })).toBe(
      "Duplex_A.ifc: IFC2X3, unknown tool, 1 element, 43 openings, 21 spaces (discipline guess: architecture, run as structure)",
    );
    expect(log("log.parse.verification")).toBe("Verification: volume_mismatch ×3, open_mesh ×1");
    expect(log("log.names.dictionaries")).toBe("Dictionaries: global-materials (global), acme (company); 2 name answers from decisions");
    expect(log("log.names.dictionaries", { ...LOG_EXAMPLES["log.names.dictionaries"], decisions: 0 })).toBe("Dictionaries: global-materials (global), acme (company)");
    expect(log("log.names.resolved")).toBe("material “Concrete C30/37” → concrete (starts-with match, global layer, dictionary global-materials, entry concrete) ×12");
    expect(log("log.match.rule_set")).toBe("Rule set “Duplex” (base → duplex): 14 item rules, 3 derived, 1 manual");
    expect(log("log.summary.result")).toBe("42 lines (3 flagged), 5 open questions (1 blocking) → needs input");
    expect(log("log.federation.models")).toBe("Federation: arch.ifc as architecture (286 elements); str.ifc as structure (1 element)");
    expect(log("log.federation.model_report")).toBe(
      "arch.ifc (architecture): 250 of 286 elements taken, 30 left to other models, 1 duplicate GlobalId, 5 excluded by scope",
    );
    expect(log("log.federation.embedded_failed")).toBe(
      "2 element pairs of different models could not be intersected (open or broken meshes), so nothing is deducted for them: 0NWseyvsH7_gBW225aGtuD / 1hQ9$Kq0D0kRmR4bEKmD5g, 3cUkl32yn9qRSPvBJVyWYp / 2O2Fr$t4X7Zf8NOew3FK80",
    );
    expect(log("log.quantity.element")).toBe("Wall 1 [Brick]: net area 11 m² x thickness 0.1 m → 1.1 m³");
    expect(log("log.quantity.element", { ...LOG_EXAMPLES["log.quantity.element"], part: null, quantity: null })).toBe("Wall 1: net area 11 m² x thickness 0.1 m → missing");
    expect(log("log.quantity.line", { ...LOG_EXAMPLES["log.quantity.line"], quantity: null })).toBe("Line “Brick walls”: no quantity (flagged) from 12 elements");
    expect(log("log.measure.volume_conflict")).toBe("Wall 1: geometry volume 4.4 m³ vs reported 5 m³ (-12.0%). Using reported (join-aware).");
    expect(log("log.measure.adopted")).toBe("Wall 1: volume 4.587 m³ from PSet_Revit_Dimensions.Volume; net area = (11 + 11) / 2 = 11 m²");
    expect(log("log.decision.line_override")).toBe("Walls: quantity edited: 12.5 → 13 (Site measure)");
    expect(log("log.decision.line_override", { description: "Walls", fields: ["description", "codes"], engineDescription: "Wall" })).toBe("Walls: edited description and codes");
    // A log entry repeating a warning's or a question's text says the same as it
    expect(log("log.measure.plausibility")).toBe(render({ code: "implausible", params: EXAMPLES.implausible, message: "" }).text);
    expect(log("log.match.double_count")).toBe(render({ code: "double_count", params: EXAMPLES.double_count, message: "" }).text);
    expect(log("log.federation.overlap")).toBe(render({ code: "question.overlap", params: EXAMPLES["question.overlap"], message: "" }).text);
    expect(log("log.federation.alignment")).toBe(render({ code: "question.alignment", params: EXAMPLES["question.alignment"], message: "" }).text);
    expect(log("log.decision.alignment")).toBe("architecture is compared with structure aligned, moving architecture by (-10 m, 0 m, 0 m) (answer); the model itself is not moved");
    expect(log("log.decision.alignment", { ...EXAMPLES["question.alignment"], aligned: false })).toBe("architecture is compared with structure as modelled (answer)");
    expect(log("log.federation.alignment_checked", { ...LOG_EXAMPLES["log.federation.alignment_checked"], method: "mapConversion", follows: true })).toBe(
      "mep and architecture share coordinates (the same map conversion); mep is compared with architecture’s alignment",
    );
  });

  it("writes the log entries that once kept the engine's English (review E-15)", () => {
    const log = (code: string, params: Record<string, unknown> = LOG_EXAMPLES[code]!) => render({ code, params, message: "FALLBACK" }).text;
    expect(log("log.invariants.violation")).toBe("Invariant: line “Brick walls” is 24.6 m³, but its elements add up to 24.5 m³");
    expect(log("log.federation.missing_owner")).toBe("3 IfcColumn taken from arch.ifc (architecture): structure owns them, but its model has nothing in their place.");
    expect(log("log.federation.duplicate_conflict")).toBe(render({ code: "question.duplicate_conflict", params: EXAMPLES["question.duplicate_conflict"], message: "" }).text);
    expect(log("log.federation.room_contact")).toBe("Wall 1 (arch.ifc): Kitchen on side a 11.2 m²");
    // structured inputs, written by the helper the app passes (the line detail's words); without it, the English parts
    const input = { field: "net_area", value: 11, basis: "mesh" };
    const withInputs = { ...LOG_EXAMPLES["log.quantity.element"], inputs: [input] };
    const helped = renderEngineMessage(t as never, format as never, { code: "log.quantity.element", params: withInputs, message: "" }, undefined, {
      input: (i) => `${String(i.field)} = ${String(i.value)}`,
    });
    expect(helped.text).toBe("Wall 1 [Brick]: net_area = 11 → 1.1 m³");
    expect(render({ code: "log.quantity.element", params: withInputs, message: "" }).text).toBe("Wall 1 [Brick]: net area 11 m² x thickness 0.1 m → 1.1 m³");
  });

  it("writes a Serbian log in Serbian (review E-15)", () => {
    const srT = createTranslator({ locale: "sr", messages: { engine: srEngine }, namespace: "engine", onError: () => {} });
    const sr = (code: string) => renderEngineMessage(srT as never, createFormatter({ locale: "sr" }) as never, { code, params: LOG_EXAMPLES[code]!, message: "FALLBACK" });
    for (const code of ["log.invariants.violation", "log.federation.missing_owner", "log.federation.room_contact"]) {
      expect(sr(code).source, code).toBe("key");
      expect(sr(code).text, code).not.toMatch(/FALLBACK|taken from|owns them/);
    }
    expect(sr("log.invariants.violation").text).toContain("24,6");
  });

  it("writes numbers in the firm's number format, not the reader's locale (review G-011)", () => {
    const firm = boqFormatter("sr-Latn", { numberFormat: { decimal: ".", thousands: "," } });
    const firmT = engineTranslator("sr-Latn", { engine: srEngine }, firm.number, "UTC");
    const intl = createFormatter({ locale: "sr-Latn" });
    const m = renderEngineMessage(firmT, { number: firm.number, list: (v) => intl.list(v) }, {
      code: "log.measure.volume_conflict", params: { name: "Zid 1", geometry: 0.057, reported: 0.055, difference: 0.047 }, message: "FALLBACK",
    });
    expect(m.source).toBe("key");
    expect(m.text).toContain("0.057 m³");
    expect(m.text).not.toContain("0,057");
  });

  it("keeps the engine's English for a log entry whose params don't carry the message", () => {
    for (const [code, params] of Object.entries(LOGS_ON_FALLBACK)) expect(render({ code, params, message: "FALLBACK" }).source, code).toBe("fallback");
    // a unit edit names the new unit, which the params don't carry
    expect(render({ code: "log.decision.line_override", message: "Walls: quantity edited: 5 m2 → 6 m3 (fix)", params: {
      description: "Walls", fields: ["quantity", "unit"], engineQuantity: 5, quantity: 6, engineUnit: "m2", reason: "fix",
    } })).toEqual({ text: "Walls: quantity edited: 5 m² → 6 m³ (fix)", source: "fallback" });
    // a plausibility warning the catalogue doesn't know yet
    expect(render({ code: "log.measure.plausibility", params: { warning: "not_yet_known" }, message: "Newer engine" }).source).toBe("fallback");
  });

  it("falls back to the engine's English without a code, for an unknown code, and when a param is missing", () => {
    expect(render({ message: "Old run" })).toEqual({ text: "Old run", source: "fallback" });
    expect(render({ code: "question.not_yet_known", params: {}, message: "Newer engine" })).toEqual({ text: "Newer engine", source: "fallback" });
    expect(render({ code: "log.parse.model", params: { fileName: "a.ifc" }, message: "a.ifc: IFC2X3" })).toEqual({ text: "a.ifc: IFC2X3", source: "fallback" });
    expect(render({ code: "question.unmatched", params: { count: 2 }, message: "2 x IfcBeam" })).toEqual({ text: "2 x IfcBeam", source: "fallback" });
  });
});

describe("BUG-076: an edit whose line is gone names the line by its description, not its key", () => {
  it("writes the description the engine gives", () => {
    const m = render({ code: "question.orphan_override", params: { lineKey: "walls | Foundation", description: "Wall, Foundation - Concrete" }, message: "x" });
    expect(m).toEqual({ source: "key", text: "The edit for “Wall, Foundation - Concrete” has no matching line in this run." });
    expect(m.text).not.toContain("walls | Foundation");
  });
  it("a run stored before the description was written still has its text, with the key", () => {
    expect(render({ code: "question.orphan_override", params: { lineKey: "walls | Foundation" }, message: "x" })).toEqual({ source: "key", text: "The edit for “walls | Foundation” has no matching line in this run." });
  });
});

describe("TF-052: an edit to a code that isn't in the code list", () => {
  it("says the edit is not applied", () => {
    const shown = render({ code: "unknown_code", params: { system: "ACME cost codes", description: "Walls", code: "D.02", edit: true }, message: "FALLBACK" });
    expect(shown.source).toBe("key");
    expect(shown.text).toBe("[ACME cost codes] The edit moving “Walls” to the code “D.02” is not applied: the code is not in the code list.");
  });
});

describe("TF-110: a message names the classification, not its id", () => {
  it("replaces params.system by the classification's name when the run has it", async () => {
    const { withSystemName } = await import("./engine-message");
    const m = { code: "item_text_blank", params: { system: "s3a-trades", lineKey: "k", description: "Roof", blank: "fire_rating" }, message: "x" };
    expect(render(withSystemName(m, new Map([["s3a-trades", "Trades with item texts"]]))).text).toBe("[Trades with item texts] “Roof”: no value for {fire_rating}.");
    expect(withSystemName(m, new Map())).toBe(m);
  });
});

/** Review C-11 (UX-031): units in engine text read as in the sheet, m² not m2. */
describe("labelUnits", () => {
  it("writes the unit symbols of a measure log entry with superscripts", () => {
    expect(labelUnits("Wall 1: volume 4.587 m3 from PSet_Revit_Dimensions.Volume; net area = (11 + 11) / 2 = 11 m2; density 2400 kg/m3")).toBe(
      "Wall 1: volume 4.587 m³ from PSet_Revit_Dimensions.Volume; net area = (11 + 11) / 2 = 11 m²; density 2400 kg/m³",
    );
    expect(labelUnits("[area] area (main) = 11 -> 11 m2; 3 ft2, 2 yd3")).toBe("[area] area (main) = 11 -> 11 m²; 3 ft², 2 yd³");
  });

  it("leaves names and GlobalIds alone", () => {
    for (const text of ["Room m2b", "2O2Fr$t4X7Zf8NOew3FK80", "Pset_m3.Volume", "Level m22"]) expect(labelUnits(text)).toBe(text);
  });

  it("applies to the engine's English fallback and to catalogue texts", () => {
    expect(render({ code: "log.not_in_catalogue", message: "slab 12 m2 -> 3 m3" }).text).toBe("slab 12 m² -> 3 m³");
  });
});
