"use client";

import { useFormatter, useTranslations } from "next-intl";
import { StatusTag } from "@/components/ui/status-tag";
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
            <TableCell className="data text-right">
              {typeof value === "boolean" ? t(value ? "on" : "off") : value === null ? t("noLimit") : format.number(value)}
              {overridden && (
                <StatusTag kind="attention" className="ml-2">
                  {t("overridden")}
                </StatusTag>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export interface LimitEvent {
  limit?: string;
  current?: number;
  max?: number;
  action?: string;
  at?: string;
}

/**
 * The org's limit events in words (QA BUG-138): the limit by the same name as the entitlements, the refused operation
 * (its contract operationId) by `admin.org.actionNames`; an operation without a name there keeps its id.
 */
export function LimitEventsTable({ events, date }: { events: LimitEvent[]; date: (at: string | undefined) => string }) {
  const t = useTranslations("admin.org");
  const to = useTranslations("admin.orgs");
  const limitName = useLimitName();
  const format = useFormatter();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("at")}</TableHead>
          <TableHead>{t("limit")}</TableHead>
          <TableHead className="text-right">{t("value")}</TableHead>
          <TableHead>{t("action")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {events.map((e, i) => (
          <TableRow key={i} data-testid={`admin-limit-event-${i}`}>
            <TableCell>{date(e.at)}</TableCell>
            <TableCell>{e.limit ? limitName(e.limit) : ""}</TableCell>
            <TableCell className="data text-right">{to("usedOf", { used: format.number(e.current ?? 0), max: format.number(e.max ?? 0) })}</TableCell>
            <TableCell>{e.action && t.has(`actionNames.${e.action}`) ? t(`actionNames.${e.action}`) : e.action}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The org's processing by month, each kind by the usage settings page's name (QA BUG-138). */
export function UsageTable({ usage }: { usage: { month?: string; kind?: string; minutes?: number }[] }) {
  const t = useTranslations("admin.org");
  const tu = useTranslations("settings.usage");
  const format = useFormatter();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("month")}</TableHead>
          <TableHead>{t("kind")}</TableHead>
          <TableHead className="text-right">{t("minutes")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {usage.map((u) => (
          <TableRow key={`${u.month}-${u.kind}`} data-testid={`admin-usage-${u.month}-${u.kind}`}>
            <TableCell className="data">{u.month}</TableCell>
            <TableCell>{u.kind && tu.has(`kinds.${u.kind}`) ? tu(`kinds.${u.kind}`) : u.kind}</TableCell>
            <TableCell className="data text-right">{format.number(u.minutes ?? 0, { maximumFractionDigits: 2 })}</TableCell>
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
  // P64: the rows of `KeyValue`, which takes no test id; each row keeps its own (`admin-setting-<key>`).
  return (
    <dl className="flex flex-col break-words" data-testid="admin-org-settings">
      {rows.map(([k, v]) => (
        <div key={k} className="flex min-h-7 items-baseline justify-between gap-4 border-b border-divider px-3 py-1.5 last:border-b-0" data-testid={`admin-setting-${k}`}>
          <dt className="shrink-0 text-muted-foreground">{FIELD_LABELS[k] ? ts(FIELD_LABELS[k]) : t.has(`settingNames.${k}`) ? t(`settingNames.${k}`) : k}</dt>
          <dd className="min-w-0 text-right text-foreground-strong">{text(k, v)}</dd>
        </div>
      ))}
    </dl>
  );
}
