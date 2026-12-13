import { describe, expect, it } from "vitest";
import { elementKindName, readableClass, withElementKinds } from "./element-kind";

describe("element kinds in words (plan F9)", () => {
  it("splits an IFC class as the engine's LABEL does", () => {
    expect(readableClass("IfcBuildingElementProxy")).toBe("Building element proxy");
    expect(readableClass("IfcPipeSegment")).toBe("Pipe segment");
    expect(readableClass("IfcWall")).toBe("Wall");
    expect(readableClass("WATER_HEATER")).toBe("Water heater");
  });

  it("prefers the catalogue's friendly name", () => {
    const known = (c: string) => ({ IfcSlab: "Slabs and floors" } as Record<string, string>)[c];
    expect(elementKindName("IfcSlab", known)).toBe("Slabs and floors");
    expect(elementKindName("IfcTendon", known)).toBe("Tendon");
    expect(elementKindName("IfcTendon")).toBe("Tendon");
  });

  it("names the kind in a question's params and in its English fallback", () => {
    const name = (c: string) => (c === "IfcSlab" ? "Slabs and floors" : readableClass(c));
    const m = withElementKinds(
      { code: "question.duplicate_conflict", params: { ifcClass: "IfcSlab", copies: [{ model: "A", ifcClass: "IfcBuildingElementProxy" }] }, message: "2 x IfcSlab 'Floor' (IfcBuildingElementProxy)" },
      name,
    );
    expect(m.params).toEqual({ ifcClass: "Slabs and floors", copies: [{ model: "A", ifcClass: "Building element proxy" }] });
    expect(m.message).toBe("2 x Slabs and floors 'Floor' (Building element proxy)");
    expect(withElementKinds({ message: "no class" }, name)).toEqual({ message: "no class", params: undefined });
  });
});
