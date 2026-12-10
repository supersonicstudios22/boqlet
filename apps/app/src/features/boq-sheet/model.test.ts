import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { RunLine } from "@/api/hooks/sheet";
import { buildRows, codeSystemOf, compareLines, countsBySource, GROUP_RULE, GROUP_STOREY, groupPath, MANUAL_LINES, nextSort, SEVERAL_STOREYS, displayUnit, facets, filterLines, linesInGroup, shown, shownGroup, shownInOtherUnit, shownSource, stepDecisions, storeysOf, subtotal, topGroups, UNCLASSIFIED, type GroupRow } from "./model";

let n = 0;
function line(path: [string, string][] | null, fields: Partial<RunLine> = {}): RunLine {
  const i = n++;
  return {
    key: `l${i}`,
    ruleId: "r",
    ruleKind: "item",
    description: `Line ${i}`,
    unit: "m2",
    quantity: 10,
    source: "measured",
    keys: {},
    trace: { formula: "net_area", params: {}, elements: [] },
    codes: path ? { acme: { system: "acme", code: path[path.length - 1]![0], title: path[path.length - 1]![1], path: path.map(([code, title]) => ({ code, title })), source: "map" } } : {},
    tags: [],
    notes: [],
    sortIndex: i,
    ...fields,
  } as RunLine;
}

const lines = [
  line([["2", "Superstructure"], ["2.5", "External walls"]]),
  line([["10", "Finishes"]], { unit: "m2", quantity: 5 }),
  line(null, { description: "Unmapped thing" }),
  line([["2", "Superstructure"], ["2.1", "Frame"]], { unit: "m3", quantity: 3, source: "derived" }),
  line([["2", "Superstructure"], ["2.5", "External walls"]], { quantity: 2.5, location: { storey: "Level 1" } }),
];

describe("buildRows (F06 §1, §3)", () => {
  it("nests groups by code path in code order, with Unclassified last, and keeps every line", () => {
    const rows = buildRows(lines, "acme");
    const groups = rows.filter((r): r is GroupRow => r.kind === "group");
    expect(groups.map((g) => [g.id, g.depth])).toEqual([
      ["2", 0],
      ["2/2.1", 1],
      ["2/2.5", 1],
      ["10", 0],
      [UNCLASSIFIED, 0],
    ]);
    expect(rows.filter((r) => r.kind === "line")).toHaveLength(lines.length);
  });

  it("subtotals: line count always, the sum only when the unit is shared", () => {
    const groups = buildRows(lines, "acme").filter((r): r is GroupRow => r.kind === "group");
    const top = groups.find((g) => g.id === "2")!;
    expect(top).toMatchObject({ lineCount: 3, unit: null, quantity: null });
    expect(groups.find((g) => g.id === "2/2.5")).toMatchObject({ lineCount: 2, unit: "m2", quantity: 12.5 });
  });

  it("a group whose lines are all to confirm has no sum", () => {
    const flagged = [line([["9", "Preliminaries"]], { unit: "item", quantity: null, source: "flagged" })];
    expect(buildRows(flagged, "acme")[0]).toMatchObject({ lineCount: 1, unit: "item", quantity: null });
  });

  it("collapsing a group hides its lines and subgroups, not the group", () => {
    const rows = buildRows(lines, "acme", new Set(["2"]));
    expect(rows.map((r) => r.id).slice(0, 2)).toEqual(["2", "10"]);
  });

  it("without a system the lines are flat in engine order", () => {
    expect(buildRows(lines, null).map((r) => r.id)).toEqual(lines.map((l) => l.key));
  });
});

