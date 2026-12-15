import type { Schemas } from "@ifc-boq/api";

export type Attribution = Schemas["Attribution"];

const FIELDS: [keyof Attribution, string][] = [
  ["utmSource", "utm_source"],
  ["utmMedium", "utm_medium"],
  ["utmCampaign", "utm_campaign"],
  ["utmContent", "utm_content"],
  ["ref", "ref"],
];

/**
 * Where a visitor came from, as the page's own URL says (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`,
 * `ref`): read from the query when the form is sent, never stored in a cookie or the browser. Each value trimmed, without
 * control characters, at most 100 characters (the API's limit); undefined when the URL has none.
 */
export function attributionFrom(query: URLSearchParams | string): Attribution | undefined {
  const params = typeof query === "string" ? new URLSearchParams(query) : query;
  const result: Attribution = {};
  for (const [field, name] of FIELDS) {
    const value = (params.get(name) ?? "").replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 100).trim();
    if (value) result[field] = value;
  }
  return Object.keys(result).length ? result : undefined;
}

/** An attribution in one line for the admin console: its values in URL order (source / medium / campaign / content / ref). */
export function attributionLabel(attribution: Attribution | null | undefined): string {
  if (!attribution) return "";
  return FIELDS.map(([field]) => attribution[field]).filter(Boolean).join(" / ");
}
