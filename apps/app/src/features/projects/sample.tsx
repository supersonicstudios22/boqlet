"use client";

import { pickableVersions } from "@/features/models/pickable";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Ellipsis } from "lucide-react";
import { useModels, useModelVersions } from "@/api/hooks/models";
import { useProjects } from "@/api/hooks/projects";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageActions } from "@/components/shell/page-chrome";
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
export function ExploreSample({ org, variant = "outline", className }: { org: { id: string; slug: string }; variant?: "outline" | "ghost"; className?: string }) {
  const t = useTranslations("projects.dashboard");
  const { project, isPending } = useSampleProject(org.id);
  const create = useCreateSample(org);
  if (isPending) return null;
  if (project)
    return (
      <Button variant={variant} className={className} render={<Link href={`/${org.slug}/projects/${project.id}`} />} nativeButton={false} data-testid="explore-sample">
        {t("exploreSample")}
      </Button>
    );
  return (
    <Button variant={variant} className={className} onClick={() => create.mutate()} disabled={create.isPending} data-testid="try-sample">
      {t("trySample")}
    </Button>
  );
}

/**
 * The dashboard's and the projects list's top-bar actions (P64): "New project" the one primary, the sample secondary.
 * Below 1024 px the sample folds into ⋯ (plan decision 7), so the primary keeps its room at 390 px.
 */
export function ProjectsActions({ org, canCreate, sample = true }: { org: { id: string; slug: string }; canCreate: boolean; sample?: boolean }) {
  const t = useTranslations("projects.dashboard");
  const more = useTranslations("boqs.actions")("more");
  const router = useRouter();
  const { project, isPending } = useSampleProject(org.id);
  const create = useCreateSample(org);
  if (!sample && !canCreate) return null;
  return (
    <PageActions>
      {sample && <ExploreSample org={org} className="max-lg:hidden" />}
      {sample && !isPending && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={more} className="lg:hidden" data-testid="projects-menu" />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {project ? (
              <DropdownMenuItem onClick={() => router.push(`/${org.slug}/projects/${project.id}`)} data-testid="explore-sample-menu-item">
                {t("exploreSample")}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => create.mutate()} disabled={create.isPending} data-testid="try-sample-menu-item">
                {t("trySample")}
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {canCreate && (
        <Button render={<Link href={`/${org.slug}/projects/new`} />} nativeButton={false} data-testid="new-project">
          {t("newProject")}
        </Button>
      )}
    </PageActions>
  );
}
