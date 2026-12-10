"use client";

import { pickableVersions } from "@/features/models/pickable";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useModels, useModelVersions } from "@/api/hooks/models";
import { useProjects } from "@/api/hooks/projects";
import { Button } from "@/components/ui/button";
import type { PickedModelVersion } from "@/features/library/preview/model-version-picker";
import { useCreateSample } from "./create-sample";

/**
 * Review C-34 (DEC-39): the sample Duplex is made with the org (the API does it on `POST /orgs`), so it is
 * there before the setup wizard. These find it for the caller: the first active sample project they see.
 */
export function useSampleProject(orgId: string) {
  const projects = useProjects(orgId, { status: "active" });
  return { project: projects.data?.find((p) => p.sample) ?? null, isPending: projects.isPending };
}

/** The sample's ready model version, for previews (the Library and the setup wizard); null until it is parsed. */
export function useSampleModel(orgId: string): PickedModelVersion | null {
  const { project } = useSampleProject(orgId);
  const models = useModels(project?.id ?? "");
  const model = models.data?.[0];
  const versions = useModelVersions(model?.id ?? "");
  const ready = pickableVersions(versions.data ?? []).find((v) => v.status === "ready");
  return project && model && ready ? { projectId: project.id, modelId: model.id, versionId: ready.id } : null;
}

/** "Explore the sample": opens the org's sample project, or makes one when there is none (it was archived, or an older org). */
export function ExploreSample({ org, variant = "outline" }: { org: { id: string; slug: string }; variant?: "outline" | "ghost" }) {
  const t = useTranslations("projects.dashboard");
  const { project, isPending } = useSampleProject(org.id);
  const create = useCreateSample(org);
  if (isPending) return null;
  if (project)
    return (
      <Button variant={variant} render={<Link href={`/${org.slug}/projects/${project.id}`} />} nativeButton={false} data-testid="explore-sample">
        {t("exploreSample")}
      </Button>
    );
  return (
    <Button variant={variant} onClick={() => create.mutate()} disabled={create.isPending} data-testid="try-sample">
      {t("trySample")}
    </Button>
  );
}
