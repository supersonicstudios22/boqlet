"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { useOrgScope } from "@/features/orgs/org-context";
import { readOnly } from "@/lib/permissions";
import { keys } from "@/api/keys";
import { idempotencyHeaders } from "@/api/idempotency";
import { jobError, waitForJob } from "@/api/jobs";

/** F10 Library: presets, versions, usage and the shell's writes (FE-021). */

export type Preset = Schemas["Preset"];
export type PresetKind = Schemas["PresetKind"];
export type PresetLayer = Schemas["PresetLayer"];
export type PresetVersionInfo = Schemas["PresetVersionInfo"];
export type PresetVersion = Schemas["PresetVersion"];
export type PresetCreate = Schemas["PresetCreate"];

export interface PresetFilters {
  kind?: PresetKind;
  layer?: PresetLayer;
  includeArchived?: boolean;
}

/** The Library's list: system plus the org's presets, or a project's own with `projectId`. */
export function useLibraryPresets(orgId: string, projectId: string | undefined, filters: PresetFilters) {
  const suspended = useOrgScope()?.org.status === "suspended";
  return useQuery({
    queryKey: [...keys.presets(orgId, projectId), filters],
    queryFn: async () =>
      (
        await api.GET("/orgs/{orgId}/presets", {
          params: { path: { orgId }, query: { ...filters, ...(projectId ? { projectId } : {}) } },
        })
      ).data!,
    // Review C-46: a suspended org's presets are read-only.
    select: suspended ? (list) => list.map((p) => ({ ...p, permissions: readOnly(p.permissions) })) : undefined,
  });
}

export function usePreset(presetId: string) {
  const suspended = useOrgScope()?.org.status === "suspended";
  return useQuery({
    queryKey: keys.preset(presetId),
    enabled: !!presetId,
    queryFn: async () => (await api.GET("/presets/{presetId}", { params: { path: { presetId } } })).data!,
    select: suspended ? (p) => ({ ...p, permissions: readOnly(p.permissions) }) : undefined,
  });
}

export function usePresetVersions(presetId: string | undefined) {
  return useQuery({
    queryKey: keys.presetVersions(presetId ?? "none"),
    enabled: !!presetId,
    queryFn: async () => (await api.GET("/presets/{presetId}/versions", { params: { path: { presetId: presetId! } } })).data!,
  });
}

/**
 * One version with its document. Published versions never change; a draft is keyed by its ETag
 * (from the preset or the versions list), so each save is a new, unchanging entry.
 */
export function usePresetVersion(versionId: string | undefined, etag?: string) {
  return useQuery({
    queryKey: etag ? [...keys.presetVersion(versionId ?? "none"), etag] : keys.presetVersion(versionId ?? "none"),
    enabled: !!versionId,
    staleTime: Infinity,
    queryFn: async () => (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: versionId! } } })).data!,
  });
}

export function usePresetUsage(presetId: string, enabled = true) {
  return useQuery({
    queryKey: keys.presetUsage(presetId),
    enabled,
    queryFn: async () => (await api.GET("/presets/{presetId}/usage", { params: { path: { presetId } } })).data!,
  });
}

/** Everything a change to one preset can move: lists, the preset, its versions and usage. */
function useRefreshPreset() {
  const client = useQueryClient();
  return async (presetId?: string) => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["presets"] }),
      ...(presetId
        ? [
            client.invalidateQueries({ queryKey: keys.preset(presetId) }),
            client.invalidateQueries({ queryKey: keys.presetVersions(presetId) }),
            client.invalidateQueries({ queryKey: keys.presetUsage(presetId) }),
          ]
        : []),
    ]);
  };
}

export function useCreatePreset(orgId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async (body: PresetCreate) => (await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId } }, body })).data!,
    onSuccess: async (preset) => refresh(preset.id),
    onError: () => {},
  });
}

