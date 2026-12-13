import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import en from "../../../messages/en/questions.json";
import sr from "../../../messages/sr/questions.json";
import { leadValues, messageKey, optionText, questionLead } from "./lead";

const h = { list: (items: string[]) => items.join(" and "), unit: (u: string) => (u === "m3" ? "m³" : u) };
const say = (messages: unknown, locale: string, ns: "questions.lead" | "questions.options") =>
  createTranslator({ locale, messages: { questions: messages } as never, namespace: ns as never }) as unknown as (key: string, values: Record<string, string | number>) => string;

const doubleClaim = { code: "question.double_claim", params: { count: 4, ifcClass: "Slabs and floors", name: "Floor 200", claim: "body", rules: ["Slabs", "Floors"] } };

describe("question leads (plan F9)", () => {
  it("keys a lead by the question's code, and none without one", () => {
    expect(messageKey("question.double_claim")).toBe("double_claim");
    expect(messageKey("double_count")).toBeUndefined();
    expect(questionLead({ code: "question.settings_answered", params: {} }, h)).toBeUndefined();
    expect(questionLead({ code: null, params: {} }, h)).toBeUndefined();
  });

  it("needs the params its text reads (an older run keeps the engine's text)", () => {
    expect(questionLead({ code: "question.double_claim", params: { count: 4 } }, h)).toBeUndefined();
    expect(questionLead(doubleClaim, h)?.values).toMatchObject({ count: 4, rules: "Slabs and Floors", ruleCount: 2, others: 1, named: "true", subject: "Floor 200" });
  });

  it("leads a double claim with the decision", () => {
    const lead = questionLead(doubleClaim, h)!;
    expect(say(en, "en", "questions.lead")(lead.key, lead.values)).toBe(
      "Counted twice: 4 elements (Slabs and floors “Floor 200”) fall under both Slabs and Floors. Which line should hold them?",
    );
  });

  it("an edit's line by its description, else its key; units as symbols", () => {
    expect(leadValues({ lineKey: "k1" }, h).description).toBe("k1");
    expect(leadValues({ unit: "m3", rule: "Walls" }, h)).toMatchObject({ unit: "m³", rule: "Walls" });
  });
});

describe("answer options say their result", () => {
  it("a double claim's rule options by position, and both", () => {
    expect(optionText(doubleClaim, "r-floors", 1, h)).toMatchObject({ key: "double_claim.rule", values: { rule: "Floors" } });
    expect(optionText(doubleClaim, "both", 2, h)?.key).toBe("double_claim.both");
  });

  it("an overlap's model, a settings question as the contradiction's choice", () => {
    expect(optionText({ code: "question.overlap", params: {} }, "ARC", 0, h)).toMatchObject({ key: "overlap.model", values: { model: "ARC" } });
    expect(optionText({ code: "question.settings_answered", params: { quantity: "volume" } }, "geometry", 0, h)?.key).toBe("contradiction.geometry");
    expect(optionText({ code: null }, "x", 0, h)).toBeUndefined();
  });
});

describe("every lead and option formats in both languages", () => {
  const params: Record<string, Record<string, unknown>> = {
    unknown_name: { raw: "Beton C25", field: "material", general: false },
    unmatched: { count: 3, ifcClass: "Walls", name: null },
    contradiction: { count: 2, ifcClass: "Walls", typeName: "W1", quantity: "thickness" },
    contradiction_external: { count: 2, ifcClass: "Walls", typeName: "W1", says: "external", isExternal: false, against: "host" },
    contradiction_material: { count: 2, ifcClass: "Walls", typeName: "W1", nameMaterial: "brick", materials: ["concrete"] },
    double_claim: doubleClaim.params,
    unclassified: { system: "Items", description: "Walls" },
    classification_conflict: { system: "Items", description: "Walls", rules: ["a", "b"], priority: 7 },
    missing_data: { rule: "Walls", name: "W1", reason: "no area", unit: "m2" },
    orphan_override: { lineKey: "k1" },
    stale_override: { description: "Walls", unit: "m2" },
    overlap: { count: 2, ifcClass: "Walls", first: "ARC", second: "STR" },
    duplicate_conflict: { count: 2, ifcClass: "Walls", name: "W1" },
    alignment: { model: "STR", reference: "ARC" },
  };
  for (const [locale, messages] of [["en", en], ["sr", sr]] as const) {
    it(locale, () => {
      const lead = say(messages, locale, "questions.lead");
      const option = say(messages, locale, "questions.options");
      for (const [key, p] of Object.entries(params)) {
        const l = questionLead({ code: `question.${key}`, params: p }, h);
        expect(l, key).toBeDefined();
        expect(lead(l!.key, l!.values)).not.toMatch(/[{}]|questions\./);
      }
      for (const [group, opts] of Object.entries(messages.options)) {
        for (const [name, texts] of Object.entries(opts as Record<string, Record<string, string>>)) {
          for (const part of Object.keys(texts)) {
            const values = { ...leadValues(params[group] ?? params.contradiction, h), rule: "Slabs", model: "ARC" };
            expect(option(`${group}.${name}.${part}`, values), `${group}.${name}.${part}`).not.toMatch(/[{}]|questions\./);
          }
        }
      }
    });
  }
});