describe("subtotal (BR-63)", () => {
  type Vector = { name: string; lines: { unit: string; quantity: number | null; excluded?: boolean }[]; expected: { count: number; unit: string | null; quantity: number | null } };
  const { vectors } = JSON.parse(readFileSync(path.resolve(__dirname, "../../../../../fixtures/subtotals.json"), "utf8")) as { vectors: Vector[] };

  it.each(vectors.map((v) => [v.name, v] as const))("%s (shared vectors, also run by Java and the Excel writer)", (_, v) => {
    const got = subtotal(v.lines);
    expect({ count: got.count, unit: got.unit }).toEqual({ count: v.expected.count, unit: v.expected.unit });
    if (v.expected.quantity === null) expect(got.quantity).toBeNull();
    else expect(got.quantity).toBeCloseTo(v.expected.quantity, 9);
  });

  it("a group row shows the same subtotal", () => {
    for (const v of vectors) {
      const rows = buildRows(v.lines.map((l) => line([["1", "Group"]], l)), "acme");
      expect(rows[0]).toMatchObject({ kind: "group", lineCount: v.expected.count, unit: v.expected.unit });
      expect((rows[0] as GroupRow).quantity === null).toBe(v.expected.quantity === null);
    }
  });
});

describe("shown values (review D-09)", () => {
  it("a line shows the engine's display values when it has them, else its own", () => {
    expect(shown({ unit: "m2", quantity: 10, display: { unit: "ft2", quantity: 107.64 } })).toEqual({ unit: "ft2", quantity: 107.64 });
    expect(shown({ unit: "m2", quantity: null, display: { unit: "ft2", quantity: null } })).toEqual({ unit: "ft2", quantity: null });
    expect(shown({ unit: "nr", quantity: 4 })).toEqual({ unit: "nr", quantity: 4 });
    expect(shownInOtherUnit({ unit: "m2", display: { unit: "ft2", quantity: 1 } })).toBe(true);
    expect(shownInOtherUnit({ unit: "nr" })).toBe(false);
  });

  it("a grouped view's group shows the server's display subtotal when it has one", () => {
    expect(shownGroup({ unit: "m2", quantity: 3, displayUnit: "ft2", displayQuantity: 32.29 })).toEqual({ unit: "ft2", quantity: 32.29 });
    expect(shownGroup({ unit: null, quantity: null, displayUnit: "ft2", displayQuantity: null })).toEqual({ unit: "ft2", quantity: null });
    expect(shownGroup({ unit: "nr", quantity: 5 })).toEqual({ unit: "nr", quantity: 5 });
    expect(shownGroup({})).toEqual({ unit: null, quantity: null });
  });

  // The same vectors as the grouped view's SQL (GroupSubtotalTest, "aGroupCarriesItsSubtotalAsShown"): the sheet's
  // subtotal is the server's displayUnit/displayQuantity when set, else its unit/quantity.
  const ft2 = (quantity: number | null) => ({ unit: "ft2", quantity });
  it.each([
    ["metric lines shown in imperial sum in the shown unit", [{ unit: "m2", quantity: 1, display: ft2(10.76) }, { unit: "m2", quantity: 2, display: ft2(21.53) }], { count: 2, unit: "ft2", quantity: 32.29 }],
    ["a line already in the shown unit joins the sum", [{ unit: "m2", quantity: 1, display: ft2(10.76) }, { unit: "ft2", quantity: 5 }], { count: 2, unit: "ft2", quantity: 15.76 }],
    ["mixed shown units have no shown sum", [{ unit: "m3", quantity: 1, display: { unit: "yd3", quantity: 1.31 } }, { unit: "ft3", quantity: 2 }], { count: 2, unit: null, quantity: null }],
    ["an excluded line's display is out", [{ unit: "m2", quantity: 1, display: ft2(10.76) }, { unit: "m3", quantity: 1, display: { unit: "yd3", quantity: 1.31 }, excluded: true }], { count: 1, unit: "ft2", quantity: 10.76 }],
    ["a line to confirm adds nothing to the shown sum", [{ unit: "m2", quantity: null, display: ft2(null) }, { unit: "m2", quantity: 2, display: ft2(21.53) }], { count: 2, unit: "ft2", quantity: 21.53 }],
    ["nothing measured is no shown sum, not zero", [{ unit: "m2", quantity: null, display: ft2(null) }], { count: 1, unit: "ft2", quantity: null }],
  ] as const)("subtotal over shown values: %s", (_, group, expected) => {
    const got = subtotal(group);
    expect({ count: got.count, unit: got.unit }).toEqual({ count: expected.count, unit: expected.unit });
    if (expected.quantity === null) expect(got.quantity).toBeNull();
    else expect(got.quantity).toBeCloseTo(expected.quantity, 9);
    const rows = buildRows(group.map((l) => line([["1", "Group"]], l as Partial<RunLine>)), "acme");
    expect(rows[0]).toMatchObject({ kind: "group", lineCount: expected.count, unit: expected.unit });
  });
});

