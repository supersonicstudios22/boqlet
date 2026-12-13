import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { insertPill, parseExpr, parseTemplate, setSkipEmpty, withRaw, writePill, writeTemplate, type Pill } from "./template";

const PRESETS = path.resolve(__dirname, "..", "..", "..", "..", "..", "..", "presets", "rules");

/** Every line text of the shipped rule sets. */
function descriptions(): string[] {
  const out: string[] = [];
  for (const file of ["as-modelled.json", "standard-style-example.json"]) {
    const doc = JSON.parse(readFileSync(path.join(PRESETS, file), "utf8")) as Record<string, { description?: unknown }[] | undefined>;
    for (const key of ["items", "derived", "manual"]) for (const e of doc[key] ?? []) if (typeof e.description === "string") out.push(e.description);
  }
  return out;
}

const pill = (p: Partial<Pill>): Pill => withRaw({ kind: "pill", value: { kind: "field", path: "type_name" }, sep: "", ...p });

describe("line text templates as words and pills", () => {
  it("reads As modelled's door text (the IF(x = NULL, \"\", sep + x) form and the storey switch)", () => {
    const raw = 'Door{expr: IF(family_name = NULL, "", " " + family_name)}{expr: IF(type_name = NULL, "", ", " + type_name)}{expr: IF(p.lines_by_storey, ", " + storey, "")}';
    const pieces = parseTemplate(raw);
    expect(pieces.map((p) => p.kind)).toEqual(["text", "pill", "pill", "pill"]);
    expect(pieces[1]).toMatchObject({ value: { kind: "field", path: "family_name" }, sep: " ", skipEmpty: true });
    expect(pieces[2]).toMatchObject({ value: { path: "type_name" }, sep: ", ", skipEmpty: true });
    expect(pieces[3]).toMatchObject({ value: { path: "storey" }, sep: ", ", when: "lines_by_storey" });
    expect(writeTemplate(pieces)).toBe(raw);
  });

  it("reads plain blanks, mm, answers and element kind labels", () => {
    expect(parseTemplate("Wall, {type_name}, {thickness*1000} mm")).toEqual([
      { kind: "text", text: "Wall, " },
      { kind: "pill", value: { kind: "field", path: "type_name" }, sep: "", raw: "{type_name}" },
      { kind: "text", text: ", " },
      { kind: "pill", value: { kind: "field", path: "thickness", mm: true }, sep: "", raw: "{thickness*1000}" },
      { kind: "text", text: " mm" },
    ]);
    expect(parseExpr("p.blinding_thickness*1000")).toMatchObject({ value: { path: "p.blinding_thickness", mm: true } });
    expect(parseExpr("LABEL(ifc_class)")).toMatchObject({ value: { path: "ifc_class", label: true } });
    expect(parseExpr('IF(p.finishes_by_type AND type_name != NULL, ", " + type_name, "")')).toMatchObject({ when: "finishes_by_type", skipEmpty: true, sep: ", " });
  });

  it("reads DEC-415's 'when the type has no name of yours' wrapping", () => {
    const [p] = parseTemplate('{expr: IF(element_type = NULL, IF(type_name = NULL, "", ", " + type_name), "")}');
    expect(p).toMatchObject({ kind: "pill", noOwnName: true, skipEmpty: true, value: { path: "type_name" }, sep: ", " });
    const [lit] = parseTemplate('{expr: IF(element_type = NULL, "Door", "")}');
    expect(lit).toMatchObject({ kind: "pill", noOwnName: true, value: { kind: "literal", text: "Door" } });
    expect(writePill(lit as Pill)).toBe('{expr: IF(element_type = NULL, "Door", "")}');
  });

  it("keeps anything else as a formula piece, exactly as stored", () => {
    const raw = '{expr: COALESCE(space_type, type_name, name)}{expr: IF(p.roof_breakdown = "layer", ", layer " + material, "")}{quantity*2}';
    const pieces = parseTemplate(raw);
    expect(pieces.map((p) => p.kind)).toEqual(["formula", "formula", "formula"]);
    expect(pieces[0]).toMatchObject({ expr: "COALESCE(space_type, type_name, name)" });
    expect(writeTemplate(pieces)).toBe(raw);
  });

  it("writes every pill back to a form it reads again the same way", () => {
    for (const text of descriptions())
      for (const piece of parseTemplate(text)) {
        if (piece.kind !== "pill") continue;
        const { raw: _raw, ...rest } = piece;
        void _raw;
        const again = parseTemplate(writePill(rest))[0];
        expect(again).toEqual({ ...rest, raw: writePill(rest) });
      }
  });

  it("round-trips every shipped line text", () => {
    const all = descriptions();
    expect(all.length).toBeGreaterThan(20);
    for (const text of all) expect(writeTemplate(parseTemplate(text))).toBe(text);
  });

  it("moves the separator into the pill for 'skip when empty', and back out", () => {
    const pieces = parseTemplate("Door, {type_name} here");
    const on = setSkipEmpty(pieces, 1, true);
    expect(writeTemplate(on)).toBe('Door{expr: IF(type_name = NULL, "", ", " + type_name)} here');
    const off = setSkipEmpty(on, 1, false);
    expect(writeTemplate(off)).toBe("Door, {type_name} here");
    // a pill under a question keeps its separator
    const storey = parseTemplate('Wall{expr: IF(p.lines_by_storey, ", " + storey, "")}');
    expect(writeTemplate(setSkipEmpty(storey, 1, true))).toBe('Wall{expr: IF(p.lines_by_storey AND storey != NULL, ", " + storey, "")}');
    expect(writeTemplate(setSkipEmpty(setSkipEmpty(storey, 1, true), 1, false))).toBe('Wall{expr: IF(p.lines_by_storey, ", " + storey, "")}');
  });

  it("inserts a pill at the caret or at the end", () => {
    const pieces = parseTemplate("Door T2");
    expect(writeTemplate(insertPill(pieces, { kind: "field", path: "storey" }, { index: 0, caret: 5 }))).toBe("Door {storey}T2");
    expect(writeTemplate(insertPill(pieces, { kind: "field", path: "element_type" }))).toBe("Door T2, {element_type}");
    expect(writeTemplate(insertPill([], { kind: "field", path: "ifc_class", label: true }))).toBe("{expr: LABEL(ifc_class)}");
  });

  it("quotes separators with quotes in them", () => {
    expect(pill({ sep: ' "', skipEmpty: true }).raw).toBe('{expr: IF(type_name = NULL, "", " \\"" + type_name)}');
    expect(parseTemplate(pill({ sep: ' "', skipEmpty: true }).raw)[0]).toMatchObject({ sep: ' "' });
  });
});
