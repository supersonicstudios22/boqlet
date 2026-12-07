import { describe, expect, it } from "vitest";
import type { Selector } from "@ifc-boq/types";
import { composeMatch, decomposeMatch } from "./story";

// QA BUG-127 (D316): "exactly these classes" belongs to the class selector; editing the kinds or the conditions
// of a rule dropped it, so a stored "Unknown objects" rule took every subtype again.
describe("decomposeMatch / composeMatch", () => {
  const round = (s: Selector, edit: (c: string[], e: Selector[]) => [string[], Selector[]] = (c, e) => [c, e]) => {
    const { classes, extra, exact } = decomposeMatch(s);
    return composeMatch(...edit(classes, extra), exact);
  };
  it("keeps `exact` through an edit of the kinds", () => {
    const stored: Selector = { ifcClass: ["IfcBuildingElementProxy", "IfcBuiltElement"], exact: true };
    expect(round(stored)).toEqual(stored);
    expect(round(stored, (c, e) => [c.slice(0, 1), e])).toEqual({ ifcClass: "IfcBuildingElementProxy", exact: true });
  });
  it("keeps `exact` when a condition is added beside the kinds", () => {
    const cond: Selector = { field: "material", op: "under", value: "concrete" };
    expect(round({ ifcClass: "IfcBuiltElement", exact: true }, (c, e) => [c, [...e, cond]])).toEqual({ all: [{ ifcClass: "IfcBuiltElement", exact: true }, cond] });
    expect(round({ all: [{ ifcClass: "IfcBuiltElement", exact: true }, cond] })).toEqual({ all: [{ ifcClass: "IfcBuiltElement", exact: true }, cond] });
  });
  it("a selector without it stays without it, and it can be set", () => {
    expect(round({ ifcClass: ["IfcWall", "IfcSlab"] })).toEqual({ ifcClass: ["IfcWall", "IfcSlab"] });
    expect(decomposeMatch({ ifcClass: "IfcWall" }).exact).toBe(false);
    expect(composeMatch(["IfcWall"], [], true)).toEqual({ ifcClass: "IfcWall", exact: true });
  });
});
