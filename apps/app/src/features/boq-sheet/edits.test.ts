import { describe, expect, it } from "vitest";
import type { LineOverride, ManualItemRecord } from "@/api/hooks/edits";
import type { RunLine } from "@/api/hooks/sheet";
import { batchFor, cellEdit, effectiveLines, linkedLines, shownLines, engineValues, orderSection, overridesOfRun, restoreField, takeLinesFromUndo, typedQuantity, withChange, type CodeLists } from "./edits";

const S = "acme";
const lists: CodeLists = new Map([
  [
    S,
    new Map([
      ["B", { code: "B", title: "Substructure" }],
      ["B.01", { code: "B.01", title: "Foundations", parent: "B" }],
      ["C.01", { code: "C.01", title: "Walls" }],
    ]),
  ],
]);
const code = (c: string) => ({ system: S, code: c, title: c, path: [{ code: c, title: c }], source: "map" as const });
const line = (key: string, extra: Partial<RunLine> = {}): RunLine =>
  ({ key, ruleId: key, ruleKind: "item", description: `Line ${key}`, unit: "m2", quantity: 10, source: "measured", keys: {}, trace: { formula: "", params: {}, elements: [] }, codes: { [S]: code("C.01") }, tags: [], notes: [], sortIndex: 0, ...extra }) as RunLine;
/** Two firms' number formats: 1,234.56 and 1.234,56. */
const EN = { decimal: ".", thousands: "," } as const;
const SR = { decimal: ",", thousands: "." } as const;
const ov = (lineKey: string, extra: Partial<LineOverride> = {}): LineOverride => ({ id: `o-${lineKey}`, boqId: "b", lineKey, createdAt: "2026-11-13T10:00:00Z", ...extra });

describe("effective lines (F06 §6)", () => {
  it("lays the current edit over the engine's values, with the fields and the engine's values kept", () => {
    const [l] = effectiveLines([line("a")], [ov("a", { quantity: 12, reason: "site", description: "New text", codes: { [S]: "B.01" } })], [], lists);
    expect(l).toMatchObject({ quantity: 12, description: "New text", excluded: false });
    expect(l!.codes[S]).toMatchObject({ code: "B.01", path: [{ code: "B" }, { code: "B.01" }] });
    expect(l!.edit).toMatchObject({ fields: ["quantity", "description", "codes"], engine: { quantity: 10, description: "Line a", codes: { [S]: "C.01" } } });
  });

  it("goes back to the engine's values when an edit the run applied has been restored since", () => {
    const applied = line("a", { quantity: 12, description: "Old edit", codes: { [S]: code("B.01") }, excluded: true, overridden: { fields: ["quantity", "description", "codes", "excluded"], engineQuantity: 10, engineDescription: "Line a", engineCodes: { [S]: "C.01" } } });
    expect(engineValues(applied)).toEqual({ quantity: 10, description: "Line a", unit: "m2", codes: { [S]: "C.01" } });
    const [l] = effectiveLines([applied], [], [], lists);
    expect(l).toMatchObject({ quantity: 10, description: "Line a", excluded: false });
    expect(l!.codes[S]!.code).toBe("C.01");
    expect(l!.edit).toBeUndefined();
  });

  it("keeps the engine's display values for the run's quantity and drops them for an edit made since (review D-09)", () => {
    const display = { unit: "ft2", quantity: 107.64 };
    // the edit the run applied: the display values are the edited quantity's
    const applied = line("a", { quantity: 10, display, overridden: { fields: ["quantity"], engineQuantity: 8 } });
    const [kept, described] = effectiveLines([applied, line("b", { display })], [ov("a", { quantity: 10, reason: "site" }), ov("b", { description: "New text" })], [], lists);
    expect(kept!.display).toEqual(display);
    expect(described!.display).toEqual(display);
    // a quantity edited, restored or a unit changed since the run: shown in the line's own unit until the next run
    const [edited, restored, unit] = effectiveLines([line("c", { display }), applied, line("d", { display })], [ov("c", { quantity: 12, reason: "site" }), ov("d", { quantity: 10, unit: "m3", reason: "site" })], [], lists);
    expect(edited!.display).toBeUndefined();
    expect(restored).toMatchObject({ quantity: 8 });
    expect(restored!.display).toBeUndefined();
    expect(unit!.display).toBeUndefined();
  });

  it("marks an excluded line and a line marked to confirm", () => {
    const [x, y] = effectiveLines([line("x"), line("y")], [ov("x", { excluded: true, reason: "client" }), ov("y", { quantity: null, reason: "check" })], [], lists);
    expect(x).toMatchObject({ excluded: true, quantity: 10 });
    expect(y).toMatchObject({ quantity: null, source: "flagged" });
  });

  it("adds manual lines saved since the run as pending, with their codes", () => {
    const m: ManualItemRecord = { id: "r1", boqId: "b", createdAt: "", item: { id: "manual-1", kind: "other", description: "Hoarding", unit: "m", quantity: 42 }, codes: { [S]: "B.01" }, sortHint: "a" };
    const out = effectiveLines([line("a")], [], [m], lists);
    expect(out[1]).toMatchObject({ key: "manual-1", quantity: 42, source: "manual", pending: true, sortAfter: "a", manual: m });
    expect(out[1]!.codes[S]!.path.map((p) => p.code)).toEqual(["B", "B.01"]);
    // Once a run has it, it's an ordinary line with its record attached.
    const ran = effectiveLines([line("a"), line("manual-1", { ruleId: "boq.manual-1", ruleKind: "manual", sortIndex: 1 })], [], [m], lists);
    expect(ran).toHaveLength(2);
    expect(ran[1]).toMatchObject({ manual: m, sortAfter: "a" });
    expect(ran[1]!.pending).toBeUndefined();
  });
});