describe("filterLines (F06 §4)", () => {
  it("filters by source, storey and text over description and codes", () => {
    expect(filterLines(lines, { source: "derived" })).toHaveLength(1);
    expect(filterLines(lines, { storey: "Level 1" })).toHaveLength(1);
    expect(filterLines(lines, { q: "unmapped" })).toHaveLength(1);
    expect(filterLines(lines, { q: "finishes" })).toHaveLength(1);
    expect(filterLines(lines, {})).toBe(lines);
  });

  it("offers the distinct storeys", () => {
    expect(facets(lines).storeys).toEqual(["Level 1"]);
  });
});

describe("displayUnit", () => {
  it("writes squares and cubes as superscripts", () => {
    expect(["m2", "m3", "ft2", "m", "nr", "kg/m3"].map(displayUnit)).toEqual(["m²", "m³", "ft²", "m", "nr", "kg/m³"]);
  });
});

describe("edits in the sheet (F06 §6)", () => {
  const a = line([["9", "Preliminaries"]], { quantity: 4 });
  const b = { ...line([["9", "Preliminaries"]], { quantity: 6 }), excluded: true, edit: { override: { id: "o", boqId: "b", lineKey: "x", createdAt: "" }, fields: ["excluded" as const], engine: { quantity: 6, description: "", unit: "m2", codes: {} } } };
  const c = { ...line([["9", "Preliminaries"]], { quantity: 1 }), sortAfter: null };

  it("keeps an excluded line listed but out of the subtotal and its count, and orders a section by its edits", () => {
    const rows = buildRows([a, b, c], "acme");
    const group = rows[0] as GroupRow;
    expect(group).toMatchObject({ lineCount: 2, quantity: 5 });
    expect(rows.slice(1).map((r) => r.id)).toEqual([c.key, a.key, b.key]);
  });

  it("filters edited and excluded lines", () => {
    expect(filterLines([a, b, c], { source: "excluded" })).toEqual([b]);
    expect(filterLines([a, b, c], { source: "edited" })).toEqual([b]);
  });
});

describe("countsBySource (F06 §12)", () => {
  it("counts the BoQ's lines by source, without excluded lines", () => {
    const lines = [
      line(null),
      line(null),
      line(null, { source: "derived" }),
      line(null, { source: "manual" }),
      line(null, { source: "flagged", quantity: null }),
      { ...line(null), excluded: true },
    ];
    expect(countsBySource(lines)).toEqual({ measured: 2, derived: 1, manual: 1, flagged: 1 });
  });
});

describe("lines to confirm (review A-05)", () => {
  const partial = line(null, { key: "partial", toConfirm: { measured: 2, elements: 3 } });
  const contradicted = line(null, { key: "contradicted", source: "derived", toConfirm: { measured: 1, elements: 1, questions: ["contradiction:volume:IfcSlab:Floor"] } });
  const plain = line(null, { key: "plain" });

  it("shows a measured or derived line the engine marks toConfirm as to confirm", () => {
    expect(shownSource(partial)).toBe("flagged");
    expect(shownSource(contradicted)).toBe("flagged");
    expect(shownSource(plain)).toBe("measured");
    expect(shownSource(line(null, { source: "manual", toConfirm: { measured: 1, elements: 2 } }))).toBe("manual");
  });

  it("finds and counts them with the lines to confirm", () => {
    expect(filterLines([partial, contradicted, plain], { source: "flagged" }).map((l) => l.key)).toEqual(["partial", "contradicted"]);
    expect(countsBySource([partial, contradicted, plain])).toEqual({ measured: 1, derived: 0, manual: 0, flagged: 2 });
  });
});

