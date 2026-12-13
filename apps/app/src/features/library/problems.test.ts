import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import en from "../../../messages/en/library.json";
import { describeProblem, entryName, withDetails } from "./problems";

const translate = createTranslator({ locale: "en", messages: { library: en }, namespace: "library.problems" });
const t = Object.assign((key: string, values?: Record<string, string | number>) => translate(key as never, values as never), {
  has: (key: string) => translate.has(key as never),
});

const rules = {
  params: {
    wall_opening_mode: { label: "Openings in walls", type: "choice", options: [0, 1], optionLabels: { "0": "Keep", "1": "Deduct" } },
    height: { label: "Room height", type: "number" },
  },
  items: [{ id: "walls", label: "Walls" }],
  derived: [{ id: "rebar", label: "Reinforcement" }],
};

describe("describeProblem", () => {
  it("names the question by its label and links to it", () => {
    const shown = describeProblem(
      { code: "answer_out_of_range", params: { question: "height", value: 2, min: 0, max: 1 }, message: "slot height: answer 2 is outside the allowed range 0..1" },
      { kind: "rule_set", doc: rules },
      t,
    );
    expect(shown.text).toBe("Your answer to “Room height” (2) is outside the allowed range: 0 to 1.");
    expect(shown.focus).toEqual({ question: "height" });
  });

  it("writes a one-sided range and the parent's labels for a rule set built on another", () => {
    const shown = describeProblem({ code: "answer_out_of_range", params: { question: "height", value: -1, min: 0, max: null }, message: "m" }, { kind: "rule_set", doc: {}, parent: rules }, t);
    expect(shown.text).toBe("Your answer to “Room height” (-1) is outside the allowed range: at least 0.");
  });

  it("writes a choice's answers by their labels", () => {
    const shown = describeProblem({ code: "answer_not_option", params: { question: "wall_opening_mode", value: 2, options: [0, 1] }, message: "m" }, { kind: "rule_set", doc: rules }, t);
    expect(shown.text).toBe("Your answer to “Openings in walls” (2) isn't one of its answers: Keep, Deduct.");
  });

  it("links a formula to its item and the part it is in", () => {
    const shown = describeProblem(
      { code: "formula_syntax", params: { id: "walls", collection: "items", path: "items[walls].quantity.expr", problem: "Unexpected '*'" }, message: "m" },
      { kind: "rule_set", doc: rules },
      t,
    );
    expect(shown.text).toBe("A formula in “Walls” can't be read: Unexpected '*'");
    expect(shown.focus).toEqual({ item: "walls", part: "how" });
  });

  it("names a code by its title and a name rule by its name", () => {
    const items = { codeList: { codes: [{ code: "A1", title: "Walls" }] } };
    expect(describeProblem({ code: "code_duplicate", params: { code: "A1" }, message: "m" }, { kind: "classification", doc: items }, t)).toEqual({
      text: "The code A1 Walls appears more than once.",
      focus: { code: "A1" },
    });
    const names = { terms: [], entries: [{ id: "e1", term: "brick", match: { exact: ["Opeka", "Brick"] } }] };
    expect(describeProblem({ code: "entry_meaning_unknown", params: { entry: "e1", meaning: "brick" }, message: "m" }, { kind: "dictionary", doc: names }, t)).toEqual({
      text: "The name rule for “Opeka” points to a meaning that doesn't exist (brick).",
      focus: { name: "Opeka" },
    });
  });

  it("shows the engine's English for an unknown code or a problem without one", () => {
    expect(describeProblem({ code: "something_new", params: {}, message: "engine words" }, { kind: "rule_set", doc: rules }, t)).toEqual({ text: "engine words" });
    expect(describeProblem({ message: "engine words" }, { kind: "rule_set", doc: rules }, t)).toEqual({ text: "engine words" });
  });

  it("has no link for a problem without a place", () => {
    expect(describeProblem({ code: "extends_loop", params: {}, message: "m" }, { kind: "rule_set", doc: rules }, t).focus).toBeUndefined();
  });
});

describe("withDetails", () => {
  it("uses the details only when there is one per problem", () => {
    const details = [{ code: "x", params: {}, message: "a" }];
    expect(withDetails(["a"], details)).toBe(details);
    expect(withDetails(["a", "b"], details)).toEqual([{ message: "a" }, { message: "b" }]);
    expect(withDetails(["a"], null)).toEqual([{ message: "a" }]);
  });
});

describe("entryName", () => {
  it("takes the first text an entry matches, not a pattern", () => {
    expect(entryName({ match: { contains: "beton" } })).toBe("beton");
    expect(entryName({ match: { regex: "^b" } })).toBeUndefined();
  });
});
