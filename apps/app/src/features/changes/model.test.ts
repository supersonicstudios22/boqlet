import { describe, expect, it } from "vitest";
import type { ElementChange, LineChange } from "@/api/hooks/diffs";
import { candidates, diffQuery, elementLineChanges, lineKeysOf, engineChange, groupLines, groupsIn, hiddenByThreshold, passes, shownChange, DEFAULT_THRESHOLD } from "./model";

/** F08 §3–4, §6 in the Changes tab (FE-030): filters, grouping like the sheet, what to compare with. */

const codes = (top: string) => ({ s: { system: "s", code: `${top}.1`, title: "x", path: [{ code: top, title: `Group ${top}` }], source: "map" } });
const line = (key: string, change: LineChange["change"], before: number | null, after: number | null, top = "02", text = key): LineChange => ({
  lineKey: key,
  change,
  ...(change !== "added" ? { before: { quantity: before, unit: "m2", description: text, codes: codes(top) } } : {}),
  ...(change !== "removed" ? { after: { quantity: after, unit: "m2", description: text, codes: codes(top) } } : {}),
  delta: before !== null && after !== null ? after - before : null,
  deltaPct: before && after !== null ? ((after - before) / before) * 100 : null,
  causes: [],
});

describe("filters (F08 §4)", () => {
  const f = { minDeltaPct: DEFAULT_THRESHOLD };
  it("hides changed lines under the threshold, never added or removed ones, nor text changes", () => {
    expect(passes(line("a", "changed", 100, 100.5), f, "s")).toBe(false);
    expect(passes(line("a", "changed", 100, 101), f, "s")).toBe(true);
    expect(passes(line("a", "changed", 100, 99), f, "s")).toBe(true);
    expect(passes(line("b", "added", null, 1), f, "s")).toBe(true);
    expect(passes(line("c", "removed", 1, null), f, "s")).toBe(true);
    const text: LineChange = { ...line("d", "changed", 100, 100), after: { quantity: 100, unit: "m2", description: "renamed", codes: codes("02") } };
    expect(passes(text, f, "s")).toBe(true);
    expect(passes(line("a", "changed", 100, 100.5), { minDeltaPct: 0 }, "s")).toBe(true);
  });
  it("by change type and by group", () => {
    expect(passes(line("b", "added", null, 1), { ...f, change: "removed" }, "s")).toBe(false);
    expect(passes(line("b", "added", null, 1, "03"), { ...f, group: "03" }, "s")).toBe(true);
    expect(passes(line("b", "added", null, 1, "03"), { ...f, group: "02" }, "s")).toBe(false);
  });
});

describe("C-12: the summary counts the changed lines the threshold hides (CAS-024)", () => {
  const report = [line("a", "changed", 100, 100.5), line("b", "changed", 100, 110), line("c", "added", null, 1), line("d", "removed", 2, null)];
  it("two changed, one under 1 %: one hidden, and the shown and hidden add up to the summary's count", () => {
    expect(hiddenByThreshold(report, DEFAULT_THRESHOLD)).toBe(1);
    const changed = report.filter((l) => l.change === "changed");
    const shown = changed.filter((l) => passes(l, { minDeltaPct: DEFAULT_THRESHOLD }, null));
    expect(shown.length + hiddenByThreshold(report, DEFAULT_THRESHOLD)).toBe(changed.length);
  });
  it("none hidden at 0 %, and added or removed lines never count", () => {
    expect(hiddenByThreshold(report, 0)).toBe(0);
    expect(hiddenByThreshold([line("c", "added", null, 0.001), line("d", "removed", 0.001, null)], 50)).toBe(0);
  });
});

