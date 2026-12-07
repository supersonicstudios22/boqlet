"use client";

import { useFormatter, useTranslations } from "next-intl";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FIELD_LABELS, VALUE_LABELS } from "@/features/audit/audit-changes";
import { FEATURE_LIMITS, useLimitName } from "@/i18n/limits";

type Values = Record<string, unknown>;
export interface EntitlementKey {
  key: string;
  type: "number" | "boolean";
}

/**
 * The org page's entitlements in the console's own words (QA BUG-085): each limit by its name, a feature On or Off,
 * a number, or "No limit" for a number the plan doesn't set. Every key of the catalogue is listed (so an unlimited
 * one too); without the catalogue, the keys the org has.
 */
export function entitlementRows(catalogue: EntitlementKey[] | undefined, entitlements: Values | undefined, overrides: Values | undefined) {
  const has = (o: Values | undefined, k: string) => Object.prototype.hasOwnProperty.call(o ?? {}, k);
  const known = catalogue ?? Object.keys(entitlements ?? {}).map((key): EntitlementKey => ({ key, type: FEATURE_LIMITS.has(key) || typeof entitlements?.[key] === "boolean" ? "boolean" : "number" }));
  // A key the org holds that the catalogue no longer lists is still shown.
  const extra = Object.keys(entitlements ?? {}).filter((key) => !known.some((k) => k.key === key)).map((key): EntitlementKey => ({ key, type: typeof entitlements?.[key] === "boolean" ? "boolean" : "number" }));
  return [...known, ...extra].map(({ key, type }) => {
    const v = entitlements?.[key];
    const value: boolean | number | null = type === "boolean" ? v === true : typeof v === "number" ? v : null;
    return { key, value, overridden: has(overrides, key) };
  });
}

export function EntitlementsTable({ catalogue, entitlements, overrides }: { catalogue: EntitlementKey[] | undefined; entitlements: Values | undefined; overrides: Values | undefined }) {
  const t = useTranslations("admin.org");
  const limitName = useLimitName();
  const format = useFormatter();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("entitlement")}</TableHead>
          <TableHead className="text-right">{t("value")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entitlementRows(catalogue, entitlements, overrides).map(({ key, value, overridden }) => (
          <TableRow key={key} data-testid={`admin-ent-${key}`}>
            <TableCell>{limitName(key)}</TableCell>
            <TableCell className="text-right tabular-nums">
              {typeof value === "boolean" ? t(value ? "on" : "off") : value === null ? t("noLimit") : format.number(value)}
              {overridden && <span className="label-caps ml-2 rounded-[var(--radius)] bg-[var(--status-attention)] px-1 text-on-fill">{t("overridden")}</span>}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const isRecord = (v: unknown): v is Values => !!v && typeof v === "object" && !Array.isArray(v);
const POLICY_KINDS: Record<string, string> = { ruleSet: "rule_set" };

/**
 * An org's settings with the settings page's labels and values in words (QA BUG-085). A setting that page doesn't
 * show is named here (`admin.org.settingNames`); one without a name keeps its key.
 */
export function SettingsList({ settings }: { settings: Values | undefined }) {
  const t = useTranslations("admin.org");
  const ts = useTranslations("settings.general");
  const kinds = useTranslations("library.kindsOne");
  const text = (field: string, v: unknown): string => {
    if (typeof v === "boolean") return t(v ? "on" : "off");
    const label = VALUE_LABELS[field]?.[String(v)];
    if (label) return ts(label);
    if (field === "presetPolicy" && isRecord(v)) {
      return Object.entries(v)
        .map(([kind, p]) => {
          const name = POLICY_KINDS[kind] ?? kind;
          const allow = isRecord(p) ? String(p.allow) : "";
          return `${kinds.has(name) ? kinds(name) : kind}: ${ts.has(`presetPolicy.${allow}`) ? ts(`presetPolicy.${allow}`) : allow}`;
        })
        .join(" · ");
    }
    // A separator is a character that may not show (a space): quoted.
    if (field.startsWith("numberFormat.")) return JSON.stringify(v);
    return isRecord(v) || Array.isArray(v) ? JSON.stringify(v) : String(v);
  };
  // A setting that is a record of plain values (the number format) is listed part by part, as the settings page does.
  const rows = Object.entries(settings ?? {}).flatMap(([k, v]): [string, unknown][] => (k === "numberFormat" && isRecord(v) ? Object.entries(v).map(([part, pv]) => [`${k}.${part}`, pv]) : [[k, v]]));
  return (
    <dl className="grid grid-cols-[fit-content(60%)_minmax(0,1fr)] gap-x-6 gap-y-1 break-words" data-testid="admin-org-settings">
      {rows.map(([k, v]) => (
        <div key={k} className="contents" data-testid={`admin-setting-${k}`}>
          <dt className="text-muted-foreground">{FIELD_LABELS[k] ? ts(FIELD_LABELS[k]) : t.has(`settingNames.${k}`) ? t(`settingNames.${k}`) : k}</dt>
          <dd>{text(k, v)}</dd>
        </div>
      ))}
    </dl>
  );
}
