/**
 * The words of a line text's pills (template.ts), as plain functions so the item sentences (rule-set/item-story.tsx)
 * and the template editor say the same: "Family name (when filled in)", "Storey (when “Lines per storey” is yes)",
 * "Element kind", "Type name (when the type has no name of yours)". Strings: `library.fields.template`.
 */
import type { Param } from "@ifc-boq/types";
import type { Lexicon } from "../lib/readable";
import type { Pill, PillValue } from "./template";

type Translate = ((key: string, values?: Record<string, string | number>) => string) & { has: (key: string) => boolean };

export interface PillWordsDeps {
  /** `library.fields.template` */
  t: Translate;
  nameLabel: (name: string) => string;
  prose: (expr: string, lex: Lexicon) => string;
  lex: Lexicon;
  slots: Record<string, Param>;
  /** Labels of names the caller words itself (an item text's unit and quantity). */
  own?: (path: string) => string | undefined;
}

export function makePillWords({ t, nameLabel, prose, lex, slots, own }: PillWordsDeps) {
  const slotLabel = (n: string) => slots[n]?.label || slots[n]?.question || n.replace(/_/g, " ");
  const valueLabel = (v: PillValue): string => {
    if (v.kind === "literal") return t("literal", { text: v.text });
    const base =
      own?.(v.path) ??
      (v.path.startsWith("p.") ? slotLabel(v.path.slice(2))
      : v.label && v.path === "ifc_class" ? t("names.ifc_class")
      : v.path !== "ifc_class" && t.has(`names.${v.path}`) ? t(`names.${v.path}`)
      : nameLabel(v.path));
    return v.mm ? t("inMm", { label: base }) : base;
  };
  const conditions = (p: Pill): string[] => [
    ...(p.skipEmpty ? [t("filled")] : []),
    ...(p.when ? [t("when", { question: slotLabel(p.when) })] : []),
    ...(p.noOwnName ? [t("noOwnName")] : []),
  ];
  const pillText = (p: Pill) => {
    const conds = conditions(p);
    return conds.length ? t("pill", { label: valueLabel(p.value), conds: conds.join(t("condSep")) }) : valueLabel(p.value);
  };
  /** A blank that isn't a pill, in words. */
  const formulaWords = (expr: string) => prose(expr, lex);
  const formulaText = (expr: string) => t("formula", { text: formulaWords(expr) });
  return { slotLabel, valueLabel, conditions, pillText, formulaWords, formulaText };
}

export type PillWords = ReturnType<typeof makePillWords>;