describe("grouping like the sheet", () => {
  it("keeps the report's order, groups by the top-level code", () => {
    const lines = [line("a", "added", null, 1, "02"), line("b", "added", null, 1, "05"), line("c", "removed", 1, null, "02")];
    expect(groupLines(lines, "s").map((g) => [g.code, g.lines.map((l) => l.lineKey)])).toEqual([
      ["02", ["a", "c"]],
      ["05", ["b"]],
    ]);
    expect(groupsIn(lines, "s")).toEqual([
      { code: "02", title: "Group 02", count: 2 },
      { code: "05", title: "Group 05", count: 1 },
    ]);
    expect(groupLines(lines, null).map((g) => g.code)).toEqual([""]);
  });
});

describe("what to compare with (F08 §3, §6)", () => {
  const run = (id: string, status = "complete") => ({ id, status, createdAt: "2026-11-01T10:00:00Z", finishedAt: "2026-11-01T10:01:00Z" });
  it("saved versions first, then earlier runs, then other BoQs; the last saved version by default", () => {
    const { list, defaultRunId } = candidates({
      currentRunId: "r3",
      revisions: [
        { id: "B", label: "B", status: "draft", currentRun: run("r3") },
        { id: "A", label: "A", status: "issued", currentRun: run("r1") },
      ],
      runs: [run("r3"), run("r2"), run("r0", "failed"), run("r1")],
      otherBoqs: [{ name: "Cost check", currentRun: run("x1") }, { name: "Empty", currentRun: null }],
      basedOnRevisionId: "A",
    });
    expect(list.map((c) => [c.kind, c.runId])).toEqual([
      ["saved", "r1"],
      ["earlier", "r2"],
      ["boq", "x1"],
    ]);
    expect(defaultRunId).toBe("r1");
  });
  it("before the first save: no default, earlier runs offered", () => {
    const { list, defaultRunId } = candidates({ currentRunId: "r2", revisions: [{ id: "A", label: "A", status: "draft", currentRun: run("r2") }], runs: [run("r2"), run("r1")], otherBoqs: [], basedOnRevisionId: null });
    expect(defaultRunId).toBeNull();
    expect(list.map((c) => c.runId)).toEqual(["r1"]);
  });
});

describe("TF-102: a changed element's lines before and after (F07 §9, F07-AC6)", () => {
  // The Duplex door that grew from 0762 to 0864: its old line lost it, its new line gained it.
  const door: ElementChange = { guid: "g1", model: "Arch", change: "changed", fields: ["type", "quantities"], lineKeys: ["door-0762", "door-0864", "doors-all"] };
  const changes = [line("door-0762", "changed", 3, 2, "08", "Door 0762"), line("door-0864", "added", null, 1, "08", "Door 0864")];
  const current = new Map([
    ["door-0864", { description: "Door 0864", unit: "nr", quantity: 1 }],
    ["doors-all", { description: "Doors", unit: "nr", quantity: 9 }],
  ]);
  it("lists each line of the element with before, after and delta; an unchanged one with its quantity", () => {
    expect(elementLineChanges("g1", [door, { guid: "g2", change: "added", lineKeys: ["x"] }], changes, current)).toEqual([
      { key: "door-0762", description: "Door 0762", unit: "m2", change: "changed", before: 3, after: 2, delta: -1 },
      { key: "door-0864", description: "Door 0864", unit: "m2", change: "added", before: null, after: 1, delta: null },
      { key: "doors-all", description: "Doors", unit: "nr", change: "unchanged", before: 9, after: 9, delta: 0 },
    ]);
  });
  it("is empty for an element the report doesn't list", () => {
    expect(elementLineChanges("nope", [door], changes, current)).toEqual([]);
  });
});

