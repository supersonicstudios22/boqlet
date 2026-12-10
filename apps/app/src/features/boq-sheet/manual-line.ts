/** Pure helpers of the manual-line dialog (review D-37). */
import type { CodeEntry } from "./edits";

/** Review D-37: `line("key")` as the engine reads it (expr.py string escapes). */
export const lineRef = (key: string) => `line("${key.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}")`;

/**
 * Review D-37, item templates: a code's item text (without blanks, which a manual line can't fill) or its title,
 * and its unit when the dialog offers it. Classification only labels: this fills the form, the person saves it.
 */
export function templateFrom(code: CodeEntry | undefined, units: readonly string[]): { description?: string; unit?: string } {
  if (!code) return {};
  const text = code.description && !code.description.includes("{") ? code.description : code.title;
  return { ...(text ? { description: text } : {}), ...(code.unit && units.includes(code.unit) ? { unit: code.unit } : {}) };
}
