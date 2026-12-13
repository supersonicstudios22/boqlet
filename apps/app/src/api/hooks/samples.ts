"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { ApiError } from "@/api/errors";
import { keys } from "@/api/keys";

export type SampleEntry = Schemas["SampleCatalogueEntry"];

/** P70: the public models a firm may import as a sample project, with their credit and licence. */
export function useSampleCatalogue(enabled = true) {
  return useQuery({
    queryKey: ["sampleCatalogue"],
    enabled,
    staleTime: 60 * 60 * 1000,
    queryFn: async () => (await api.GET("/sample-projects")).data!,
  });
}

/**
 * P70: imports a sample from the catalogue as a project and opens it. The project is there at once; its model is
 * fetched from the source in the background. A sample the person already has opens instead (`409 sample_exists`).
 * With `stay`, the person stays on the page (the setup wizard, whose gate would send a project page back to it).
 */
export function useImportSample(org: { id: string; slug: string }, { stay = false }: { stay?: boolean } = {}) {
  const t = useTranslations("projects.samples");
  const router = useRouter();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (entry: Pick<SampleEntry, "id" | "name">) => {
      try {
        const created = (await api.POST("/orgs/{orgId}/projects", {
          params: { path: { orgId: org.id } },
          body: { name: t("projectName", { name: entry.name }), sample: entry.id },
        })).data!;
        return created.id;
      } catch (error) {
        const existing = error instanceof ApiError && error.code === "sample_exists" ? error.details?.projectId : undefined;
        if (typeof existing === "string") return existing;
        throw error;
      }
    },
    onSuccess: async (projectId) => {
      await client.invalidateQueries({ queryKey: keys.projects(org.id) });
      if (!stay) router.push(`/${org.slug}/projects/${projectId}`);
    },
  });
}
