"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Schemas } from "@ifc-boq/api";
import type { RuleSet } from "@ifc-boq/types";
import { api } from "@/api/client";
import { isApiError } from "@/api/errors";
import { usePresetVersion, type Preset, type PresetVersion } from "@/api/hooks/library";
import { keys } from "@/api/keys";

/** How long after the last change a draft is saved (F10 §3). */
export const AUTOSAVE_MS = 1000;
/**
 * For a picked answer (a choice, a checkbox) rather than typing: saved almost at once, so the preview
 * follows within F16's 3 s (TF-134); quick clicks still go in one save.
 */
export const ANSWER_SAVE_MS = 100;

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "conflict" | "error";

export interface Draft<D> {
  /** The document being edited: the draft's, or the latest version's until the first change. */
  doc: D | undefined;
  /** Change the document; saved `delayMs` (default `AUTOSAVE_MS`) after the last change (the first save starts the draft). */
  setDoc: (next: D, delayMs?: number) => void;
  status: SaveStatus;
  /** The engine's problems with the last saved document (from the save's check). */
  problems: string[];
  /** The same problems with their codes and params (DEC-420), when the server gave them for every problem. */
  problemDetails: Schemas["PresetProblem"][] | null;
  /** For a rule-set patch: the parent as the engine flattens it; null while loading or for other kinds. */
  parent: RuleSet | null;
  /** The version of the parent this draft extends (what `checkPreset` and a slot rename name); null for others. */
  parentVersionId: string | null;
  /** Someone saved the draft after this tab read it (409 `draft_conflict`): reload theirs or overwrite. */
  conflict: boolean;
  reload: () => Promise<void>;
  overwrite: () => Promise<void>;
  /** Counts successful saves (a preview re-runs after each). */
  saves: number;
  /** Save now (before publishing or leaving). */
  flush: () => Promise<void>;
  error: unknown;
  /** The document (or a rule-set patch's parent) could not be loaded: shown with a retry, not loaded forever (TF-019). */
  loadError: unknown;
  retryLoad: () => void;
}

type Saved = Schemas["PresetVersion"];

/**
 * A preset's draft in the editor (F10 §3): loaded once, edited locally, saved through
 * `PUT /presets/{id}/draft` with `If-Match` (the ETag of what this tab last read or saved). A draft
 * saved elsewhere in between answers `409 draft_conflict`, which is handled here (not by the global
 * 409 toast): the editor asks to reload or overwrite. Every save returns the engine's problems.
 */
