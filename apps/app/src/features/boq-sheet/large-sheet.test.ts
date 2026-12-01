import { describe, expect, it } from "vitest";
import type { ManualItemRecord } from "@/api/hooks/edits";
import type { LineGroup } from "@/api/hooks/sheet";
import { orderGroups, pendingManual, typedQuantity } from "./large-sheet";
import { GROUP_RULE, GROUP_STOREY, MANUAL_LINES, SEVERAL_STOREYS } from "./model";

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

  it("reads a typed quantity like the sheet: empty is to confirm, a comma is a decimal point, a negative is no edit", () => {
    expect(typedQuantity("")).toBeNull();
    expect(typedQuantity(" 12,5 ")).toBe(12.5);
    expect(typedQuantity("1 250.75")).toBe(1250.75);
    expect(typedQuantity("-3")).toBeUndefined();
    expect(typedQuantity("abc")).toBeUndefined();
  });
});