describe("the sheet's filter shared with the model (F07 §9)", () => {
  it("filters by top-level code group of the Group-by system, and by a set of lines", () => {
    expect(filterLines(lines, { group: "2" }, "acme").map((l) => l.key)).toEqual([lines[0]!.key, lines[3]!.key, lines[4]!.key]);
    expect(filterLines(lines, { group: UNCLASSIFIED }, "acme").map((l) => l.description)).toEqual(["Unmapped thing"]);
    expect(filterLines(lines, { group: "2" }, null)).toHaveLength(lines.length);
    expect(filterLines(lines, { keys: new Set([lines[1]!.key]) }).map((l) => l.key)).toEqual([lines[1]!.key]);
  });

  it("lists the lines under a group row, by its code path", () => {
    expect(linesInGroup(lines, "acme", "2/2.5")).toEqual([lines[0]!.key, lines[4]!.key]);
    expect(linesInGroup(lines, "acme", "2")).toHaveLength(3);
    expect(linesInGroup(lines, "acme", UNCLASSIFIED)).toEqual([lines[2]!.key]);
    expect(linesInGroup(lines, null, "2")).toEqual([]);
  });

  it("offers the top-level groups in code order, Unclassified last", () => {
    expect(topGroups(lines, "acme").map((g) => g.code)).toEqual(["2", "10", UNCLASSIFIED]);
  });
});

describe("decisions on a calculation step (review A-06)", () => {
  it("lists each decision once with the number of elements it decided", () => {
    const volume = { questionId: "contradiction:volume:IfcWall:Party", answer: "geometry", by: "Ana", at: "2026-11-23T09:30:00Z" };
    const thickness = { questionId: "contradiction:thickness:IfcWall:Party", answer: "geometry" };
    const out = stepDecisions([{ guid: "a", decisions: [volume, thickness] }, { guid: "b", decisions: [thickness] }, { guid: "c" }]);
    expect(out).toEqual([{ ...volume, count: 1 }, { ...thickness, count: 2 }]);
  });
});

