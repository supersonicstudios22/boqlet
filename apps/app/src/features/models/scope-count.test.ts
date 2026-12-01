import { describe, expect, it } from "vitest";
import { PREVIEW_CLASSES, ruleView, scopeCount } from "./scope-count";

describe("scope rules (review D-34, E-32)", () => {
  it("counts the rules of both lists", () => {
    expect(scopeCount({ exclude: [{ ifcClass: "IfcWall" }], include: [{ ifcClass: "IfcSlab" }, { ifcClass: "IfcBeam" }] })).toBe(3);
    expect(scopeCount(null)).toBe(0);
  });

  it("says a rule selects nothing, is not complete, or what it selects by class", () => {
    const rules = [
      { count: 0, classes: [] },
      { problem: "exclude/0/value: '' is too short" },
      { count: 12, classes: [{ ifcClass: "IfcWindow", count: 8 }, { ifcClass: "IfcDoor", count: 4 }] },
    ];
    expect(ruleView(rules, 0, true)).toEqual({ kind: "nothing" });
    expect(ruleView(rules, 1, true)).toEqual({ kind: "incomplete" });
    expect(ruleView(rules, 2, true)).toEqual({ kind: "count", count: 12, classes: rules[2]!.classes, more: 0 });
  });

  it("names the largest classes and counts the rest", () => {
    const classes = Array.from({ length: PREVIEW_CLASSES + 3 }, (_, i) => ({ ifcClass: `IfcC${i}`, count: 10 - i }));
    const view = ruleView([{ count: 49, classes }], 0, true);
    expect(view).toMatchObject({ kind: "count", count: 49, more: 3 });
    expect(view.kind === "count" && view.classes.map((c) => c.ifcClass)).toEqual(["IfcC0", "IfcC1", "IfcC2", "IfcC3"]);
  });

  it("counts while the preview is of an earlier draft or a rule was just added", () => {
    const rules = [{ count: 3, classes: [{ ifcClass: "IfcWall", count: 3 }] }];
    expect(ruleView(rules, 0, false)).toEqual({ kind: "counting" });
    expect(ruleView(rules, 1, true)).toEqual({ kind: "counting" });
    expect(ruleView(undefined, 0, true)).toEqual({ kind: "counting" });
  });
});
