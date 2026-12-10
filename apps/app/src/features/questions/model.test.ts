import { describe, expect, it } from "vitest";
import type { Question, Term } from "@/api/hooks/decisions";
import { affectsShown, alikeKey, bulkKey, counts, groupAlike, decisionMessage, groupByModel, describeAnswer, elementCount, termLabel, filterQuestions, initialValue, searchTerms, selectable, sortQuestions, splitByEffect, termPath } from "./model";

const decision = (answer: string | number | boolean | null): NonNullable<Question["decision"]> => ({
  id: "d",
  projectId: "p",
  questionId: "q",
  kind: "unknown_name",
  answer,
  decidedAt: "2026-11-13T10:00:00Z",
});

const q = (id: string, extra: Partial<Question> = {}): Question => ({
  id,
  kind: "unknown_name",
  blocking: false,
  message: id,
  answer: { kind: "term", category: "material" },
  answeredAfterRun: false,
  ...extra,
});

const terms: Term[] = [
  { id: "concrete", label: "Concrete", category: "material" },
  { id: "concrete.in_situ", label: "In-situ concrete", category: "material", parent: "concrete" },
  { id: "masonry", label: "Masonry", category: "material" },
  { id: "room", label: "Room", category: "space" },
];
const byId = new Map(terms.map((t) => [t.id, t]));

describe("order (F05 §1)", () => {
  it("puts unanswered first, then blocking, then kind, then the most occurrences", () => {
    const list = [
      q("answered-blocking", { blocking: true, decision: decision("concrete") }),
      q("info-few", { occurrences: 2 }),
      q("info-many", { occurrences: 20 }),
      q("blocking", { blocking: true, occurrences: 1 }),
      q("contradiction", { kind: "contradiction", answer: { kind: "choice", options: [{ value: "a", label: "A" }] } }),
    ];
    expect(sortQuestions(list).map((x) => x.id)).toEqual(["blocking", "contradiction", "info-many", "info-few", "answered-blocking"]);
  });
});

describe("filters and counts", () => {
  const list = [q("a", { blocking: true }), q("b", { decision: decision("concrete"), answeredAfterRun: true }), q("c", { kind: "unmatched", answer: { kind: "rule" } }), q("d", { answeredAfterRun: true })];
  it("filters by kind and answered state", () => {
    expect(filterQuestions(list, { state: "unanswered" }).map((x) => x.id)).toEqual(["a", "c", "d"]);
    expect(filterQuestions(list, { state: "answered" }).map((x) => x.id)).toEqual(["b"]);
    expect(filterQuestions(list, { state: "all", kind: "unmatched" }).map((x) => x.id)).toEqual(["c"]);
  });
  it("always shows a question opened by its id, in its place (review G-012: How it is calculated links to it)", () => {
    expect(filterQuestions(list, { state: "unanswered", focus: "b" }).map((x) => x.id)).toEqual(["a", "b", "c", "d"]);
    expect(filterQuestions(list, { state: "answered", kind: "unmatched", focus: "a" }).map((x) => x.id)).toEqual(["a"]);
    expect(filterQuestions(list, { state: "answered", focus: "gone" }).map((x) => x.id)).toEqual(["b"]);
    expect(filterQuestions(list, { state: "answered", focus: null }).map((x) => x.id)).toEqual(["b"]);
  });
  it("counts open, blocking and answers not applied yet (a cleared answer counts too)", () => {
    expect(counts(list)).toEqual({ unanswered: 3, blocking: 1, modelsToCheck: 0, notApplied: 2 });
  });
  it("counts open federation questions that don't block, to check (review A-19)", () => {
    const choice = { kind: "choice" as const, options: [{ value: "both", label: "Both" }] };
    const fed = [q("o1", { kind: "overlap", answer: choice }), q("o2", { kind: "overlap", blocking: true, answer: choice }),
      q("d1", { kind: "duplicate_conflict", answer: choice }), q("d2", { kind: "duplicate_conflict", answer: choice, decision: decision("structure") }), q("u", { kind: "unmatched", answer: { kind: "rule" } })];
    expect(counts(fed).modelsToCheck).toBe(2);
  });
});

describe("bulk answers (F05 edge cases)", () => {
  it("keeps one kind and one answer control in a selection", () => {
    const material = q("m1");
    const space = q("s1", { answer: { kind: "term", category: "space" } });
    const choiceA = q("c1", { kind: "contradiction", answer: { kind: "choice", options: [{ value: "reported", label: "R" }, { value: "geometry", label: "G" }] } });
    const choiceB = q("c2", { kind: "overlap", answer: { kind: "choice", options: [{ value: "reported", label: "R" }, { value: "geometry", label: "G" }] } });
    expect(selectable([], space)).toBe(true);
    expect(selectable([material], q("m2"))).toBe(true);
    expect(selectable([material], space)).toBe(false);
    expect(selectable([choiceA], choiceB)).toBe(false);
    expect(bulkKey(material)).toBe("unknown_name/term:material");
  });
});