export function useUpdatePreset(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async (body: { name?: string; description?: string; basedOn?: string; starred?: boolean; defaultForNewProjects?: boolean }) =>
      (await api.PATCH("/presets/{presetId}", { params: { path: { presetId } }, body })).data!,
    onSuccess: async () => refresh(presetId),
    onError: () => {},
  });
}

/** Review D-35: an archived preset back in the Library. */
export function useUnarchivePreset(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async () => (await api.POST("/presets/{presetId}/unarchive", { params: { path: { presetId } } })).data!,
    onSuccess: async () => refresh(presetId),
  });
}

export function useArchivePreset(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async () => (await api.POST("/presets/{presetId}/archive", { params: { path: { presetId } } })).data!,
    onSuccess: async () => refresh(presetId),
  });
}

/** Replaces the draft (or starts one) with a document: "Restore as draft" (F10 §5). */
export function useSaveDraft(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async ({ doc, etag }: { doc: unknown; etag?: string }) =>
      (await api.PUT("/presets/{presetId}/draft", { params: { path: { presetId }, ...(etag ? { header: { "If-Match": etag } } : {}) }, body: { doc } })).data!,
    onSuccess: async () => refresh(presetId),
  });
}

export function useDiscardDraft(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async () => {
      await api.DELETE("/presets/{presetId}/draft", { params: { path: { presetId } } });
    },
    onSuccess: async () => refresh(presetId),
  });
}

/** F10 §4: the draft becomes version n+1 (only without problems; a change note is required). */
export function usePublishDraft(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async (changeNote: string) => (await api.POST("/presets/{presetId}/publish", { params: { path: { presetId } }, body: { changeNote } })).data!,
    onSuccess: async () => refresh(presetId),
    onError: () => {},
  });
}

/** Review D-27: submit the draft for approval (with "Library changes need approval" on). */
export function useSubmitPreset(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async (changeNote: string) => (await api.POST("/presets/{presetId}/submit", { params: { path: { presetId } }, body: { changeNote } })).data!,
    onSuccess: async () => refresh(presetId),
    onError: () => {},
  });
}

/** Review D-27: another editor approves a submitted draft (which publishes it) or sends it back; its submitter withdraws it. */
export function useReviewPreset(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async (input: { approve: true } | { approve: false; comment?: string }) =>
      input.approve
        ? (await api.POST("/presets/{presetId}/approve", { params: { path: { presetId } } })).data!
        : (await api.POST("/presets/{presetId}/return", { params: { path: { presetId } }, body: input.comment ? { comment: input.comment } : {} })).data!,
    onSuccess: async () => refresh(presetId),
    onError: () => {},
  });
}

/** Review A-43: the draft starts again from the latest version (`mine`: keep its changes on top; `theirs`: take the latest's). */
export function useRebaseDraft(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    // Review E-36: a dictionary's conflicts each take their own side (`choices`); `keep` settles the rest.
    mutationFn: async ({ keep, choices }: { keep: "mine" | "theirs"; choices?: Record<string, "mine" | "theirs"> }) =>
      (await api.POST("/presets/{presetId}/draft/rebase", { params: { path: { presetId } }, body: { keep, ...(choices ? { choices } : {}) } })).data!,
    onSuccess: async () => refresh(presetId),
  });
}

/** Review E-36: whether the draft is behind the latest version, and the dictionary entries a rebase must choose for. */
export function useDraftRebase(presetId: string, enabled: boolean) {
  return useQuery({
    // under the preset's key: whatever refreshes the preset refreshes this too
    queryKey: [...keys.preset(presetId), "draftRebase"],
    enabled,
    queryFn: async () => (await api.GET("/presets/{presetId}/draft/rebase", { params: { path: { presetId } } })).data!,
  });
}

export type ParentRebase = Schemas["ParentRebase"];
export type ParentRebaseConflict = Schemas["ParentRebaseConflict"];
export type IdRename = Schemas["IdRename"];
type Side = "mine" | "theirs";