describe("sorting the sheet (review C-06)", () => {
  const keysOf = (rows: ReturnType<typeof buildRows>) => rows.filter((r) => r.kind === "line").map((r) => r.id);

  it("sorts by quantity inside each group, the groups keeping their code order", () => {
    const rows = buildRows(lines, "acme", new Set(), { column: "quantity", dir: "desc" });
    expect(rows.filter((r) => r.kind === "group").map((r) => r.id)).toEqual(buildRows(lines, "acme").filter((r) => r.kind === "group").map((r) => r.id));
    // 2 / 2.5 holds lines 0 (10) and 4 (2.5): biggest first.
    const walls = rows.findIndex((r) => r.id === "2/2.5");
    expect([rows[walls + 1]!.id, rows[walls + 2]!.id]).toEqual([lines[0]!.key, lines[4]!.key]);
    const asc = buildRows(lines, "acme", new Set(), { column: "quantity", dir: "asc" });
    const at = asc.findIndex((r) => r.id === "2/2.5");
    expect([asc[at + 1]!.id, asc[at + 2]!.id]).toEqual([lines[4]!.key, lines[0]!.key]);
  });

  it("sorts a flat sheet, lines without a value last in both directions, ties in the sheet's order", () => {
    const flat = [line(null, { quantity: 3 }), line(null, { quantity: null }), line(null, { quantity: 7 }), line(null, { quantity: 3 })];
    expect(keysOf(buildRows(flat, null, new Set(), { column: "quantity", dir: "desc" }))).toEqual([flat[2]!.key, flat[0]!.key, flat[3]!.key, flat[1]!.key]);
    expect(keysOf(buildRows(flat, null, new Set(), { column: "quantity", dir: "asc" }))).toEqual([flat[0]!.key, flat[3]!.key, flat[2]!.key, flat[1]!.key]);
  });

  it("compares text naturally and ignoring case, codes by the Group-by system", () => {
    const a = line([["2.10", "B"]], { description: "beta" });
    const b = line([["2.9", "A"]], { description: "Alpha" });
    expect([a, b].sort(compareLines({ column: "description", dir: "asc" }, "acme")).map((l) => l.key)).toEqual([b.key, a.key]);
    expect([a, b].sort(compareLines({ column: "item", dir: "asc" }, "acme")).map((l) => l.key)).toEqual([b.key, a.key]);
    expect([a, b].sort(compareLines({ column: "item", dir: "desc" }, "acme")).map((l) => l.key)).toEqual([a.key, b.key]);
  });

  it("cycles a header: ascending, descending, then the sheet's own order", () => {
    const asc = nextSort(null, "quantity");
    expect(asc).toEqual({ column: "quantity", dir: "asc" });
    expect(nextSort(asc, "quantity")).toEqual({ column: "quantity", dir: "desc" });
    expect(nextSort({ column: "quantity", dir: "desc" }, "quantity")).toBeNull();
    expect(nextSort({ column: "quantity", dir: "desc" }, "unit")).toEqual({ column: "unit", dir: "asc" });
  });
});

describe("a client list kept in its own order (review E-21)", () => {
  const listed = (code: string, order: number) => {
    const l = line([[code, `Item ${code}`]]);
    l.codes.acme!.path = [{ code, title: `Item ${code}`, order }];
    return l;
  };
  it("groups and lists top groups as the list orders its codes, not by code", () => {
    const lines = [listed("A9", 2), listed("B", 0), listed("A10", 1)];
    const groups = buildRows(lines, "acme").filter((r): r is GroupRow => r.kind === "group");
    expect(groups.map((g) => g.code)).toEqual(["B", "A10", "A9"]);
    expect(topGroups(lines, "acme").map((g) => g.code)).toEqual(["B", "A10", "A9"]);
    // without `order`, by code in natural order as before
    expect(topGroups([line([["A9", "x"]]), line([["B", "y"]]), line([["A10", "z"]])], "acme").map((g) => g.code)).toEqual(["A9", "A10", "B"]);
  });
});

