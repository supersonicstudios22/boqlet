"use client";

import { useProjects } from "@/api/hooks/projects";
import { useOrg } from "@/features/orgs/org-context";

/**
 * Whether the caller may create projects (review C-32): the org role allows it, and under the org
 * setting `projectCreation: leads_and_admins` only owners, admins and people who lead a project of
 * the org do; the sample project, which anyone may make, doesn't count (QA BUG-006). The API enforces
 * it (`403 forbidden`); this only hides the buttons.
 */
export function useCanCreateProjects(): boolean {
  return useProjectCreation().allowed;
}

/**
 * The same answer for a page that must not decide too early (S06 opened by URL, QA BUG-056): `pending` while the
 * projects that could make the caller a lead are still loading; `restricted` when the org setting is the reason.
 */
export function useProjectCreation(): { allowed: boolean; pending: boolean; restricted: boolean } {
  const { org, can } = useOrg();
  const restricted = org.settings.projectCreation === "leads_and_admins";
  const projects = useProjects(org.id, { status: "active" });
  if (!can("createProjects")) return { allowed: false, pending: false, restricted: false };
  if (!restricted || can("createProjectsWhenRestricted")) return { allowed: true, pending: false, restricted };
  const allowed = !!projects.data?.some((p) => p.myRole === "lead" && !p.sample);
  return { allowed, pending: !projects.data && !!projects.isPending, restricted: true };
}
