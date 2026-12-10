"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { operations, Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";

export type RunLine = Schemas["RunLine"];
export type LineDetail = Schemas["LineDetail"];
export type LogEntry = Schemas["LogPage"]["items"][number];
/** One of a run's warnings (F06 §8), as `GET /runs/{runId}/warnings` lists them. */
export type RunWarning = NonNullable<Awaited<ReturnType<typeof fetchWarnings>>>[number];

/** A finished run never changes (architecture.md, data layer rule 3). */
const FOREVER = { staleTime: Infinity, gcTime: 10 * 60_000 };

/** Every line of a run in one request (F06 §1: up to 20,000 lines; grouping is client-side). */
export function useLines(runId: string | undefined) {
  return useQuery({
    queryKey: keys.lines(runId ?? "none"),
    enabled: !!runId,
    ...FOREVER,
    queryFn: async () => {
      const items: RunLine[] = [];
      let cursor: string | undefined;
      do {
        const page = (await api.GET("/runs/{runId}/lines", { params: { path: { runId: runId! }, query: { limit: 20000, ...(cursor ? { cursor } : {}) } } })).data!;
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
  });
}

/**
 * Above this many lines the sheet opens grouped on the server (F06 edge cases, review B-19): group rows with their
 * subtotals (BR-63), and a group's lines only when it is opened, page by page.
 */
export const SERVER_GROUPED_ABOVE = 20_000;
const GROUP_PAGE = 500;

export type LineGroup = Schemas["LineGroup"];

/** How many lines a run has, from a one-line page (the sheet decides how to open it). */
export function useLineTotal(runId: string | undefined) {
  return useQuery({
    queryKey: [...keys.lines(runId ?? "none"), "total"],
    enabled: !!runId,
    ...FOREVER,
    queryFn: async () => (await api.GET("/runs/{runId}/lines", { params: { path: { runId: runId! }, query: { limit: 1 } } })).data!.total ?? 0,
  });
}

/**
 * The `/lines` filters (review E-30b): the shared filters the server applies for the server-grouped sheet
 * (`features/boq-sheet/large-sheet.tsx` `serverFilters`). Part of each query's key, so a filter reads again.
 */
export type LineFilterQuery = Omit<NonNullable<operations["listLineKeys"]["parameters"]["query"]>, "groupBy" | "level" | "groupPath">;
const NO_FILTER: LineFilterQuery = {};

/** A run's top-level groups in `system`, with their counts and subtotals, and the count of the lines the filter leaves (server-side, review B-19). */
export function useLineGroups(runId: string, system: string | null, filter: LineFilterQuery = NO_FILTER, enabled = true) {
  return useQuery({
    queryKey: [...keys.lines(runId), "groups", system ?? "", filter],
    enabled: !!system && enabled,
    ...FOREVER,
    queryFn: async () => {
      const page = (await api.GET("/runs/{runId}/lines", { params: { path: { runId }, query: { groupBy: system!, level: 1, ...filter } } })).data!;
      return { groups: page.groups ?? [], total: page.total ?? 0 };
    },
  });
}

/** One group's lines (or, without a system, all lines), a page at a time. */
export function useLinePages(runId: string, system: string | null, groupPath: string | null, enabled = true, filter: LineFilterQuery = NO_FILTER) {
  return useInfiniteQuery({
    queryKey: [...keys.lines(runId), "pages", system ?? "", groupPath ?? "", filter],
    enabled,
    ...FOREVER,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page: Schemas["LinesPage"]) => page.nextCursor ?? undefined,
    queryFn: async ({ pageParam }) =>
      (
        await api.GET("/runs/{runId}/lines", {
          params: {
            path: { runId },
            query: { limit: GROUP_PAGE, ...filter, ...(pageParam ? { cursor: pageParam } : {}), ...(system && groupPath !== null ? { groupBy: system, level: 1, groupPath } : {}) },
          },
        })
      ).data!,
  });
}

/**
 * The keys of a group's lines (or, without one, of every line the filter leaves), in the sheet's order, at most one
 * edit batch (20,000): the server-grouped sheet ticks them without loading the lines (review E-30b).
 */
export async function fetchLineKeys(runId: string, system: string | null, groupPath: string | null, filter: LineFilterQuery = NO_FILTER) {
  return (
    await api.GET("/runs/{runId}/lines/keys", {
      params: { path: { runId }, query: { ...filter, ...(system && groupPath !== null ? { groupBy: system, level: 1, groupPath } : {}) } },
    })
  ).data!;
}

/** Most keys one `/lines/by-keys` request takes. */
export const BY_KEYS = 1000;

/**
 * The run's lines with these keys (review E-30b): what a list naming lines needs (the edits import's review, the
 * Changes tab's viewer), without loading every line of a large run. More than `BY_KEYS` keys go as several requests.
 */
export function useLinesByKeys(runId: string | undefined, lineKeys: readonly string[]) {
  return useQuery({
    queryKey: [...keys.lines(runId ?? "none"), "by-keys", lineKeys],
    enabled: !!runId && lineKeys.length > 0,
    ...FOREVER,
    queryFn: async () => {
      const out: RunLine[] = [];
      for (let i = 0; i < lineKeys.length; i += BY_KEYS) {
        const page = (await api.POST("/runs/{runId}/lines/by-keys", { params: { path: { runId: runId! } }, body: { keys: lineKeys.slice(i, i + BY_KEYS) } })).data!;
        out.push(...page.items);
      }
      return out;
    },
  });
}

/**
 * One line of a run with its trace, for the line detail beside the sheet. A line the run doesn't have (a 404) is the
 * panel's error, shown in it: it never replaces the BoQ page with "Not found" (review G-057).
 */
export function useLine(runId: string | undefined, key: string | null) {
  return useQuery({
    queryKey: keys.line(runId ?? "none", key ?? ""),
    enabled: !!runId && !!key,
    ...FOREVER,
    throwOnError: false,
    queryFn: async () => (await api.GET("/runs/{runId}/lines/by-key", { params: { path: { runId: runId! }, query: { key: key! } } })).data!,
  });
}

const fetchWarnings = async (runId: string) => (await api.GET("/runs/{runId}/warnings", { params: { path: { runId } } })).data!;

export function useWarnings(runId: string | undefined) {
  return useQuery({
    queryKey: keys.warnings(runId ?? "none"),
    enabled: !!runId,
    ...FOREVER,
    queryFn: () => fetchWarnings(runId!),
  });
}

export interface LogFilters {
  stage?: string;
  level?: "info" | "detail" | "warning";
  ruleId?: string;
  lineKey?: string;
  guid?: string;
}

/** The calculation log, paged server-side (F06 §9). */
export function useLog(runId: string | undefined, filters: LogFilters) {
  return useInfiniteQuery({
    queryKey: [...keys.log(runId ?? "none"), filters] as const,
    enabled: !!runId,
    ...FOREVER,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      (await api.GET("/runs/{runId}/log", { params: { path: { runId: runId! }, query: { limit: 200, ...filters, ...(pageParam ? { cursor: pageParam } : {}) } } })).data!,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** A published preset version (immutable): e.g. the rule set a run used, for its slot labels. */
export function usePresetVersion(versionId: string | undefined) {
  return useQuery({
    queryKey: keys.presetVersion(versionId ?? "none"),
    enabled: !!versionId,
    ...FOREVER,
    queryFn: async () => (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: versionId! } } })).data!,
  });
}
