"use client";

import { pickableVersions } from "@/features/models/pickable";
import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useMe } from "@/api/hooks/me";
import { useModels, useModelVersions } from "@/api/hooks/models";
import { useProjects } from "@/api/hooks/projects";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { useOrg } from "@/features/orgs/org-context";
import { useSampleModel } from "@/features/projects/sample";

export interface PickedModelVersion {
  projectId: string;
  modelId: string;
  versionId: string;
}

const PICK_KEY = "boqlet-preview-model";

/** The model version a person last previewed on, kept per person in this browser (plan §5.2). */
function readPick(userId: string, projectId: string | null | undefined): PickedModelVersion | null {
  try {
    const raw = window.localStorage.getItem(`${PICK_KEY}:${userId}`);
    const v = raw ? (JSON.parse(raw) as PickedModelVersion) : null;
    return v && v.versionId && (!projectId || v.projectId === projectId) ? v : null;
  } catch {
    return null;
  }
}

/**
 * The preview's model before the person picks one (plan §5.2, "preview on by default"): the last model they
 * previewed on, else their sample project's model; for a project's own preset only a model of that project.
 * `remember` keeps a pick for next time.
 */
export function useDefaultPick(projectId: string | null | undefined): { pick: PickedModelVersion | null; remember: (v: PickedModelVersion) => void } {
  const { org } = useOrg();
  const userId = useMe().data?.user.id;
  const sample = useSampleModel(org.id);
  const remembered = useMemo(() => (userId ? readPick(userId, projectId) : null), [userId, projectId]);
  const remember = useCallback(
    (v: PickedModelVersion) => {
      if (!userId) return;
      try {
        window.localStorage.setItem(`${PICK_KEY}:${userId}`, JSON.stringify(v));
      } catch {
        /* storage blocked */
      }
    },
    [userId],
  );
  const fromSample = sample && (!projectId || sample.projectId === projectId) ? sample : null;
  return { pick: remembered ?? fromSample, remember };
}

/**
 * Project → model → ready version, for previews (F10 §6). A project-layer preset previews on its own
 * project only (`projectId`).
 */
export function ModelVersionPicker({ projectId: fixedProject, value, onChange }: { projectId?: string | null; value: PickedModelVersion | null; onChange: (v: PickedModelVersion | null) => void }) {
  const t = useTranslations("library.preview");
  const { org } = useOrg();
  const projects = useProjects(org.id, { status: "active" });
  const [projectChoice, setProjectChoice] = useState<string | null>(null);
  const projectId = fixedProject ?? value?.projectId ?? projectChoice ?? "";
  const models = useModels(projectId);
  const [modelChoice, setModelChoice] = useState<string | null>(null);
  const modelId = value?.modelId ?? modelChoice ?? "";
  const versions = useModelVersions(modelId);
  // Review E-26: archived versions leave the picker, except the one picked.
  const ready = pickableVersions(versions.data ?? [], value?.versionId).filter((v) => v.status === "ready");
  // Review C-34, P70: the person's sample project is one click away (not for a project's own preset, which previews on its project).
  const sample = useSampleModel(org.id);
  const onSample = !!sample && value?.versionId === sample.versionId;
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="preview-picker">
      {!fixedProject && sample && !onSample && (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setProjectChoice(null);
            setModelChoice(null);
            onChange(sample);
          }}
          data-testid="preview-sample"
        >
          {t("useSample")}
        </Button>
      )}
      {!fixedProject && (
        <NativeSelect
          aria-label={t("project")}
          value={projectId}
          onChange={(e) => {
            setProjectChoice(e.target.value || null);
            setModelChoice(null);
            onChange(null);
          }}
          data-testid="preview-project"
        >
          <option value="">{t("pickProject")}</option>
          {(projects.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </NativeSelect>
      )}
      {projectId && (
        <NativeSelect
          aria-label={t("model")}
          value={modelId}
          onChange={(e) => {
            setModelChoice(e.target.value || null);
            onChange(null);
          }}
          data-testid="preview-model"
        >
          <option value="">{t("pickModel")}</option>
          {(models.data ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </NativeSelect>
      )}
      {modelId && (
        <NativeSelect
          aria-label={t("version")}
          value={value?.versionId ?? ""}
          onChange={(e) => onChange(e.target.value ? { projectId, modelId, versionId: e.target.value } : null)}
          data-testid="preview-version"
        >
          <option value="">{ready.length ? t("pickVersion") : t("noReadyVersion")}</option>
          {ready.map((v) => (
            <option key={v.id} value={v.id}>
              {t("versionN", { n: v.number })}
            </option>
          ))}
        </NativeSelect>
      )}
    </div>
  );
}
