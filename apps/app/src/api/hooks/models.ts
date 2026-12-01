"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import type { ModelScope } from "@ifc-boq/types";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { federationKeys } from "@/features/models/disciplines";

export function useModels(projectId: string) {
  return useQuery({
    queryKey: keys.models(projectId),
    enabled: !!projectId,
    queryFn: async () => (await api.GET("/projects/{projectId}/models", { params: { path: { projectId } } })).data!,
  });
}

export function useModel(modelId: string) {
  return useQuery({
    queryKey: keys.model(modelId),
    queryFn: async () => (await api.GET("/models/{modelId}", { params: { path: { modelId } } })).data!,
  });
}

export function useModelVersions(modelId: string) {
  return useQuery({
    queryKey: keys.modelVersions(modelId),
    enabled: !!modelId,
    queryFn: async () => (await api.GET("/models/{modelId}/versions", { params: { path: { modelId } } })).data!,
  });
}

export function useModelVersion(versionId: string) {
  return useQuery({
    queryKey: keys.modelVersion(versionId),
    queryFn: async () => (await api.GET("/model-versions/{versionId}", { params: { path: { versionId } } })).data!,
    // A ready version's content never changes (architecture.md, data layer rule 3); its note and where it is used do
    // (review D-32), and the note editor writes its answer into this cache.
    staleTime: (q) => (q.state.data?.status === "ready" ? 60_000 : 30_000),
  });
}

/** Live progress of a job: the last `job.progress` event, or what `GET /jobs/{id}` says. */
export function useJobProgress(jobId: string | null | undefined) {
  return useQuery({
    queryKey: keys.jobProgress(jobId ?? "none"),
    enabled: !!jobId,
    queryFn: async () => {
      const job = (await api.GET("/jobs/{jobId}", { params: { path: { jobId: jobId! } } })).data!;
      return { stage: job.progress?.stage, pct: job.progress?.pct ?? 0, status: job.status };
    },
  });
}

export function useNames(versionId: string, enabled: boolean) {
  return useQuery({
    queryKey: keys.names(versionId),
    enabled,
    queryFn: async () => (await api.POST("/model-versions/{versionId}/names", { params: { path: { versionId } }, body: {} })).data!,
  });
}

export type ScopePreview = Schemas["ScopePreview"];

/**
 * Review E-32: what each rule of a draft scope selects in a model version, by IFC class (the engine evaluates the
 * selectors, `POST /model-versions/{id}/scope-preview`). The previous answer stays while the next one loads.
 */
export function useScopePreview(versionId: string | null | undefined, scope: ModelScope) {
  const text = JSON.stringify(scope);
  return useQuery({
    queryKey: keys.scopePreview(versionId ?? "none", text),
    enabled: !!versionId,
    staleTime: 60_000,
    retry: false,
    placeholderData: keepPreviousData,
    queryFn: async () => (await api.POST("/model-versions/{versionId}/scope-preview", { params: { path: { versionId: versionId! } }, body: { scope } })).data!,
  });
}

export function usePlans() {
  return useQuery({
    queryKey: keys.plans(),
    staleTime: Infinity,
    queryFn: async () => (await api.GET("/plans")).data!,
  });
}

/**
 * The disciplines the org's federation settings allow (system and org federation presets, their published
 * versions' `doc.disciplines` keys): what a model form offers (TF-128).
 */
export function useFederationDisciplines(orgId: string) {
  return useQuery({
    queryKey: [...keys.presets(orgId), "federation-disciplines"],
    staleTime: 60_000,
    queryFn: async () => {
      const presets = (await api.GET("/orgs/{orgId}/presets", { params: { path: { orgId }, query: { kind: "federation" } } })).data!;
      const versions = await Promise.all(
        presets
          .filter((p) => !p.archived && p.latestPublishedVersion)
          .map(async (p) => (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: p.latestPublishedVersion!.id } } })).data!),
      );
      return federationKeys(versions.map((v) => v.doc));
    },
  });
}