describe("order within a section", () => {
  it("moves a line after its target, or first for null, and ignores targets in other sections", () => {
    const ls = [
      { key: "a", sortIndex: 0 },
      { key: "b", sortIndex: 1 },
      { key: "c", sortIndex: 2, sortAfter: "a" as string | null },
      { key: "d", sortIndex: 3, sortAfter: null as string | null },
      { key: "e", sortIndex: 4, sortAfter: "elsewhere" as string | null },
    ];
    expect(orderSection(ls).map((l) => l.key)).toEqual(["d", "a", "c", "b", "e"]);
  });
});

describe("edits as replacements", () => {
  it("keeps the other fields, drops a unit without its quantity and a reason with nothing to justify", () => {
    const current = ov("a", { quantity: 5, unit: "m3", reason: "site", description: "Text" });
    expect(withChange(current, "a", { excluded: true })).toEqual({ lineKey: "a", quantity: 5, unit: "m3", description: "Text", excluded: true, reason: "site" });
    expect(restoreField(current, "quantity")).toEqual({ lineKey: "a", description: "Text" });
    expect(restoreField(ov("a", { description: "Text" }), "description")).toBeNull();
    expect(withChange(undefined, "b", { codes: { [S]: "B.01" } })).toEqual({ lineKey: "b", codes: { [S]: "B.01" } });
  });

  it("builds the batch and its undo", () => {
    const current = new Map([["a", ov("a", { description: "Old" })]]);
    const { apply, undo } = batchFor(
      new Map([
        ["a", null],
        ["b", { lineKey: "b", excluded: true, reason: "r" }],
      ]),
      current,
    );
    expect(apply).toEqual({ overrides: [{ lineKey: "b", excluded: true, reason: "r" }], removeOverrideLineKeys: ["a"] });
    expect(undo).toEqual({ overrides: [{ lineKey: "a", description: "Old" }], removeOverrideLineKeys: ["b"] });
  });
});

describe("takeLinesFromUndo (F06 §14, BR-29)", () => {
  const batch = (keys: string[]) => ({
    kind: "batch" as const,
    apply: { overrides: keys.map((k) => ({ lineKey: k, quantity: 5 })), removeOverrideLineKeys: [] },
    undo: { overrides: [], removeOverrideLineKeys: keys },
  });

  it("drops another person's lines from my undo and returns what I had applied to them", () => {
    const stack = [batch(["a"]), { kind: "manualAdded" as const, recordId: "m1" }, batch(["a", "b"])];
    const { stack: next, mine } = takeLinesFromUndo(stack, new Set(["a"]));
    expect(next.map((e) => e.kind)).toEqual(["manualAdded", "batch"]);
    expect((next[1] as ReturnType<typeof batch>).undo.removeOverrideLineKeys).toEqual(["b"]);
    expect(mine.get("a")).toEqual({ lineKey: "a", quantity: 5 });
  });

  it("leaves the stack as it was when none of my edits touch those lines", () => {
    const stack = [batch(["a"])];
    const { stack: next, mine } = takeLinesFromUndo(stack, new Set(["z"]));
    expect(next).toEqual(stack);
    expect(mine.size).toBe(0);
  });
});