/** Review D-35b: a "Based on it" rule set against its original's latest version, with the conflicts a rebase meets. */
export function useParentRebase(presetId: string, enabled: boolean) {
  return useQuery({
    // under the preset's key: whatever refreshes the preset refreshes this too
    queryKey: [...keys.preset(presetId), "parentRebase"],
    enabled,
    queryFn: async () => (await api.GET("/presets/{presetId}/parent-rebase", { params: { path: { presetId } } })).data!,
  });
}

/** Review D-35b: "Rebase on version n", each conflict settled as chosen (else `keep`). */
export function useRebaseOnParent(presetId: string) {
  const refresh = useRefreshPreset();
  return useMutation({
    mutationFn: async (body: { keep: Side; choices?: Record<string, Side> }) =>
      (await api.POST("/presets/{presetId}/parent-rebase", { params: { path: { presetId } }, body })).data!,
    onSuccess: async () => refresh(presetId),
    onError: () => {},
  });
}

/** Review D-35b: rename an item or term id with its references; `apply: false` only lists what would change. */
export function useRenamePresetId(presetId: string) {
  const refresh = useRefreshPreset();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { what: "rule" | "term"; from: string; to: string; apply: boolean }) =>
      (await api.POST("/presets/{presetId}/rename-id", { params: { path: { presetId } }, body })).data!,
    onSuccess: async (result) => {
      if (!result.applied) return;
      const written = result.documents.filter((d) => d.status === "written").map((d) => d.presetId);
      await Promise.all([...new Set([presetId, ...written])].map((id) => refresh(id)));
      if (result.what === "term") await client.invalidateQueries({ queryKey: ["terms"] });
    },
    onError: () => {},
  });
}

/** Review A-44: the working BoQs (and, if asked, project defaults) on an older version get the latest one. */
export function useMovePresetToLatest(presetId: string) {
  const refresh = useRefreshPreset();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (projectDefaults: boolean) =>
      (await api.POST("/presets/{presetId}/move-to-latest", { params: { path: { presetId } }, body: { projectDefaults } })).data!,
    onSuccess: async () => {
      await Promise.all([refresh(presetId), client.invalidateQueries({ queryKey: ["boqs"] }), client.invalidateQueries({ queryKey: ["projects"] })]);
    },
    onError: () => {},
  });
}

export type PreviewResult = Schemas["PreviewResult"];
export interface PreviewOutput {
  result: PreviewResult;
  presetVersionId: string;
  jobId: string;
}

const PREVIEW_TIMEOUT_MS = 180_000;

/**
 * F10 §6: starts a `preview` job, waits for it (asking `GET /jobs/{id}`, independent of SSE), then
 * reads the result through its signed URL.
 */
export function usePreview(presetId: string, onResult?: (result: PreviewResult | null) => void) {
  return useMutation({
    mutationFn: async (body: { modelVersionIds: string[]; presetVersionId?: string; otherInputs?: Record<string, unknown> }): Promise<PreviewOutput> => {
      // A preview follows a save and its body doesn't carry the draft: the same body twice is two
      // previews of two drafts, so each call has its own key (never the earlier job's answer).
      const job = (await api.POST("/presets/{presetId}/preview", { params: { path: { presetId } }, body: { ...body, compareWithPublished: true } as never, headers: idempotencyHeaders(`previewPreset:${presetId}:${crypto.randomUUID()}`) })).data!;
      // Asked about often in its first second (TF-134), through the app's one job wait (review B-15).
      const current = await waitForJob(job, { timeoutMs: PREVIEW_TIMEOUT_MS, what: "preview" });
      if (current.status !== "succeeded") throw jobError(current, "preview failed");
      const output = current.output as { previewResultUrl: string; presetVersionId: string };
      const res = await fetch(output.previewResultUrl);
      if (!res.ok) throw new Error(`preview result answered ${res.status}`);
      return { result: (await res.json()) as PreviewResult, presetVersionId: output.presetVersionId, jobId: job.id };
    },
    onSuccess: (out) => onResult?.(out.result),
    onError: () => {},
  });
}