describe("grouping without a classification (review C-07)", () => {
  const unclassified = [
    line(null, { ruleId: "walls", location: { storey: "Level 10" }, quantity: 4 }),
    line(null, { ruleId: "slabs", location: { storey: "Level 2" }, quantity: 6 }),
    line(null, { ruleId: "walls", location: { storey: "Level 2" }, quantity: 1.5 }),
    line(null, { ruleId: "stairs", location: { storeys: ["Level 2", "Level 10"] }, unit: "nr", quantity: 1 }),
    line(null, { ruleId: "boq.hoarding", ruleKind: "manual", unit: "m", quantity: 42 }),
    line(null, { ruleId: "slabs", location: { storeys: ["Level 1/2"] }, quantity: 2 }),
  ];
  const labels = new Map([["walls", "Walls"], ["slabs", "Floor slabs"]]);
  const groupsOf = (rows: ReturnType<typeof buildRows>) => rows.filter((r): r is GroupRow => r.kind === "group");

  it("groups by storey in natural order, several storeys next to last, no storey last, with BR-63 subtotals", () => {
    const groups = groupsOf(buildRows(unclassified, GROUP_STOREY));
    expect(groups.map((g) => g.id)).toEqual(["Level 1/2", "Level 2", "Level 10", SEVERAL_STOREYS, UNCLASSIFIED]);
    expect(groups.every((g) => g.builtIn && g.depth === 0)).toBe(true);
    const level2 = groups.find((g) => g.id === "Level 2")!;
    expect([level2.lineCount, level2.unit, level2.quantity]).toEqual([2, "m2", 7.5]);
    expect(groups.find((g) => g.id === SEVERAL_STOREYS)!.title).toBeNull();
    expect(linesInGroup(unclassified, GROUP_STOREY, "Level 1/2")).toEqual([unclassified[5]!.key]);
    expect(linesInGroup(unclassified, GROUP_STOREY, UNCLASSIFIED)).toEqual([unclassified[4]!.key]);
  });

  it("runs storeys bottom to top by their elevation, whatever their names (review E-17)", () => {
    const named = [
      line(null, { key: "a", location: { storey: "First floor", elevation: 3 } }),
      line(null, { key: "b", location: { storey: "Basement", elevation: -3 } }),
      line(null, { key: "c", location: { storey: "Ground floor", elevation: 0 } }),
      line(null, { key: "d", location: { storey: "Attic" } }),
      line(null, { key: "e", location: { storeys: ["Basement", "Ground floor"] } }),
    ];
    expect(groupsOf(buildRows(named, GROUP_STOREY)).map((g) => g.id)).toEqual(["Basement", "Ground floor", "First floor", "Attic", SEVERAL_STOREYS]);
    expect(facets(named).storeys).toEqual(["Basement", "Ground floor", "First floor", "Attic"]);
  });

  it("groups by the rule that measured the line, in the rule set's order, lines added by hand last", () => {
    const groups = groupsOf(buildRows(unclassified, GROUP_RULE, new Set(), null, { ruleLabels: labels }));
    expect(groups.map((g) => [g.code, g.title])).toEqual([["walls", "Walls"], ["slabs", "Floor slabs"], ["stairs", "stairs"], [MANUAL_LINES, null]]);
    expect(groups[0]!.quantity).toBe(5.5);
  });

  it("is a view: every line once, the same quantities whatever the grouping (rule 6)", () => {
    const keysOf = (rows: ReturnType<typeof buildRows>) => rows.flatMap((r) => (r.kind === "line" ? [r.id] : [])).sort();
    const all = unclassified.map((l) => l.key).sort();
    expect(keysOf(buildRows(unclassified, GROUP_STOREY))).toEqual(all);
    expect(keysOf(buildRows(unclassified, GROUP_RULE))).toEqual(all);
    expect(keysOf(buildRows(unclassified, null))).toEqual(all);
  });

  it("shows codes of the first classification under a built-in grouping", () => {
    expect(codeSystemOf(GROUP_STOREY, [{ id: "acme" }, { id: "other" }])).toBe("acme");
    expect(codeSystemOf(GROUP_RULE, [])).toBeNull();
    expect(codeSystemOf("other", [{ id: "acme" }])).toBe("other");
    expect(groupPath(lines[0]!, "acme").map((p) => p.code)).toEqual(["2", "2.5"]);
  });
});

describe("facility parts stand in for storeys (review D-43)", () => {
  it("groups, filters and lists a line by its part when it has no storey", () => {
    expect(storeysOf({ part: "Superstructure" })).toEqual(["Superstructure"]);
    expect(storeysOf({ storey: "Level 1", part: "Ignored" })).toEqual(["Level 1"]);
    expect(storeysOf({ parts: ["Deck", "Pier"] })).toEqual(["Deck", "Pier"]);
    expect(storeysOf(undefined)).toEqual([]);
    const line = { codes: {}, location: { part: "Superstructure" }, ruleId: "slabs", ruleKind: "item" } as never;
    expect(groupPath(line, GROUP_STOREY)).toEqual([{ code: "Superstructure", title: "Superstructure" }]);
  });
});
