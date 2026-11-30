"use client";

import { useProjects } from "@/api/hooks/projects";
import { useOrg } from "@/features/orgs/org-context";

/**
 * Review D-30: whether the person sees the team view and the project-wide "Needs you": owners and admins (they act as
 * lead on every project), and members who lead a project (the projects list's `myRole`, already loaded by the shell).
 */
export function useLeadsProjects(): boolean {
  const { org, can } = useOrg();
  const projects = useProjects(org.id);
  if (can("seeAllProjects")) return true;
  return (projects.data ?? []).some((p) => p.myRole === "lead" && p.status === "active" && !p.sample);
}