describe("TF-093: an edited line whose engine value moved (BR-09)", () => {
  // The partition edited to 117.04 in both runs; under the edit the engine went 106.4 -> 96.38.
  const edited: LineChange = {
    ...line("partition", "changed", 117.04, 117.04),
    before: { quantity: 117.04, engineQuantity: 106.4, unit: "m2", description: "partition", codes: codes("02") },
    after: { quantity: 117.04, engineQuantity: 96.38, unit: "m2", description: "partition", codes: codes("02") },
    delta: 0,
    deltaPct: 0,
  };
  it("passes the threshold by its engine change, though the shown quantity didn't move", () => {
    expect(passes(edited, { minDeltaPct: DEFAULT_THRESHOLD }, "s")).toBe(true);
    expect(passes(edited, { minDeltaPct: 20 }, "s")).toBe(false);
  });
  it("tells the engine's values before and after", () => {
    expect(engineChange(edited)).toEqual({ before: 106.4, after: 96.38, delta: 96.38 - 106.4 });
    expect(engineChange(line("a", "changed", 100, 101))).toBeNull();
  });
  it("reads a side without an edit as the engine's own value (an edit in one run only)", () => {
    const once: LineChange = {
      ...line("door", "changed", 4, 8),
      before: { quantity: 4, unit: "nr", description: "door", codes: codes("02") },
      after: { quantity: 8, engineQuantity: 4, unit: "nr", description: "door", codes: codes("02") },
      delta: 4,
      deltaPct: 100,
    };
    expect(engineChange(once)).toBeNull();
    expect(passes(once, { minDeltaPct: 150 }, "s")).toBe(false);
    expect(passes(once, { minDeltaPct: 100 }, "s")).toBe(true);
  });
});

describe("E-07: a change in the project's display unit", () => {
  const sq = (m2: number) => ({ unit: "ft2" as const, quantity: Math.round((m2 / 0.3048 ** 2) * 1e6) / 1e6 });
  it("shows both sides and Δ in ft² when both carry the display unit", () => {
    const l = { before: { quantity: 100, unit: "m2", display: sq(100) }, after: { quantity: 110, unit: "m2", display: sq(110) }, delta: 10 } as LineChange;
    const shown = shownChange(l);
    expect(shown.unit).toBe("ft2");
    expect(shown.before).toBe(sq(100).quantity);
    expect(shown.delta).toBeCloseTo(sq(110).quantity! - sq(100).quantity!, 6);
  });
  it("keeps the measured unit when a side has none (a units switch, a metric project)", () => {
    const l = { before: { quantity: 100, unit: "m2" }, after: { quantity: 110, unit: "m2", display: sq(110) }, delta: 10 } as LineChange;
    expect(shownChange(l)).toEqual({ unit: "m2", before: 100, after: 110, delta: 10 });
  });
  it("an added line shows its own display", () => {
    const l = { after: { quantity: 5, unit: "m2", display: sq(5) }, delta: 5 } as LineChange;
    expect(shownChange(l)).toEqual({ unit: "ft2", before: null, after: sq(5).quantity, delta: sq(5).quantity });
  });
});

describe("a large report on the server (review E-30b)", () => {
  it("sends the table's filters as the server's: the threshold always, the group with its classification", () => {
    expect(diffQuery({ minDeltaPct: 1 }, null)).toEqual({ minDeltaPct: 1 });
    expect(diffQuery({ minDeltaPct: 0, change: "added", group: "03" }, "s")).toEqual({ change: "added", minDeltaPct: 0, groupBy: "s", group: "03" });
    expect(diffQuery({ minDeltaPct: 1, group: "" }, "s")).toEqual({ minDeltaPct: 1, groupBy: "s", group: "" });
    expect(diffQuery({ minDeltaPct: 1, group: "03" }, null)).toEqual({ minDeltaPct: 1 });
  });

  it("reads the lines of the picked elements only, each once", () => {
    const elements = [
      { guid: "g1", change: "changed", lineKeys: ["a", "b"] },
      { guid: "g2", change: "added", lineKeys: ["b", "c"] },
      { guid: "g3", change: "removed", lineKeys: ["d"] },
    ] as ElementChange[];
    expect(lineKeysOf(["g1", "g2"], elements)).toEqual(["a", "b", "c"]);
    expect(lineKeysOf([], elements)).toEqual([]);
  });
});
