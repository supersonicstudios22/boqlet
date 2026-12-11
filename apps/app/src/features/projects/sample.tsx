"use client";

import { pickableVersions } from "@/features/models/pickable";
import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Ellipsis } from "lucide-react";
import { useModels, useModelVersions } from "@/api/hooks/models";
import { useProjects } from "@/api/hooks/projects";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PageActions } from "@/components/shell/page-chrome";
import type { PickedModelVersion } from "@/features/library/preview/model-version-picker";
import { ImportSampleButton, ImportSampleDialog } from "./import-sample";

/**
 * The caller's first active sample project (P70: imported from the catalogue; a new org has none), for the previews'
 * "Use the sample" shortcut.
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

/** P70: "Import a sample project" (it was "Explore the sample" with the Duplex every org had): the catalogue. */
export { ImportSampleButton as ExploreSample } from "./import-sample";

/**
 * The dashboard's and the projects list's top-bar actions (P64): "New project" the one primary, the sample secondary.
 * Below 1024 px the sample folds into ⋯ (plan decision 7), so the primary keeps its room at 390 px.
 */
export function ProjectsActions({ org, canCreate, sample = true }: { org: { id: string; slug: string }; canCreate: boolean; sample?: boolean }) {
  const t = useTranslations("projects.samples");
  const td = useTranslations("projects.dashboard");
  const more = useTranslations("boqs.actions")("more");
  const [importing, setImporting] = useState(false);
  if (!sample && !canCreate) return null;
  return (
    <PageActions>
      {sample && <ImportSampleButton org={org} className="max-lg:hidden" />}
      {sample && (
        <>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={more} className="lg:hidden" data-testid="projects-menu" />}>
              <Ellipsis aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setImporting(true)} data-testid="import-sample-menu-item">
                {t("open")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ImportSampleDialog org={org} open={importing} onOpenChange={setImporting} />
        </>
      )}
      {canCreate && (
        <Button render={<Link href={`/${org.slug}/projects/new`} />} nativeButton={false} data-testid="new-project">
          {td("newProject")}
        </Button>
      )}
    </PageActions>
  );
}
