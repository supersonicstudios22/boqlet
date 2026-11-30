import { describe, expect, it } from "vitest";
import { structuredDiff } from "./structured-diff";

describe("structuredDiff (review D-35)", () => {
  it("lists a rule set's rules and slots added, changed and removed, and its other settings", () => {
    const older = {
      schemaVersion: "1.0",
      version: "1.0.0",
      name: "Office rules",
      params: { wall_height: { value: 3, label: "Wall height" }, waste: { value: 0.05 } },
      items: [
        { id: "walls", name: "Walls", match: { ifcClass: "IfcWall" }, quantity: { kind: "area" } },
        { id: "doors", name: "Doors", match: { ifcClass: "IfcDoor" }, quantity: { kind: "count" } },
        { id: "slabs", name: "Slabs", match: { ifcClass: "IfcSlab" }, quantity: { kind: "volume" } },
      ],
      scope: { exclude: [] },
    };
    const newer = {
      ...older,
      version: "1.1.0",
      name: "Office rules 2",
      params: { wall_height: { value: 3.2, label: "Wall height" }, waste: { value: 0.05 }, rounding: { value: 0.01 } },
      items: [
        { id: "walls", name: "Walls", match: { ifcClass: "IfcWall" }, quantity: { kind: "area", surface: "main" } },
        { id: "slabs", name: "Slabs", match: { ifcClass: "IfcSlab" }, quantity: { kind: "volume" } },
        { id: "windows", name: "Windows", match: { ifcClass: "IfcWindow" }, quantity: { kind: "count" } },
      ],
    };
    const diff = structuredDiff(older, newer);
    expect(diff.settings).toEqual(["name"]);
    expect(diff.sections).toEqual([
      {
        key: "items",
        unchanged: 1,
        entries: [
          { id: "windows", label: "Windows", change: "added" },
          { id: "walls", label: "Walls", change: "changed", fields: ["quantity"] },
          { id: "doors", label: "Doors", change: "removed" },
        ],
      },
      {
        key: "params",
        unchanged: 1,
        entries: [
          { id: "rounding", label: undefined, change: "added" },
          { id: "wall_height", label: "Wall height", change: "changed", fields: ["value"] },
        ],
      },
    ]);
  });

  it("matches codes by their code and dictionary entries by id; key order doesn't count as a change", () => {
    const older = { codes: [{ code: "D.01", title: "External walls" }, { code: "D.02", title: "Internal walls" }], entries: [{ id: "e1", match: { equals: "C30" }, term: "concrete" }] };
    const newer = { codes: [{ title: "External walls", code: "D.01" }, { code: "D.02", title: "Partitions" }], entries: [{ term: "concrete", match: { equals: "C30" }, id: "e1" }] };
    const diff = structuredDiff(older, newer);
    expect(diff.settings).toEqual([]);
    expect(diff.sections).toEqual([
      { key: "codes", unchanged: 1, entries: [{ id: "D.02", label: "Partitions", change: "changed", fields: ["title"] }] },
      { key: "entries", unchanged: 1, entries: [] },
    ]);
  });

  it("looks into a classification's code list and map", () => {
    const older = { codeList: { id: "acme", name: "Acme", codes: [{ code: "A", title: "Walls" }] }, map: { id: "acme-map", rules: [{ id: "r1", match: { ruleId: "walls" }, code: "A" }] } };
    const newer = { codeList: { id: "acme", name: "Acme codes", codes: [{ code: "A", title: "Walls" }, { code: "B", title: "Floors" }] }, map: { id: "acme-map", rules: [{ id: "r1", match: { ruleId: "walls" }, code: "A" }] } };
    const diff = structuredDiff(older, newer);
    expect(diff.settings).toEqual(["codeList.name"]);
    expect(diff.sections).toEqual([{ key: "codeList.codes", unchanged: 1, entries: [{ id: "B", label: "Floors", change: "added" }] }]);
  });

  it("treats a list without ids as one setting", () => {
    const diff = structuredDiff({ levels: ["Group", "Element"] }, { levels: ["Group", "Element", "Item"] });
    expect(diff).toEqual({ sections: [], settings: ["levels"] });
  });
});
