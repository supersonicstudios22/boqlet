import type { Schemas } from "@ifc-boq/api";

/** A project an invitation names, with the role the person gets there (review D-31, E-38). */
export type InviteProject = { projectId: string; role: Schemas["ProjectRole"] };

/** Ticks or unticks a project in the invitation; a ticked one starts as estimator (review E-38). */
export function toggleInviteProject(list: readonly InviteProject[], projectId: string, on: boolean): InviteProject[] {
  if (!on) return list.filter((c) => c.projectId !== projectId);
  return list.some((c) => c.projectId === projectId) ? [...list] : [...list, { projectId, role: "estimator" }];
}

/** Gives one ticked project its own role; the others keep theirs (review E-38, N-96). */
export function setInviteProjectRole(list: readonly InviteProject[], projectId: string, role: Schemas["ProjectRole"]): InviteProject[] {
  return list.map((c) => (c.projectId === projectId ? { ...c, role } : c));
}
