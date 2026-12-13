"use client";

import type { Decision } from "@/api/hooks/decisions";
import { useLibraryPresets, type Preset as LibraryPreset } from "@/api/hooks/library";

type Preset = Pick<LibraryPreset, "id" | "layer" | "archived" | "defaultForNewProjects">;

/**
 * The raw name a name answer answers (`unknown_name`): the question's `raw` param, else the part of its content-built
 * id `name:{field}:{raw}` after the field (the raw name may itself hold a colon). Undefined for any other kind.
 */
export function rawNameOf(d: Pick<Decision, "kind" | "questionId" | "questionParams">): string | undefined {
  if (d.kind !== "unknown_name") return undefined;
  const raw = (d.questionParams as Record<string, unknown> | undefined)?.raw;
  if (typeof raw === "string" && raw) return raw;
  const match = /^name:[^:]*:(.+)$/s.exec(d.questionId);
  return match?.[1];
}

/** The firm's own Names (dictionary) a new meaning goes into: the one new projects get, else the first; not archived. */
export function pickFirmNames<T extends Preset>(presets: readonly T[] | undefined): T | undefined {
  const own = (presets ?? []).filter((p) => p.layer === "org" && !p.archived);
  return own.find((p) => p.defaultForNewProjects) ?? own[0];
}

/** DEC-418: the firm's Names for "Make a new meaning…" links; undefined while loading, or when the firm has none. */
export function useFirmNames(orgId: string) {
  const presets = useLibraryPresets(orgId, undefined, { kind: "dictionary" });
  return pickFirmNames(presets.data);
}
