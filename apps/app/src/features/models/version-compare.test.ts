import { describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { compareSummaries } from "./version-compare";

const summary = (over: Partial<Schemas["ModelSummary"]>): Schemas["ModelSummary"] => ({ ifcSchema: "IFC4", elementCount: 0, byClass: {}, checks: {}, ...over });

describe("compareSummaries (review D-32)", () => {
  it("lists the totals, and only the classes and checks that changed, largest change first", () => {
    const from = summary({ elementCount: 100, openingCount: 10, storeys: [{ name: "L0" }], byClass: { IfcWall: 20, IfcDoor: 5, IfcSlab: 4 }, checks: { missing_qto: 3, no_material: 1 } });
    const to = summary({ elementCount: 103, openingCount: 11, storeys: [{ name: "L0" }, { name: "L1" }], byClass: { IfcWall: 19, IfcDoor: 5, IfcWindow: 4 }, checks: { missing_qto: 3 } });
    const result = compareSummaries(from, to);
    expect(result.totals).toEqual([
      { key: "elements", from: 100, to: 103 },
      { key: "openings", from: 10, to: 11 },
      { key: "spaces", from: 0, to: 0 },
      { key: "storeys", from: 1, to: 2 },
    ]);
    expect(result.classes).toEqual([
      { key: "IfcSlab", from: 4, to: 0 },
      { key: "IfcWindow", from: 0, to: 4 },
      { key: "IfcWall", from: 20, to: 19 },
    ]);
    expect(result.classesUnchanged).toBe(1);
    expect(result.checks).toEqual([{ key: "no_material", from: 1, to: 0 }]);
    expect(result.checksUnchanged).toBe(1);
  });

  it("finds nothing between identical summaries", () => {
    const s = summary({ elementCount: 5, byClass: { IfcWall: 5 }, checks: {} });
    const result = compareSummaries(s, s);
    expect(result.classes).toEqual([]);
    expect(result.checks).toEqual([]);
    expect(result.classesUnchanged).toBe(1);
  });
});
