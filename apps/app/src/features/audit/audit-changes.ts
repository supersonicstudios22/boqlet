/**
 * What an `org.updated` event changed (review D-25, QA BUG-058): the API records `before` and `after` (name, slug
 * and, under `settings`, every setting whose value changed; `Orgs.changes`). One entry per field that differs, the
 * settings and a setting's own parts (`numberFormat.decimal`) flattened, in the order recorded.
 */
export interface FieldChange {
  /** `name`, `slug`, a setting's key, or `numberFormat.decimal`. */
  field: string;
  before: unknown;
  after: unknown;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Settings whose value is a small record of plain values, shown part by part. */
const PARTS = new Set(["numberFormat"]);

export function fieldChanges(data: Record<string, unknown> | undefined): FieldChange[] {
  const before = data?.before;
  const after = data?.after;
  if (!isObject(before) || !isObject(after)) return [];
  const flat = (side: Record<string, unknown>) => {
    const { settings, ...own } = side;
    return { ...own, ...(isObject(settings) ? settings : {}) };
  };
  const b = flat(before);
  const a = flat(after);
  const changes: FieldChange[] = [];
  for (const field of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (same(b[field], a[field])) continue;
    if (PARTS.has(field)) {
      const [pb, pa] = [isObject(b[field]) ? b[field] : {}, isObject(a[field]) ? a[field] : {}];
      for (const part of new Set([...Object.keys(pb), ...Object.keys(pa)])) {
        if (!same(pb[part], pa[part])) changes.push({ field: `${field}.${part}`, before: pb[part], after: pa[part] });
      }
    } else changes.push({ field, before: b[field], after: a[field] });
  }
  return changes;
}

/** The settings page's label of a field (`settings.general.<key>`); a field without one is shown by its key. */
export const FIELD_LABELS: Record<string, string> = {
  name: "name",
  slug: "slug",
  requireMfa: "requireMfa",
  fourEyes: "fourEyes",
  onlyChosenReviewers: "onlyChosenReviewers",
  approverNotSaver: "approverNotSaver",
  defaultCurrency: "currency",
  defaultUnitSystem: "units",
  defaultCountry: "country",
  publicLinksAllowed: "publicLinks",
  approvalRequired: "approval",
  shareOnlySavedVersions: "savedOnly",
  projectCreation: "projectCreation",
  "numberFormat.decimal": "decimal",
  "numberFormat.thousands": "thousands",
  dateFormat: "dateFormat",
  bsddLookup: "bsddLookup",
  aiNameSuggestions: "aiNameSuggestions",
  libraryApproval: "libraryApproval",
  presetPolicy: "presetPolicy.title",
  sessionIdleMinutes: "sessionIdle",
};

/** Values the settings page shows in words (`settings.general.<key>`), per field. */
export const VALUE_LABELS: Record<string, Record<string, string>> = {
  projectCreation: { everyone: "projectCreationEveryone", leads_and_admins: "projectCreationLeads" },
  defaultUnitSystem: { metric: "metric", imperial: "imperial" },
};