describe("initial value (F05 §4)", () => {
  it("prefers the decision, then a suggestion that fits the control", () => {
    const choice = { kind: "choice" as const, options: [{ value: "reported", label: "R", recommended: true }, { value: "geometry", label: "G" }] };
    expect(initialValue(q("x", { answer: choice, suggestion: "reported" }))).toEqual({ value: "reported", suggested: true });
    expect(initialValue(q("x", { answer: choice, suggestion: "both" }))).toEqual({ value: undefined, suggested: false });
    expect(initialValue(q("x", { answer: choice, suggestion: "reported", decision: decision(null) }))).toEqual({ value: null, suggested: false });
  });
});

describe("answers as text", () => {
  it("names terms by their path, options by their label, and marks the special answers", () => {
    expect(termPath("concrete.in_situ", byId)).toEqual(["Concrete", "In-situ concrete"]);
    expect(describeAnswer("concrete.in_situ", { kind: "term" }, { terms: byId })).toEqual({ text: "Concrete › In-situ concrete" });
    expect(describeAnswer("gone.term", { kind: "term" }, { terms: byId })).toEqual({ text: "gone.term" });
    expect(describeAnswer("geometry", { kind: "choice", options: [{ value: "geometry", label: "Use the geometry" }] })).toEqual({ text: "Use the geometry" });
    expect(describeAnswer(null, { kind: "term" })).toEqual({ special: "dismissed" });
    expect(describeAnswer("flag", { kind: "number", unit: "m" })).toEqual({ special: "flag" });
    expect(describeAnswer("exclude", { kind: "rule" })).toEqual({ special: "exclude" });
    expect(describeAnswer("C.10", { kind: "code", system: "acme" }, { codes: new Map([["C.10", "Concrete"]]) })).toEqual({ text: "C.10 Concrete" });
    expect(describeAnswer(2.5, { kind: "number", unit: "m" })).toEqual({ text: "2.5" });
  });
});

describe("term search", () => {
  it("matches labels, ids and broader terms, within a category", () => {
    expect(searchTerms(terms, "situ").map((t) => t.id)).toEqual(["concrete.in_situ"]);
    expect(searchTerms(terms, "concrete").map((t) => t.id)).toEqual(["concrete", "concrete.in_situ"]);
    expect(searchTerms(terms, "", "space").map((t) => t.id)).toEqual(["room"]);
    expect(searchTerms(terms, "concrete in-situ").map((t) => t.id)).toEqual(["concrete.in_situ"]);
  });
});

describe("review C-15: questions with no effect, one count", () => {
  it("moves questions that change nothing to the information group, keeping the order", () => {
    const list = [q("a"), q("b", { noEffect: true }), q("c", { blocking: true }), q("d", { noEffect: true })];
    const { main, info } = splitByEffect(list);
    expect(main.map((x) => x.id)).toEqual(["a", "c"]);
    expect(info.map((x) => x.id)).toEqual(["b", "d"]);
  });

  it("lists questions the firm's settings answered on their own, answered, never open (review E-46)", () => {
    const list = [q("a"), q("s", { settingsAnswer: "geometry" }), q("i", { noEffect: true })];
    const { main, info, settings } = splitByEffect(list);
    expect([main.map((x) => x.id), info.map((x) => x.id), settings.map((x) => x.id)]).toEqual([["a"], ["i"], ["s"]]);
    expect(counts(list).unanswered).toBe(2);
  });

  it("counts distinct elements when the engine names them, else the occurrences", () => {
    expect(elementCount(q("a", { guids: ["g1", "g2", "g1"], occurrences: 5 }))).toBe(2);
    expect(elementCount(q("b", { occurrences: 3 }))).toBe(3);
    expect(elementCount(q("c"))).toBeUndefined();
  });
});

describe("review C-16: terms found by their other words", () => {
  const seed: Term[] = [
    { id: "membrane", label: "Membrane", category: "material" },
    { id: "membrane.damp_proof", label: "Damp-proof course / membrane", category: "material", parent: "membrane", labels: { de: "Feuchtigkeitssperre" }, aliases: ["dpc", "damp proofing"] },
    { id: "finish.laminate", label: "Laminate", category: "material", aliases: ["Laminat"] },
    { id: "bituminous", label: "Bituminous material: asphalt, macadam", category: "material", aliases: ["bitumen"] },
    { id: "wall.external", label: "External wall", category: "element_type", aliases: ["ext"] },
  ];
  it("matches aliases, translations and accent-folded words", () => {
    expect(searchTerms(seed, "damp").map((t) => t.id)).toEqual(["membrane.damp_proof"]);
    expect(searchTerms(seed, "DPC").map((t) => t.id)).toEqual(["membrane.damp_proof"]);
    expect(searchTerms(seed, "feuchtigkeit").map((t) => t.id)).toEqual(["membrane.damp_proof"]);
    expect(searchTerms(seed, "laminat").map((t) => t.id)).toEqual(["finish.laminate"]);
    expect(searchTerms(seed, "bitumen").map((t) => t.id)).toEqual(["bituminous"]);
    expect(searchTerms(seed, "ext", "element_type").map((t) => t.id)).toEqual(["wall.external"]);
    expect(searchTerms([{ id: "x", label: "Béton", category: "material" }], "beton").map((t) => t.id)).toEqual(["x"]);
  });
  it("labels a term in the user's language when the dictionary has it", () => {
    expect(termLabel(seed[1]!, "de")).toBe("Feuchtigkeitssperre");
    expect(termLabel(seed[1]!, "de-AT")).toBe("Feuchtigkeitssperre");
    expect(termLabel(seed[1]!, "fr")).toBe("Damp-proof course / membrane");
    expect(termLabel(seed[1]!)).toBe("Damp-proof course / membrane");
  });
});

