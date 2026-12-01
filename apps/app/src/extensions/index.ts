/**
 * The core's extension points. Importing them runs `src/modules.ts` first, so a module has
 * registered before any core component reads a registry.
 */
import "@/modules";
import { extensions } from "./registry";

export { extensions, type AccountKind, type AdminSection, type AreaRoute, type BoqWorkspaceTab, type NotificationKind, type OrgContextInfo, type OrgNavItem, type OrgSettingsSection, type ProjectOverviewCard, type SheetLineBadges, type SheetSelectionAction } from "./registry";

/** The area registered at a first URL segment, if any (`area.routes`). */
export const areaAt = (segment: string) => extensions("area.routes").find((a) => a.path === segment);

/** The admin console's section registered at a path, if any (`admin.sections`). */
export const adminSectionAt = (path: string) => extensions("admin.sections").find((s) => s.path === path);

/** The home of the first account kind a person has (`account.kinds`), from `GET /me` `modules`; null for none. */
export function accountHome(modules: Readonly<Record<string, unknown>> | undefined): string | null {
  const kinds = new Set(Object.values(modules ?? {}).map((m) => (m as { accountKind?: unknown } | null)?.accountKind).filter((k): k is string => typeof k === "string"));
  return extensions("account.kinds").find((k) => kinds.has(k.kind))?.home ?? null;
}