export function useDraft<D>(preset: Preset): Draft<D> {
  const client = useQueryClient();
  const source = preset.draft ?? preset.latestPublishedVersion;
  const loaded = usePresetVersion(source?.id, preset.draft?.etag);
  const [doc, setLocal] = useState<D | undefined>(undefined);
  const [problems, setProblems] = useState<string[]>([]);
  const [problemDetails, setProblemDetails] = useState<Schemas["PresetProblem"][] | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [extendsVersionId, setExtends] = useState<string | null>(null);
  const [saves, setSaves] = useState(0);
  const etag = useRef<string | undefined>(undefined);
  const latest = useRef<D | undefined>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialised = useRef<string | null>(null);
  /** Local edits not saved yet (a pending timer or a save in flight). */
  const dirty = useRef(false);

  // Take the server's document once per preset (and again after reload / discard), never on the
  // refetches our own saves cause.
  const adopt = useCallback((v: PresetVersion) => {
    const d = structuredClone(v.doc) as D;
    latest.current = d;
    dirty.current = false;
    setLocal(d);
    setProblems(v.problems);
    setProblemDetails(v.problemDetails ?? null);
    setExtends(v.extendsVersionId ?? null);
    etag.current = v.status === "draft" ? v.etag : undefined;
    setConflict(false);
    setStatus("idle");
  }, []);
  useEffect(() => {
    if (!loaded.data) return;
    const key = `${preset.id}:${preset.draft ? "draft" : (preset.latestPublishedVersion?.id ?? "")}`;
    if (initialised.current === key) return;
    initialised.current = key;
    // Edits made since (e.g. right after publishing) win: only the ETag follows the server, so the
    // next save starts a new draft. Otherwise a draft discarded or published falls back to the latest version.
    if (dirty.current) {
      etag.current = loaded.data.status === "draft" ? loaded.data.etag : undefined;
      return;
    }
    adopt(loaded.data);
  }, [loaded.data, preset.id, preset.draft, preset.latestPublishedVersion?.id, adopt]);

  const parentVersion = usePresetVersion(preset.kind === "rule_set" ? (extendsVersionId ?? undefined) : undefined);
  const parent = (parentVersion.data ? ((parentVersion.data.flattened ?? parentVersion.data.doc) as RuleSet) : null) ?? null;

  // One save at a time: a second one waits for the first (same ETag otherwise: a 409 with ourselves).
  const chain = useRef<Promise<void>>(Promise.resolve());
  const saveNow = useCallback(
    async (force: boolean) => {
      // Saved meanwhile by the save before this one.
      if (!force && !dirty.current && etag.current) return;
      const body = latest.current;
      if (body === undefined) return;
      setStatus("saving");
      try {
        const res = await api.PUT("/presets/{presetId}/draft", {
          params: { path: { presetId: preset.id }, ...(etag.current && !force ? { header: { "If-Match": etag.current } } : {}) },
          body: { doc: body },
        });
        const saved = res.data as Saved;
        etag.current = saved.etag ?? res.response.headers.get("ETag") ?? undefined;
        setProblems(saved.problems);
        setProblemDetails(saved.problemDetails ?? null);
        setExtends(saved.extendsVersionId ?? null);
        setConflict(false);
        setError(null);
        // Our own save: the preset (draft, problem count) and its versions change; the document doesn't.
        initialised.current = `${preset.id}:draft`;
        if (latest.current === body) {
          dirty.current = false;
          setStatus("saved");
        }
        setSaves((n) => n + 1);
        void client.invalidateQueries({ queryKey: keys.preset(preset.id) });
        void client.invalidateQueries({ queryKey: keys.presetVersions(preset.id) });
        void client.invalidateQueries({ queryKey: ["presets"] });
      } catch (e) {
        if (isApiError(e) && e.status === 409 && e.code === "draft_conflict") {
          setConflict(true);
          setStatus("conflict");
        } else {
          setError(e);
          setStatus("error");
        }
      }
    },
    [client, preset.id],
  );
  const save = useCallback(
    (force = false) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const next = chain.current.then(() => saveNow(force));
      chain.current = next;
      return next;
    },
    [saveNow],
  );

  const setDoc = useCallback(
    (next: D, delayMs = AUTOSAVE_MS) => {
      latest.current = next;
      dirty.current = true;
      setLocal(next);
      setStatus("pending");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), delayMs);
    },
    [save],
  );

  // Leaving the page saves what is pending.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        void save();
      }
    },
    [save],
  );

  const reload = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const fresh = await client.fetchQuery({ queryKey: keys.preset(preset.id), queryFn: async () => (await api.GET("/presets/{presetId}", { params: { path: { presetId: preset.id } } })).data!, staleTime: 0 });
    const id = fresh.draft?.id ?? fresh.latestPublishedVersion?.id;
    if (!id) return;
    const v = (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: id } } })).data!;
    initialised.current = `${preset.id}:${fresh.draft ? "draft" : (fresh.latestPublishedVersion?.id ?? "")}`;
    adopt(v);
  }, [adopt, client, preset.id]);

  return {
    doc,
    setDoc,
    status,
    problems,
    problemDetails,
    parent,
    parentVersionId: preset.kind === "rule_set" ? (extendsVersionId ?? null) : null,
    conflict,
    reload,
    saves,
    overwrite: () => save(true),
    flush: () => (timer.current || status === "pending" ? save() : Promise.resolve()),
    error,
    loadError: (loaded.isError && !loaded.data ? loaded.error : null) ?? (parentVersion.isError && !parentVersion.data ? parentVersion.error : null),
    retryLoad: () => {
      void loaded.refetch();
      void parentVersion.refetch();
    },
  };
}
