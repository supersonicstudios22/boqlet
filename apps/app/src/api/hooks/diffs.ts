"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import type { operations, Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { jobError, waitForJob } from "@/api/jobs";

export type RunDiff = Schemas["RunDiff"];
export type LineChange = Schemas["LineChange"];
export type ElementChange = Schemas["ElementChange"];


/**
 * F08 §3: the change report of `toRunId` against `fromRunId`. `POST /runs/{to}/compare` answers the
 * cached diff (200) or starts a `diff` job (202); then the job is asked until it names its diff. A diff
 * never changes, so it is cached for the session.
 */
export function useDiff(toRunId: string | undefined, fromRunId: string | undefined) {
  return useQuery({
    queryKey: keys.diff(toRunId ?? "none", fromRunId ?? "none"),
    enabled: !!toRunId && !!fromRunId && toRunId !== fromRunId,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      const res = await api.POST("/runs/{runId}/compare", { params: { path: { runId: toRunId! } }, body: { againstRunId: fromRunId! } });
      if (res.response.status === 200) return res.data as RunDiff;
      const job = await waitForJob(res.data as unknown as Schemas["Job"], { what: "comparison" });
      const diffId = (job.output as { diffId?: string } | undefined)?.diffId;
      if (job.status !== "succeeded" || !diffId) throw jobError(job, "comparison failed");
      return (await api.GET("/diffs/{diffId}", { params: { path: { diffId } } })).data!;
    },
  });
}

/** Every line change of a diff (paged; filtering happens in the browser, the report is small). */
export function useDiffLines(diffId: string | undefined) {
  return useQuery({
    queryKey: keys.diffLines(diffId ?? "none"),
    enabled: !!diffId,
    staleTime: Infinity,
    queryFn: async () => {
      const items: LineChange[] = [];
      let cursor: string | undefined;
      do {
        const page = (await api.GET("/diffs/{diffId}/lines", { params: { path: { diffId: diffId! }, query: { limit: 1000, ...(cursor ? { cursor } : {}) } } })).data!;
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
  });
}

/** The Changes tab's filters, applied by the server on a large report (review E-30b). */
export type DiffLineQuery = Omit<NonNullable<operations["listDiffLines"]["parameters"]["query"]>, "cursor" | "limit" | "lineKey">;
const DIFF_PAGE = 500;
/**
 * The first page is smaller (review G-004): it is what the tab waits for, and 500 rows took 0.3-0.6 s to render on a
 * loaded machine (the change report's first lines were 3.4 s on GitHub's runner); "Show more" reads 500 at a time.
 */
export const DIFF_FIRST_PAGE = 100;

/**
 * A large report's lines a page at a time, filtered on the server as the Changes tab filters them (review E-30b): the
 * first page (`DIFF_FIRST_PAGE` lines) lists the groups (with `groupBy`), every page the count the filters leave.
 */
export function useDiffLinePages(diffId: string | undefined, query: DiffLineQuery) {
  return useInfiniteQuery({
    queryKey: [...keys.diffLines(diffId ?? "none"), "pages", query],
    enabled: !!diffId,
    staleTime: Infinity,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page: DiffLinesPage) => page.nextCursor ?? undefined,
    queryFn: async ({ pageParam }) =>
      (await api.GET("/diffs/{diffId}/lines", { params: { path: { diffId: diffId! }, query: { limit: pageParam ? DIFF_PAGE : DIFF_FIRST_PAGE, ...query, ...(pageParam ? { cursor: pageParam } : {}) } } })).data!,
  });
}
type DiffLinesPage = operations["listDiffLines"]["responses"]["200"]["content"]["application/json"];

/** How many of a report's lines a filter leaves (one line read): the changed lines the threshold hides (review C-12, E-30b). */
export function useDiffLineCount(diffId: string | undefined, query: DiffLineQuery) {
  return useQuery({
    queryKey: [...keys.diffLines(diffId ?? "none"), "count", query],
    enabled: !!diffId,
    staleTime: Infinity,
    queryFn: async () => (await api.GET("/diffs/{diffId}/lines", { params: { path: { diffId: diffId! }, query: { limit: 1, ...query } } })).data!.total ?? 0,
  });
}

/** A report's changes of these lines only (a picked element's, review E-30b), 100 keys a request. */
export function useDiffLinesFor(diffId: string | undefined, lineKeys: readonly string[]) {
  return useQuery({
    queryKey: [...keys.diffLines(diffId ?? "none"), "for", lineKeys],
    enabled: !!diffId && lineKeys.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      const out: LineChange[] = [];
      for (let i = 0; i < lineKeys.length; i += 100) {
        out.push(...(await api.GET("/diffs/{diffId}/lines", { params: { path: { diffId: diffId! }, query: { limit: 1000, lineKey: lineKeys.slice(i, i + 100) } } })).data!.items);
      }
      return out;
    },
  });
}

export function useDiffElements(diffId: string | undefined) {
  return useQuery({
    queryKey: keys.diffElements(diffId ?? "none"),
    enabled: !!diffId,
    staleTime: Infinity,
    queryFn: async () => {
      const items: ElementChange[] = [];
      let cursor: string | undefined;
      do {
        const page = (await api.GET("/diffs/{diffId}/elements", { params: { path: { diffId: diffId! }, query: { limit: 1000, ...(cursor ? { cursor } : {}) } } })).data!;
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
  });
}

/** The BoQ's working version and saved versions (F09 §3), for choosing what to compare with. */
export function useRevisions(boqId: string, enabled = true) {
  return useQuery({
    queryKey: keys.revisions(boqId),
    enabled,
    queryFn: async () => (await api.GET("/boqs/{boqId}/revisions", { params: { path: { boqId } } })).data!,
  });
}