describe("review C-18: a decision reads like its question", () => {
  it("renders the stored question's code and params, the summary as the fallback, the id last", () => {
    const params = { field: "material", raw: "Alu", count: 2, blocking: true };
    expect(decisionMessage({ questionId: "name:material:Alu", summary: "What is 'Alu' (material)?", questionCode: "question.unknown_name", questionParams: params })).toEqual({
      code: "question.unknown_name", params, message: "What is 'Alu' (material)?",
    });
    expect(decisionMessage({ questionId: "name:material:Alu" })).toEqual({ code: null, params: null, message: "name:material:Alu" });
  });
});

describe("review C-19: questions by model", () => {
  const list = [q("arch", { modelIds: ["a"] }), q("both", { modelIds: ["a", "s"] }), q("str", { modelIds: ["s"] }), q("code")];
  it("filters by a model of the run", () => {
    expect(filterQuestions(list, { state: "all", model: "s" }).map((x) => x.id)).toEqual(["both", "str"]);
    expect(filterQuestions(list, { state: "all" })).toHaveLength(4);
  });
  it("groups in the run's model order, several and none last", () => {
    expect(groupByModel(list, ["s", "a"]).map((g) => [g.model, g.questions.map((x) => x.id)])).toEqual([
      ["s", ["str"]], ["a", ["arch"]], ["several", ["both"]], ["none", ["code"]],
    ]);
  });
});

describe("alike questions (review E-08)", () => {
  const choice = { kind: "choice" as const, options: [{ value: "architecture", label: "A" }, { value: "structure", label: "S" }] };
  const pile = (guid: string, extra: Partial<Question> = {}) =>
    q(`duplicate_conflict:${guid}`, { kind: "duplicate_conflict", answer: choice, params: { ifcClass: "IfcPile", name: "600mm Diameter", fields: ["material"], guid }, ...extra });

  it("groups F01's piles (one class, name and differing field) and keeps every id", () => {
    const list = [pile("a"), pile("b"), q("name"), pile("c"), pile("d", { params: { ifcClass: "IfcPile", name: "600mm Diameter", fields: ["volume"], guid: "d" } })];
    const groups = groupAlike(list);
    expect(groups.map((g) => g.map((x) => x.id))).toEqual([
      ["duplicate_conflict:a", "duplicate_conflict:b", "duplicate_conflict:c"],
      ["name"],
      ["duplicate_conflict:d"],
    ]);
  });

  it("never groups name questions or answered ones", () => {
    expect(alikeKey(q("n", { params: { ifcClass: "IfcWall" } }))).toBeUndefined();
    expect(alikeKey(pile("a", { decision: decision("structure") }))).toBeUndefined();
    expect(groupAlike([q("x"), q("y")])).toHaveLength(2);
  });

  it("keeps a type's thickness and volume contradictions apart (the Duplex party wall)", () => {
    const answer = { kind: "choice" as const, options: [{ value: "reported", label: "R" }, { value: "geometry", label: "G" }] };
    const c = (what: string) => q(`contradiction:${what}:IfcWall:Party Wall`, { kind: "contradiction", answer, params: { ifcClass: "IfcWall", typeName: "Party Wall", quantity: what } });
    expect(groupAlike([c("thickness"), c("volume")])).toHaveLength(2);
  });

  it("keeps questions with another answer control apart", () => {
    const other = pile("b", { answer: { kind: "choice", options: [{ value: "architecture", label: "A" }, { value: "services", label: "M" }] } });
    expect(groupAlike([pile("a"), other])).toHaveLength(2);
  });
});

describe("affectsShown (review C-15, G-035)", () => {
  const line = { key: "walls | x", description: "Walls", unit: "m2", quantity: 12 };
  it("lists the lines a question's elements feed, or says they feed none", () => {
    expect(affectsShown(q("a", { guids: ["g1"], affectedLines: [line] }))).toBe("lines");
    expect(affectsShown(q("b", { guids: ["g1"], affectedLines: [] }))).toBe("none");
  });
  it("says nothing for a question that names no elements, as a stale edit's (the API sends it an empty list)", () => {
    const stale = q("stale_override:walls | x:96.38", { kind: "stale_override", params: { lineKey: "walls | x" }, affectedLines: [], guids: [] });
    expect(affectsShown(stale)).toBeUndefined();
    expect(affectsShown(q("orphan:walls | x", { kind: "orphan_override", affectedLines: [] }))).toBeUndefined();
    expect(affectsShown(q("c", { guids: ["g1"] }))).toBeUndefined();
  });
});
