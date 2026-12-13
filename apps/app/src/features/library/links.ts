"use client";

import { useSearchParams } from "next/navigation";

/**
 * Deep links into the Library editors (DEC-418): a line's text, item and unit are decided in three editors, and the
 * line detail, the BoQ's Inputs tab and the help link to the very field. Beside `?question=` and `?tab=`:
 * `?item={ruleId}&part=…` (rule set › BoQ items), `?code={code}` (item list › that code), `?name={raw}` and
 * `?meaning={termId}` (names).
 */
export type LibraryLinkKind = "rule_set" | "classification" | "dictionary";
export type ItemPart = "what" | "how" | "split" | "text";

export type LibraryFocus = {
  tab?: string;
  question?: string;
  item?: string;
  part?: ItemPart;
  code?: string;
  name?: string;
  meaning?: string;
};

const KEYS = ["tab", "question", "item", "part", "code", "name", "meaning"] as const;

export function libraryHref(orgSlug: string, kind: LibraryLinkKind, presetId: string, focus: LibraryFocus = {}): string {
  const query = new URLSearchParams();
  for (const key of KEYS) {
    const value = focus[key];
    if (value) query.set(key, value);
  }
  const qs = query.toString();
  return `/${orgSlug}/library/${kind}/${presetId}${qs ? `?${qs}` : ""}`;
}

/** The focus a link asked for, read by the editors. */
export function useLibraryFocus(): LibraryFocus {
  const params = useSearchParams();
  const part = params.get("part");
  return {
    tab: params.get("tab") ?? undefined,
    question: params.get("question") ?? undefined,
    item: params.get("item") ?? undefined,
    part: part === "what" || part === "how" || part === "split" || part === "text" ? part : undefined,
    code: params.get("code") ?? undefined,
    name: params.get("name") ?? undefined,
    meaning: params.get("meaning") ?? undefined,
  };
}