describe("an earlier run's own edits (review D-33)", () => {
  it("rebuilds the edits a run applied from its lines, so the run reads as it was", () => {
    const applied = line("a", { quantity: 12, description: "Old edit", codes: { [S]: code("B.01") }, excluded: true, overridden: { fields: ["quantity", "description", "codes", "excluded"], engineQuantity: 10, engineDescription: "Line a", engineCodes: { [S]: "C.01" }, reason: "site" } });
    const moved = line("m", { overridden: { fields: ["order"] } });
    const edits = overridesOfRun([applied, line("b"), moved], "boq", "2026-11-30T10:00:00Z");
    expect(edits).toEqual([{ id: "run:a", boqId: "boq", lineKey: "a", createdAt: "2026-11-30T10:00:00Z", quantity: 12, description: "Old edit", codes: { [S]: "B.01" }, excluded: true, reason: "site" }]);
    const [shown] = effectiveLines([applied], edits, [], lists);
    expect(shown).toMatchObject({ quantity: 12, description: "Old edit", excluded: true });
    expect(shown!.edit).toMatchObject({ fields: ["quantity", "description", "codes", "excluded"], engine: { quantity: 10 } });
  });
});

describe("a stale quantity edit (review D-36)", () => {
  const ran = line("a", { quantity: 12, overridden: { fields: ["quantity"], engineQuantity: 15, quantity: 12, engineQuantityAtEdit: 10, stale: true } });
  it("is marked while the edit shown is the one the run judged", () => {
    const [l] = effectiveLines([ran], [ov("a", { quantity: 12, reason: "site", engineQuantityAtEdit: 10 })], [], lists);
    expect(l!.stale).toEqual({ atEdit: 10, now: 15 });
  });
  it("is not marked once the quantity is edited again on this run", () => {
    const [l] = effectiveLines([ran], [ov("a", { quantity: 14, reason: "site", engineQuantityAtEdit: 15 })], [], lists);
    expect(l!.stale).toBeUndefined();
  });
});

describe("a value typed in a cell (F06 §6; the full and the server-grouped sheet, review E-30b)", () => {
  const [plain] = effectiveLines([line("a")], [], [], lists);
  const [edited] = effectiveLines([line("b")], [ov("b", { description: "Mine", quantity: 12, reason: "site" })], [], lists);

  it("asks nothing for an empty or unchanged value", () => {
    expect(cellEdit(plain!, "description", "  ", undefined, S, EN)).toEqual({ kind: "none" });
    expect(cellEdit(plain!, "description", "Line a", undefined, S, EN)).toEqual({ kind: "none" });
    expect(cellEdit(plain!, "item", "C.01", undefined, S, EN)).toEqual({ kind: "none" });
    expect(cellEdit(plain!, "quantity", "10", undefined, S, EN)).toEqual({ kind: "none" });
    expect(cellEdit(plain!, "quantity", "10,0", undefined, S, SR)).toEqual({ kind: "none" });
  });

  it("a description, and the engine's text again restores it", () => {
    expect(cellEdit(plain!, "description", " New ", undefined, S, EN)).toEqual({ kind: "change", patch: { description: "New" } });
    expect(cellEdit(edited!, "description", "Line b", ov("b"), S, EN)).toEqual({ kind: "change", patch: { description: undefined } });
  });

  it("a code moves the line in the Group-by system and keeps its other moves", () => {
    expect(cellEdit(plain!, "item", "B.01", ov("a", { codes: { other: "X" } }), S, EN)).toEqual({ kind: "change", patch: { codes: { other: "X", [S]: "B.01" } } });
    expect(cellEdit(plain!, "item", "B.01", undefined, null, EN)).toEqual({ kind: "none" });
  });

  it("a unit goes with the line's edit as it is (the API asks for a quantity), a quantity asks for its reason", () => {
    expect(cellEdit(edited!, "unit", "m3", ov("b", { quantity: 12, reason: "site" }), S, EN)).toEqual({ kind: "send", override: { lineKey: "b", quantity: 12, reason: "site", unit: "m3" } });
    expect(cellEdit(plain!, "quantity", "12,5", undefined, S, SR)).toEqual({ kind: "quantity", quantity: 12.5 });
    expect(cellEdit(plain!, "quantity", "", undefined, S, EN)).toEqual({ kind: "quantity", quantity: null });
  });

  // BUG-002 (QA-S-111): the first comma was the decimal point whatever the firm's format, so "1,234" was saved as 1.234.
  it("reads a quantity in the firm's number format, never a thousands mark as a decimal mark", () => {
    expect(typedQuantity("1,234", EN)).toBe(1234);
    expect(typedQuantity("1.234", SR)).toBe(1234);
    expect(typedQuantity("1,234.56", EN)).toBe(1234.56);
    expect(typedQuantity("1.234,56", SR)).toBe(1234.56);
    expect(typedQuantity("1.234", EN)).toBe(1.234);
    expect(typedQuantity("1,234", SR)).toBe(1.234);
    expect(typedQuantity(" 12,5 ", SR)).toBe(12.5);
    expect(typedQuantity("", EN)).toBeNull();
    expect(cellEdit(plain!, "quantity", "1,234", undefined, S, EN)).toEqual({ kind: "quantity", quantity: 1234 });
    expect(cellEdit(plain!, "quantity", "1.234,56", undefined, S, SR)).toEqual({ kind: "quantity", quantity: 1234.56 });
  });

  it("refuses a value that is not in the firm's format, or below zero, and says which (never a guess, never a silent drop)", () => {
    // The thousands mark where it doesn't group three digits, and the other firm's decimal mark.
    expect(typedQuantity("12,5", EN)).toBe("format");
    expect(typedQuantity("12.5", SR)).toBe("format");
    expect(typedQuantity("1.234,56", EN)).toBe("format");
    expect(typedQuantity("1,234.56", SR)).toBe("format");
    expect(typedQuantity("abc", EN)).toBe("format");
    expect(typedQuantity("1e309", EN)).toBe("format");
    expect(typedQuantity("-3", EN)).toBe("negative");
    expect(cellEdit(plain!, "quantity", "12,5", undefined, S, EN)).toEqual({ kind: "invalid", problem: "format" });
    expect(cellEdit(plain!, "quantity", "-1", undefined, S, EN)).toEqual({ kind: "invalid", problem: "negative" });
  });

  // QA BUG-031 (QA-S-107): "pcs" typed in the Unit cell was sent, stored and kept by Generate.
  it("refuses a unit outside the unit registry, and sends one inside it", () => {
    const current = ov("b", { quantity: 12, reason: "site" });
    expect(cellEdit(edited!, "unit", "pcs", current, S, EN)).toEqual({ kind: "invalid", problem: "unit" });
    expect(cellEdit(edited!, "unit", "furlong", current, S, EN)).toEqual({ kind: "invalid", problem: "unit" });
    expect(cellEdit(edited!, "unit", " m3 ", current, S, EN)).toMatchObject({ kind: "send", override: { lineKey: "b", unit: "m3" } });
  });

  // QA BUG-073 (QA-S-111): 12345678901234567890 was sent, and stored as 12345678901234567000.
  it("refuses a quantity of 10^12 or more, in a cell and in the manual line's field", () => {
    expect(typedQuantity("12345678901234567890", EN)).toBe("tooLarge");
    expect(typedQuantity("1000000000000", EN)).toBe("tooLarge");
    expect(typedQuantity("1.000.000.000.000", SR)).toBe("tooLarge");
    expect(typedQuantity("999999999999.999", EN)).toBe(999999999999.999);
    expect(cellEdit(plain!, "quantity", "12345678901234567890", undefined, S, EN)).toEqual({ kind: "invalid", problem: "tooLarge" });
  });
});

