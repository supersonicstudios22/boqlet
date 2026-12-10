import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "../../../messages/en/library.json";
import sr from "../../../messages/sr/library.json";

/**
 * QA BUG-107: the rule editor's help lists every function the engine's evaluator knows (`engine/ifc_boq/expr.py`),
 * `LABEL(x)` among them. `LINE` and `LINES` belong to a manual line's formula, which has its own help.
 */
const source = readFileSync(path.resolve(__dirname, "../../../../../engine/ifc_boq/expr.py"), "utf8");
const table = source.slice(source.indexOf('"IF": lambda'), source.indexOf('"LINE": lambda'));
const functions = [...table.matchAll(/^\s*"([A-Z]+)":/gm)].map((m) => m[1]!);

describe("the expression help's functions", () => {
  it("reads the evaluator's table", () => {
    expect(functions).toContain("IF");
    expect(functions).toContain("LABEL");
  });
  it.each([["en", en], ["sr", sr]] as const)("%s names every function of the evaluator", (_locale, messages) => {
    const text = messages.fields.exprHelp.functions.text;
    for (const name of functions) expect(text, name).toMatch(new RegExp(`(^|[^A-Z])${name}([^A-Z]|$)`));
    expect(text).toContain("LABEL(x)");
  });
});
