import type { Schemas } from "@ifc-boq/api";

type Permissions = Schemas["Permissions"];
export type OrgRole = Schemas["OrgRole"];

/**
 * UI gating from the `permissions` object the API returns with each project, BoQ and preset
 * (architecture.md, data layer rule 7). Hiding is never the security boundary; the API enforces.
 */
export function can(permissions: Permissions | null | undefined, action: string): boolean {
  return permissions?.[action] === true;
}

/**
 * Org-level actions from the caller's org role (`GET /me` memberships), per
 * docs/domain/permissions.md "Org roles". The only place roles are turned into permissions.
 */
export const ORG_ACTIONS = {
  editOrgSettings: ["owner", "admin"],
  manageBilling: ["owner"],
  deleteOrg: ["owner"],
  /** Review D-48: the organisation's data as one zip; a suspended organisation keeps it (exit planning). */
  exportOrgData: ["owner", "admin"],
  manageMembers: ["owner", "admin"],
  makeOwner: ["owner"],
  createProjects: ["owner", "admin", "library_editor", "member"],
  /** Create projects also when the org lets only owners, admins and project leads (`projectCreation`, review C-32). */
  createProjectsWhenRestricted: ["owner", "admin"],
  seeAllProjects: ["owner", "admin"],
  viewLibrary: ["owner", "admin", "library_editor", "member"],
  editLibrary: ["owner", "admin", "library_editor"],
  promoteDecisions: ["owner", "admin", "library_editor"],
  finishSetup: ["owner", "admin", "library_editor"],
  seeUsage: ["owner", "admin"],
  seeAudit: ["owner", "admin"],
  /** The org audit's Library part (presets, promotions, proposals; review D-26): library editors too. */
  seeLibraryAudit: ["owner", "admin", "library_editor"],
  manageShareLinks: ["owner", "admin"],
  /** Settings > Sign-in (review D-51): owners and admins see the domains, SSO connection and SCIM token. */
  seeSso: ["owner", "admin"],
  /** ...and owners change them. */
  manageSso: ["owner"],
} as const satisfies Record<string, readonly OrgRole[]>;

export type OrgAction = keyof typeof ORG_ACTIONS;

export function orgCan(role: OrgRole | null | undefined, action: OrgAction): boolean {
  return !!role && (ORG_ACTIONS[action] as readonly OrgRole[]).includes(role);
}

/** Org actions that only read (review C-46): what a suspended org keeps. Billing stays, to resolve the suspension. */
export const ORG_READ_ACTIONS: ReadonlySet<OrgAction> = new Set<OrgAction>(["manageBilling", "exportOrgData", "seeAllProjects", "viewLibrary", "seeUsage", "seeAudit", "seeLibraryAudit", "seeSso"]);

/** Permissions of a project, BoQ or preset that only read (review C-46). */
const READ_PERMISSIONS = new Set(["view", "seeAudit", "preview"]);

/**
 * A suspended org is read-only (F19; every change answers `409 org_suspended`): the permissions the API sent with a
 * project, BoQ or preset keep only their reads, so every write action hides or disables as it does for a viewer.
 */
export function readOnly<P extends Permissions | null | undefined>(permissions: P): P {
  if (!permissions) return permissions;
  return Object.fromEntries(Object.entries(permissions).map(([k, v]) => [k, v === true && READ_PERMISSIONS.has(k)])) as P;
}