/**
 * QA BUG-035: the Viewer tab built its lines from the run alone, so an edit saved since the run was "not edited" there
 * (and its moved code the old one) until Generate, while the sheet and its model pane showed it. Both read `shownLines`.
 */
describe("the lines the sheet and the 3D views share", () => {
  const view = { boqId: "b", at: "2026-11-30T10:00:00Z" };
  it("an edit saved since the run is edited at once, with its quantity and its code", () => {
    const [a, b] = linkedLines(shownLines([line("a"), line("b")], view, { overrides: [ov("a", { quantity: 12, codes: { [S]: "B.01" } })], manual: [] }, lists));
    expect(a).toMatchObject({ edited: true, quantity: 12 });
    expect(a!.codes[S]!.code).toBe("B.01");
    expect(b).toMatchObject({ edited: false, quantity: 10 });
  });
  it("an edit the run applied and since restored is no longer edited", () => {
    const applied = line("a", { quantity: 12, overridden: { fields: ["quantity"], engineQuantity: 10 } });
    expect(linkedLines(shownLines([applied], view, { overrides: [], manual: [] }, lists))[0]).toMatchObject({ edited: false, quantity: 10 });
  });
  it("a saved version shows the edits it was saved with, an earlier run its own: never the working version's", () => {
    const applied = line("a", { quantity: 12, overridden: { fields: ["quantity"], engineQuantity: 10 } });
    const working = { overrides: [ov("b", { quantity: 99 })], manual: [] };
    const saved = linkedLines(shownLines([applied, line("b")], { ...view, frozen: { overrides: [ov("a", { quantity: 12 })], manualItems: [] } }, working, lists));
    expect(saved.map((l) => [l.edited, l.quantity])).toEqual([[true, 12], [false, 10]]);
    const earlier = linkedLines(shownLines([applied, line("b")], { ...view, asRun: true }, working, lists));
    expect(earlier.map((l) => [l.edited, l.quantity])).toEqual([[true, 12], [false, 10]]);
  });
});
