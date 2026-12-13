import { describe, expect, it } from "vitest";
import { kindMeaning, meaningFirst, mergedLineKey, printsMeaning, readsTypeName, storeySuffix, templateFields, textOrigin } from "./line-origin";

/** As modelled's Doors line text (presets/rules/as-modelled.json). */
const DOORS = 'Door{expr: IF(family_name = NULL, "", " " + family_name)}{expr: IF(type_name = NULL, "", ", " + type_name)}{expr: IF(p.lines_by_storey, ", " + storey, "")}';

describe("meaningFirst (DEC-415)", () => {
  it("wraps every piece but the trailing storey and prints the meaning first", () => {
    expect(meaningFirst(DOORS)).toBe(
      '{expr: IF(element_type = NULL, "", element_type)}' +
        '{expr: IF(element_type = NULL, "Door", "")}' +
        '{expr: IF(element_type = NULL, IF(family_name = NULL, "", " " + family_name), "")}' +
        '{expr: IF(element_type = NULL, IF(type_name = NULL, "", ", " + type_name), "")}' +
        '{expr: IF(p.lines_by_storey, ", " + storey, "")}',
    );
  });

  it("is done once: a text in this form is returned as it is", () => {
    const once = meaningFirst(DOORS)!;
    expect(printsMeaning(once)).toBe(true);
    expect(meaningFirst(once)).toBe(once);
  });

  it("writes a plain blank as its name, quotes literals, and keeps the literal before a plain storey", () => {
    expect(meaningFirst('Wall "x" {type_name}, {storey}')).toBe(
      '{expr: IF(element_type = NULL, "", element_type)}{expr: IF(element_type = NULL, "Wall \\"x\\" ", "")}{expr: IF(element_type = NULL, type_name, "")}, {storey}',
    );
  });

  it("wraps a storey that is not last", () => {
    expect(meaningFirst("{storey} {type_name}")).toBe('{expr: IF(element_type = NULL, "", element_type)}{expr: IF(element_type = NULL, storey, "")}{expr: IF(element_type = NULL, " ", "")}{expr: IF(element_type = NULL, type_name, "")}');
  });

  it("refuses literal text with a stray brace", () => {
    expect(meaningFirst("Door } {type_name}")).toBeNull();
  });
});

describe("mergedLineKey", () => {
  it("wraps the name parts and adds element_type, once", () => {
    const merged = mergedLineKey(["family_name", "type_name", "is_external", 'IF(p.lines_by_storey, storey, "")']);
    expect(merged).toEqual(['IF(element_type = NULL, family_name, "")', 'IF(element_type = NULL, type_name, "")', "is_external", 'IF(p.lines_by_storey, storey, "")', "element_type"]);
    expect(mergedLineKey(merged)).toEqual(merged);
  });
});

describe("text origin and fields", () => {
  const line = { ruleKind: "item" as const, codes: { firm: { system: "firm", code: "30.1", title: "Doors", path: [], source: "map" as const, text: "Internal door" } } };
  it("follows the sheet's order: edit, item text, line text", () => {
    expect(textOrigin({ ...line, edit: { fields: ["description"] } }, "firm")).toBe("edited");
    expect(textOrigin(line, "firm")).toBe("itemText");
    expect(textOrigin(line, null)).toBe("rule");
    expect(textOrigin({ ruleKind: "manual", codes: {} }, null)).toBe("manual");
  });

  it("reads the fields of a template's blanks, without answers or strings", () => {
    expect(templateFields(DOORS)).toEqual(["family_name", "type_name", "storey"]);
    expect(readsTypeName(DOORS)).toBe(true);
    expect(readsTypeName("Floor finish, {expr: COALESCE(space_type, name)}")).toBe(false);
  });

  it("the storey a text ends with", () => {
    expect(storeySuffix("Door 2, Door CI30 double, Level 1", "Level 1")).toBe(", Level 1");
    expect(storeySuffix("Door 2, Door CI30 double", "Level 1")).toBe("");
  });

  it("the element kind's meaning, when one is defined", () => {
    const terms = new Map([["wall", { category: "element_type" }], ["door", { category: "element_type" }]]);
    expect(kindMeaning("IfcDoor", terms)).toBe("door");
    expect(kindMeaning("IfcWallStandardCase", terms)).toBe("wall");
    expect(kindMeaning("IfcWindow", terms)).toBeUndefined();
  });
});
