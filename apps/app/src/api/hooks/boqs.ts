"use client";

import { useState } from "react";
import { useIsMutating, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { useOrgScope } from "@/features/orgs/org-context";
import { readOnly } from "@/lib/permissions";
import { keys } from "@/api/keys";
import { idempotencyHeaders, scopeAfter } from "@/api/idempotency";

export type Boq = Schemas["Boq"];
export type Revision = Schemas["BoqRevision"];
export type RevisionInputs = Schemas["RevisionInputs"];
export type Run = Schemas["Run"];
export type Preset = Schemas["Preset"];
export type PresetKind = Schemas["PresetKind"];

/**
 * The project's BoQs. The API leaves archived ones out unless asked: the BoQs list asks for them
 * (`includeArchived`) to offer "Show archived" (QA BUG-007); every other reader wants only the live ones.
 * Both keys start with `keys.boqs(projectId)`, so one invalidation refreshes both.
 */
export function useBoqs(projectId: string, options?: { includeArchived?: boolean }) {
  const includeArchived = options?.includeArchived === true;
  return useQuery({
    queryKey: includeArchived ? [...keys.boqs(projectId), "with-archived"] : keys.boqs(projectId),
    queryFn: async () =>
      (await api.GET("/projects/{projectId}/boqs", { params: { path: { projectId }, query: includeArchived ? { includeArchived: true } : {} } })).data!,
  });
}

export function useBoq(boqId: string) {
  const suspended = useOrgScope()?.org.status === "suspended";
  return useQuery({
    queryKey: keys.boq(boqId),
    queryFn: async () => (await api.GET("/boqs/{boqId}", { params: { path: { boqId } } })).data!,
    // Review C-46: a suspended org's BoQ is read-only in the app as it is in the API.
    select: suspended ? (boq) => ({ ...boq, currentRevision: { ...boq.currentRevision, permissions: readOnly(boq.currentRevision.permissions) } }) : undefined,
  });
}

/** One run (a finished run never changes). */
export function useRun(runId: string | undefined) {
  return useQuery({
    queryKey: keys.run(runId ?? "none"),
    enabled: !!runId,
    staleTime: (q) => (q.state.data && q.state.data.status !== "queued" && q.state.data.status !== "running" ? Infinity : 0),
    queryFn: async () => (await api.GET("/runs/{runId}", { params: { path: { runId: runId! } } })).data!,
  });
}

export function useRuns(revisionId: string | undefined) {
  return useQuery({
    queryKey: keys.runs(revisionId ?? "none"),
    enabled: !!revisionId,
    queryFn: async () => (await api.GET("/revisions/{revisionId}/runs", { params: { path: { revisionId: revisionId! } } })).data!,
  });
}

/** Presets the project may use: system, the org's and the project's own (F04 §2); without a project, the org's and the system's. */
export function usePresets(orgId: string, projectId?: string) {
  return useQuery({
    queryKey: keys.presets(orgId, projectId),
    queryFn: async () => (await api.GET("/orgs/{orgId}/presets", { params: { path: { orgId }, query: projectId ? { projectId } : {} } })).data!,
  });
}

export interface CatalogueEntry {
  preset: Preset;
  version: Schemas["PresetVersionInfo"];
}

/**
 * Every published version of the usable presets, by version id, so a pinned (older) version can
 * be named. One request per preset; there are a handful.
 */
export function usePresetCatalogue(orgId: string, projectId?: string) {
  const presets = usePresets(orgId, projectId);
  const list = presets.data ?? [];
  const versions = useQueries({
    queries: list.map((p) => ({
      queryKey: keys.presetVersions(p.id),
      queryFn: async () => (await api.GET("/presets/{presetId}/versions", { params: { path: { presetId: p.id } } })).data!,
      staleTime: 60_000,
    })),
  });
  // A handful of presets: rebuilt on every render, no memo needed.
  const byVersion = new Map<string, CatalogueEntry>();
  list.forEach((preset, i) => {
    for (const version of versions[i]?.data ?? []) if (version.status === "published") byVersion.set(version.id, { preset, version });
    if (preset.latestPublishedVersion && !byVersion.has(preset.latestPublishedVersion.id)) byVersion.set(preset.latestPublishedVersion.id, { preset, version: preset.latestPublishedVersion });
  });
  const versionsOf = (presetId: string) => (versions[list.findIndex((p) => p.id === presetId)]?.data ?? []).filter((v) => v.status === "published");
  // Review C-42: pickers list examples only after "Show examples" (one toggle per page, `ShowExamples`).
  const [showExamples, setShowExamples] = useState(false);
  return { presets, list, byVersion, versionsOf, showExamples, setShowExamples };
}

/** PATCH /revisions/{id}: changes some inputs; pending changes and the BoQ refresh after. */
export function useUpdateInputs(revisionId: string, boqId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (inputs: Partial<RevisionInputs>) => (await api.PATCH("/revisions/{revisionId}", { params: { path: { revisionId } }, body: { inputs } })).data!,
    // Optimistic: the control shows the change at once; the server's answer (or a rollback) follows.
    onMutate: async (inputs) => {
      const before = client.getQueryData<Boq>(keys.boq(boqId));
      const apply = () => {
        if (!before) return;
        const models = inputs.models?.map((m) => ({ ...m, newerVersionAvailable: before.currentRevision.inputs.models.find((x) => x.modelVersionId === m.modelVersionId)?.newerVersionAvailable ?? null }));
        client.setQueryData<Boq>(keys.boq(boqId), {
          ...before,
          currentRevision: { ...before.currentRevision, inputs: { ...before.currentRevision.inputs, ...inputs, ...(models ? { models } : {}) } },
        });
      };
      // Show the change at once; a refetch in flight is cancelled (so it can't overwrite it), and
      // cancelling reverts the query to its state before that fetch, so the change is applied again.
      apply();
      await client.cancelQueries({ queryKey: keys.boq(boqId) });
      apply();
      return { before };
    },
    onError: (_e, _inputs, context) => {
      if (context?.before) client.setQueryData(keys.boq(boqId), context.before);
    },
    onSettled: () => client.invalidateQueries({ queryKey: keys.boq(boqId) }),
  });
}

const generateKey = (revisionId: string) => ["generate", revisionId] as const;

/**
 * Whether Generate was pressed for this version and its request is still out, wherever it was pressed (the header,
 * the questions tab). The API has the run queued before it answers, and the runs are read again only after: until
 * then the workspace shows the run as starting, not "Not generated yet" (QA BUG-067).
 */
export function useGenerating(revisionId: string): boolean {
  return useIsMutating({ mutationKey: generateKey(revisionId) }) > 0;
}

/**
 * POST /revisions/{id}/runs: a new run; its progress arrives over SSE. `after` is the newest run the caller shows
 * (the failed one behind Retry, the current one behind Regenerate): the run asked for follows it, so it isn't taken
 * for a repeat of the request that made `after` (QA BUG-130).
 */
export function useGenerate(revisionId: string, boqId: string, after?: string) {
  const client = useQueryClient();
  return useMutation({
    mutationKey: generateKey(revisionId),
    mutationFn: async () => (await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId } }, headers: idempotencyHeaders(scopeAfter(`generateRun:${revisionId}`, after)) })).data!,
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: keys.runs(revisionId) }), client.invalidateQueries({ queryKey: keys.boq(boqId) })]);
    },
    onError: () => {},
  });
}
