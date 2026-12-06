import { describe, expect, it } from "vitest";
import type { ManualItemRecord } from "@/api/hooks/edits";
import type { LineGroup } from "@/api/hooks/sheet";
import { chunks, keyRange, orderGroups, pendingManual, serverFilters, typedQuantity } from "./large-sheet";
import { GROUP_RULE, GROUP_STOREY, MANUAL_LINES, SEVERAL_STOREYS, UNCLASSIFIED } from "./model";

const group = (path: string): LineGroup => ({ path, code: path, title: path, lineCount: 1 });

describe("the server-grouped sheet (review E-30)", () => {
  it("lists storeys in natural order, several storeys and no storey last", () => {
    const groups = ["", "Level 10", SEVERAL_STOREYS, "Level 2", "Basement"].map(group);
    expect(orderGroups(groups, GROUP_STOREY).map((g) => g.path)).toEqual(["Basement", "Level 2", "Level 10", SEVERAL_STOREYS, ""]);
  });

  it("keeps the server's order for rules and codes (rules in the order the sheet first lists them)", () => {
    const groups = ["walls", "slabs", MANUAL_LINES].map(group);
    expect(orderGroups(groups, GROUP_RULE).map((g) => g.path)).toEqual(["walls", "slabs", MANUAL_LINES]);
    expect(orderGroups(["2", "10", ""].map(group), "uniclass").map((g) => g.path)).toEqual(["2", "10", ""]);
  });

  it("shows the manual lines saved since the run started on top: the run doesn't have them yet", () => {
    const record = (id: string, createdAt: string) => ({ id, createdAt, item: { id } }) as unknown as ManualItemRecord;
    const records = [record("before", "2026-12-01T09:00:00Z"), record("after", "2026-12-01T10:30:00Z")];
    expect(pendingManual(records, "2026-12-01T10:00:00Z").map((r) => r.id)).toEqual(["after"]);
  });

  it("reads a typed quantity like the sheet: empty is to confirm, the firm's marks, a negative or unreadable value is refused", () => {
    const marks = { decimal: ",", thousands: " " } as const;
    expect(typedQuantity("", marks)).toBeNull();
    expect(typedQuantity(" 12,5 ", marks)).toBe(12.5);
    expect(typedQuantity("1 250,75", marks)).toBe(1250.75);
    expect(typedQuantity("-3", marks)).toBe("negative");
    expect(typedQuantity("abc", marks)).toBe("format");
  });
});

describe("the server-grouped sheet II (review E-30b)", () => {
  it("sends the shared filters as /lines filters: edited is a line the run edited, the code group needs a classification", () => {
    const { query, notApplied, waiting } = serverFilters({ source: "edited", storey: "Level 1", family: "wall", model: "m1", q: "  brick ", group: "2", material: "Brick" }, "uni", undefined);
    expect(query).toEqual({ source: "overridden", storey: "Level 1", family: "wall", modelId: "m1", q: "brick", codeSystem: "uni", code: "2", material: "Brick" });
    expect(notApplied).toEqual([]);
    expect(waiting).toBe(false);
    expect(serverFilters({ group: UNCLASSIFIED }, "uni", undefined).query).toEqual({ codeSystem: "uni", code: "" });
    expect(serverFilters({ group: "2", q: "  " }, null, undefined).query).toEqual({});
  });

  it("filters changed since through its change report, and names the filters the server can't apply", () => {
    const since = { runId: "r0", label: "A" };
    expect(serverFilters({ changedSince: since }, null, undefined)).toEqual({ query: {}, notApplied: [], waiting: true });
    expect(serverFilters({ changedSince: since }, null, "d1").query).toEqual({ changedIn: "d1" });
    expect(serverFilters({ ifcClass: "IfcWall", typeName: "Basic", keys: new Set(["a"]) }, null, undefined).notApplied).toEqual(["ifcClass", "typeName", "keys"]);
  });

  it("a shift-click ticks the loaded lines between the last ticked one and this one, either way", () => {
    const keys = ["a", "b", "c", "d"];
    expect(keyRange(keys, "b", "d")).toEqual(["b", "c", "d"]);
    expect(keyRange(keys, "d", "b")).toEqual(["b", "c", "d"]);
    expect(keyRange(keys, null, "c")).toEqual(["c"]);
    expect(keyRange(keys, "x", "c")).toEqual(["c"]);
  });

  it("a bulk edit larger than one request goes as several, in order", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks(Array.from({ length: 20_001 }, (_, i) => i)).map((c) => c.length)).toEqual([20_000, 1]);
  });
});
