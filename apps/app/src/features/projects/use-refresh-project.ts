"use client";

import { useQueryClient } from "@tanstack/react-query";
import { keys } from "@/api/keys";
import { useProjectScope } from "@/features/projects/project-context";

/** After a project settings change: the project, the project list, its members and its activity reload. */
export function useRefreshProject() {
  const client = useQueryClient();
  const { project } = useProjectScope();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.project(project.id) }),
      client.invalidateQueries({ queryKey: keys.projects() }),
      client.invalidateQueries({ queryKey: ["projectMembers", project.id] }),
      client.invalidateQueries({ queryKey: ["projectAudit", project.id] }),
    ]);
}
