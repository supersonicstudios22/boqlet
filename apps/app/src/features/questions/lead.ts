import type { EngineMessage } from "@/i18n/engine-message";

/**
 * A question's lead and its options' results in plain words (ease-of-use plan F9, §6 Questions): the row leads with
 * the decision ("Counted twice: 4 elements … Which line should hold them?"), the engine's full text (percentages,
 * priorities) goes under Details, and each answer option says what it does to the lines. Pure; the texts are
 * `questions.lead.{key}` and `questions.options.{key}.{label|result}`.
 */

export type MessageValues = Record<string, string | number>;

/** What the values need from the UI: a list in the reader's language, a unit symbol. */
export interface LeadHelpers {
  list: (items: string[]) => string;
  unit: (unit: string) => string;
}

/** The params each lead needs (a run from an older engine without them keeps the engine's text as the lead). */
const REQUIRED: Record<string, readonly string[]> = {
  unknown_name: ["raw", "field"],
  unmatched: ["count", "ifcClass"],
  contradiction: ["count", "ifcClass", "quantity"],
  contradiction_external: ["count", "ifcClass", "says", "isExternal"],
  contradiction_material: ["count", "ifcClass", "nameMaterial", "materials"],
  double_claim: ["count", "ifcClass", "rules"],
  unclassified: ["system", "description"],
  classification_conflict: ["system", "description"],
  missing_data: ["rule", "name", "unit"],
  orphan_override: [],
  stale_override: ["description"],
  overlap: ["count", "ifcClass", "first", "second"],
  duplicate_conflict: ["count", "ifcClass"],
  alignment: ["model", "reference"],
};

/** The catalogue key of a question code: `question.double_claim` → `double_claim`. */
export function messageKey(code: string | null | undefined): string | undefined {
  return code?.startsWith("question.") ? code.slice("question.".length) : undefined;
}

const given = (v: unknown) => (v === null || v === undefined || v === "" ? "false" : "true");

/** A question's params as ICU values, with what the leads and options select on. */
export function leadValues(params: Record<string, unknown> | null | undefined, h: LeadHelpers): MessageValues {
  const p = params ?? {};
  const out: MessageValues = {};
  for (const [name, v] of Object.entries(p)) {
    if (v === null || v === undefined) out[name] = "";
    else if (typeof v === "number") out[name] = v;
    else if (typeof v === "boolean") out[name] = v ? "true" : "false";
    else if (Array.isArray(v)) out[name] = h.list(v.map(String));
    else if (typeof v === "string") out[name] = name === "unit" ? h.unit(v) : v;
  }
  const ruleCount = Array.isArray(p.rules) ? p.rules.length : 0;
  const description = typeof p.description === "string" && p.description ? p.description : String(p.lineKey ?? "");
  const subject = typeof p.typeName === "string" ? p.typeName : p.name;
  return {
    ...out,
    ruleCount,
    others: Math.max(ruleCount - 1, 0),
    description,
    // a type or element name to quote, when the engine gave one
    named: given(subject),
    subject: typeof subject === "string" ? subject : "",
    general: p.general === true ? "true" : "false",
    against: p.against === "host" ? "host" : "name",
    quantity: typeof p.quantity === "string" ? p.quantity : "",
    field: typeof p.field === "string" ? p.field : "",
  };
}

/** The lead of a question (`questions.lead.{key}`), or nothing when the catalogue has none for it or a param is missing. */
export function questionLead(m: Pick<EngineMessage, "code" | "params">, h: LeadHelpers): { key: string; values: MessageValues } | undefined {
  const key = messageKey(m.code);
  const required = key ? REQUIRED[key] : undefined;
  if (!key || !required) return undefined;
  const p = m.params ?? {};
  if (required.some((name) => p[name] === undefined || p[name] === null)) return undefined;
  return { key, values: leadValues(p, h) };
}

/**
 * An answer option in words (`questions.options.{key}.label` and `.result`): what it chooses and what it does to the
 * lines. A double claim's rule options are by position (the engine lists the rules' labels in the options' order); a
 * model's name is an overlap's or a copy conflict's option. Nothing for an option the catalogue doesn't know.
 */
export function optionText(m: Pick<EngineMessage, "code" | "params">, value: string, index: number, h: LeadHelpers): { key: string; values: MessageValues } | undefined {
  const code = messageKey(m.code);
  if (!code) return undefined;
  const values = leadValues(m.params, h);
  // the firm's resolution settings ask the contradiction's choice again
  const group = code === "settings_answered" || code === "settings_for_project" ? "contradiction" : code;
  if (group === "double_claim") {
    if (value === "both") return { key: "double_claim.both", values };
    const rules = Array.isArray(m.params?.rules) ? (m.params.rules as unknown[]).map(String) : [];
    return { key: "double_claim.rule", values: { ...values, rule: rules[index] ?? value } };
  }
  if (group === "overlap") return value === "both" ? { key: "overlap.both", values } : { key: "overlap.model", values: { ...values, model: value } };
  if (group === "duplicate_conflict") return { key: "duplicate_conflict.model", values: { ...values, model: value } };
  return { key: `${group}.${value}`, values };
}
