"use client";

import { Tooltip } from "@/components/ui/tooltip";
import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight, Ellipsis } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useLibraryPresets, useParentRebase, type Preset, type PresetKind, type PresetLayer } from "@/api/hooks/library";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { ADVANCED_KINDS, createHref, isLibraryKind, LIBRARY_KINDS, presetHref, Tag } from "./kinds";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { tabClass, tabRowClass } from "@/components/nav-styles";
import { PageActions, ShellTabs } from "@/components/shell/page-chrome";
import { EmptyState, Panel } from "@/components/ui/panel";
import { HintMark } from "@/components/ui/hint-mark";

/**
 * The Library's tables (F10 §1): one tab per kind; name (with "Built on {parent} v{n}" under a patch), owner (the
 * layer, DEC-414), reference (free-text `basedOn`), latest version, draft, last edit, used by. Built-in presets are
 * read-only: a built-in rule set's row starts the firm's rules from it (a patch, DEC-421; an independent copy in the
 * row menu), other kinds' rows make a copy. The org Library filters by owner;
 * a project's Library lists only its own presets (`projectId`). Tab and filters live in the URL.
 *
 * P64: in the org Library the kinds are the shell's tab row and "New <kind>" the top bar's primary, after the page's
 * own `actions`. A project's Library keeps them in the page: the shell's tab row and actions are the project's there.
 */
export function LibraryList({ projectId, canCreate, canSetUp = false, actions }: { projectId?: string; canCreate: boolean; canSetUp?: boolean; actions?: ReactNode }) {
  const t = useTranslations("library");
  const ts = useTranslations("setup");
  const relativeTime = useRelativeTime();
  const { org } = useOrg();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const kindParam = params.get("kind");
  const kind: PresetKind = isLibraryKind(kindParam) ? kindParam : "rule_set";
  const layerParam = params.get("layer");
  const layer: PresetLayer | undefined = projectId ? "project" : layerParam === "system" || layerParam === "org" ? layerParam : undefined;
  const archived = params.get("archived") === "1";
  const presets = useLibraryPresets(org.id, projectId, { kind, ...(layer ? { layer } : {}), ...(archived ? { includeArchived: true } : {}) });

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    const s = next.toString();
    router.replace(`${pathname}${s ? `?${s}` : ""}`, { scroll: false });
  };

  const sorted = [...(presets.data ?? [])].sort((a, b) => layerOrder(a) - layerOrder(b) || a.name.localeCompare(b.name));
  // Review C-42: the shipped examples are listed apart, under a closed "Examples".
  const rows = sorted.filter((p) => !p.example);
  const examples = sorted.filter((p) => p.example);
  const table = (list: Preset[], testId: string) => (
    <Table data-testid={testId}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("columns.name")}</TableHead>
          <TableHead>{t("columns.layer")}</TableHead>
          <TableHead>{t("columns.basedOn")}</TableHead>
          <TableHead>{t("columns.version")}</TableHead>
          <TableHead>{t("columns.edited")}</TableHead>
          <TableHead className="text-right">{t("columns.usedBy")}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>{list.map(row)}</TableBody>
    </Table>
  );
  const row = (p: Preset) => (
    <TableRow key={p.id} data-testid="library-row" data-preset={p.id} data-name={p.name}>
      <TableCell>
        <div className="flex items-center gap-2">
          <Link href={presetHref(org.slug, p)} className="hover:underline">
            {p.name}
          </Link>
          {p.starred && <HintMark hint={t("preset.starredHint")}><Tag>{t("preset.starred")}</Tag></HintMark>}
          {p.defaultForNewProjects && <HintMark hint={t("preset.defaultHint")}><Tag>{t("preset.default")}</Tag></HintMark>}
          {p.example && <Tag className="text-muted-foreground">{t("examples.tag")}</Tag>}
          {p.archived && <Tag>{t("preset.archived")}</Tag>}
          {p.available === false && <Tag>{t("preset.unavailable")}</Tag>}
        </div>
        {p.kind === "rule_set" && p.layer !== "system" && <BuiltOn presetId={p.id} />}
      </TableCell>
      <TableCell>
        <Tag className={p.layer === "system" ? "text-muted-foreground" : undefined}>{t(`layers.${p.layer}`)}</Tag>
      </TableCell>
      <TableCell className="text-muted-foreground">{p.basedOn}</TableCell>
      <TableCell>
        <span className="flex items-center gap-2">
          {p.latestPublishedVersion ? t("preset.versionN", { n: p.latestPublishedVersion.number ?? 0 }) : <span className="text-muted-foreground">{t("preset.unpublished")}</span>}
          {p.draft && <Tag data-testid="draft-tag">{p.draft.problemCount ? t("preset.draftProblems", { n: p.draft.problemCount }) : t("preset.draft")}</Tag>}
        </span>
      </TableCell>
      <TableCell className="text-muted-foreground">
        {p.layer === "system" ? null : (
          <span>
            {p.updatedBy ? t("preset.editedBy", { name: p.updatedBy.name, when: p.updatedAt ? relativeTime(p.updatedAt) : "" }) : p.updatedAt ? relativeTime(p.updatedAt) : null}
          </span>
        )}
      </TableCell>
      <TableCell className="text-right font-mono text-data">{p.usedByCount ?? 0}</TableCell>
      <TableCell className="text-right">
        {canCreate && p.layer === "system" && p.latestPublishedVersion && (p.kind === "rule_set" ? (
          // DEC-421: a built-in rule set's row starts the firm's rules from it (built on it); an independent copy is in the menu.
          <span className="flex items-center justify-end gap-1">
            <Tooltip content={t("preset.startFromHint")}>
              <Button variant="outline" size="sm" render={<Link href={createHref(org.slug, p.kind, { mode: "patch", from: p.latestPublishedVersion.id, projectId })} />} nativeButton={false} data-testid="make-copy">
                {t("preset.startFrom")}
              </Button>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("preset.rowMenu", { name: p.name })} data-testid="library-row-menu" />}>
                <Ellipsis aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem render={<Link href={createHref(org.slug, p.kind, { mode: "copy", from: p.latestPublishedVersion.id, projectId })} />} data-testid="make-copy-independent">
                  {t("preset.independentCopy")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        ) : (
          <Button variant="outline" size="sm" render={<Link href={createHref(org.slug, p.kind, { mode: "copy", from: p.latestPublishedVersion.id, projectId })} />} nativeButton={false} data-testid="make-copy">
            {t("preset.makeCopy")}
          </Button>
        ))}
      </TableCell>
    </TableRow>
  );
  const kindTabs = LIBRARY_KINDS.map((k) => (
    <span key={k} className="flex items-stretch">
      {/* Review C-42: federation and resolution are for federated models; they sit after an "Advanced" label. */}
      {k === ADVANCED_KINDS[0] && (
        <span className="flex items-center border-l border-border px-3 text-muted-foreground" data-testid="library-advanced">
          {t("home.advanced")}
        </span>
      )}
      {/* Review C-58b: each kind explains itself on hover and focus (the glossary). */}
      <Tooltip content={t(`hints.${k}`)}>
        <button
          type="button"
          onClick={() => setParam("kind", k === "rule_set" ? null : k)}
          aria-current={k === kind ? "page" : undefined}
          data-testid={`library-kind-${k}`}
          className={tabClass(k === kind)}
        >
          {t(`kinds.${k}`)}
        </button>
      </Tooltip>
    </span>
  ));
  const create = canCreate && (
    <Button render={<Link href={createHref(org.slug, kind, { projectId })} />} nativeButton={false} data-testid="library-new">
      {t(`home.new.${kind}`)}
    </Button>
  );
  return (
    <div className="flex flex-col gap-3" data-testid="library-list">
      {projectId ? (
        <nav aria-label={t("home.kinds")} className={tabRowClass}>
          {kindTabs}
        </nav>
      ) : (
        <>
          <ShellTabs label={t("home.kinds")}>{kindTabs}</ShellTabs>
          {(actions || create) && (
            <PageActions>
              {actions}
              {create}
            </PageActions>
          )}
        </>
      )}
      {/* The filters of the list as one toolbar row (P64). */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 text-muted-foreground">{t(`hints.${kind}`)}</p>
        {!projectId && (
          <NativeSelect aria-label={t("home.layer")} value={layer ?? "all"} onChange={(e) => setParam("layer", e.target.value === "all" ? null : e.target.value)} data-testid="library-layer">
            <option value="all">{t("home.allLayers")}</option>
            <option value="org">{t("layers.org")}</option>
            <option value="system">{t("layers.system")}</option>
          </NativeSelect>
        )}
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={archived} onChange={(e) => setParam("archived", e.target.checked ? "1" : null)} data-testid="library-archived" />
          {t("home.showArchived")}
        </label>
        {projectId && create}
      </div>
      {presets.isError && (
        <InlineError error={presets.error} onRetry={() => presets.refetch()} />
      )}
      {presets.isPending && <LoadingLines />}
      {presets.data && rows.length === 0 && (
        <Panel flush>
          {projectId ? (
            <EmptyState>{t("home.emptyProject")}</EmptyState>
          ) : canCreate || canSetUp ? (
            // Plan §5.1: an empty Library offers its two ways in as buttons.
            <EmptyState
              data-testid="library-empty"
              action={
                <span className="flex flex-wrap gap-2">
                  {canSetUp && (
                    <Button variant="outline" render={<Link href={`/${org.slug}/setup`} />} nativeButton={false} data-testid="library-empty-setup">
                      {ts("guided")}
                    </Button>
                  )}
                  {canCreate && (
                    <Button variant="outline" render={<Link href={createHref(org.slug, kind)} />} nativeButton={false} data-testid="library-empty-new">
                      {t(`home.new.${kind}`)}
                    </Button>
                  )}
                </span>
              }
            >
              {t("home.emptyLead")}
            </EmptyState>
          ) : (
            <EmptyState>{t("home.empty")}</EmptyState>
          )}
        </Panel>
      )}
      {rows.length > 0 && <Panel flush>{table(rows, "library-table")}</Panel>}
      {examples.length > 0 && (
        // Review C-42: the shipped examples apart, as a collapsible panel (P64).
        <details className="group border border-border bg-panel" data-testid="library-examples">
          <summary className="panel-heading cursor-pointer list-none gap-1.5 [&::-webkit-details-marker]:hidden">
            <ChevronRight aria-hidden className="size-3.5 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" />
            {t("examples.title", { n: examples.length })}
          </summary>
          <p className="max-w-[72ch] px-3 py-2 text-muted-foreground">{t("examples.hint")}</p>
          {table(examples, "library-examples-table")}
        </details>
      )}
    </div>
  );
}

/** The firm's own presets first, then the system's. */
const layerOrder = (p: Preset) => (p.layer === "project" ? 0 : p.layer === "org" ? 1 : 2);

/** "Built on {parent} v{n}" under a rule set built on another (DEC-414); nothing for an independent one. */
function BuiltOn({ presetId }: { presetId: string }) {
  const t = useTranslations("library.preset");
  const info = useParentRebase(presetId, true).data;
  if (!info?.originalName) return null;
  return (
    <p className="text-muted-foreground" data-testid="library-built-on">
      {t("builtOnShort", { name: info.originalName, n: info.pinnedNumber ?? 0 })}
    </p>
  );
}

/** The three kinds a firm's standard is made of, in the order they are best set up (plan §5.1). */
export const STANDARD_KINDS = ["rule_set", "classification", "dictionary"] as const satisfies readonly PresetKind[];
type StandardKind = (typeof STANDARD_KINDS)[number];

/** Where a kind of the firm's standard stands, from the presets the Library already lists. */
export type StandardState =
  | { state: "none" }
  | { state: "problems"; preset: Preset; problems: number }
  | { state: "draft"; preset: Preset; next: number }
  | { state: "published"; preset: Preset; number: number; isDefault: boolean };

/**
 * The firm's preset of a kind that the strip speaks for: the default for new projects, else a starred one, else the
 * last edited; the shipped examples and archived ones never.
 */
export function standardState(presets: readonly Preset[], kind: StandardKind): StandardState {
  const own = presets.filter((p) => p.kind === kind && p.layer === "org" && !p.archived && !p.example);
  const time = (p: Preset) => (p.updatedAt ? Date.parse(p.updatedAt) : 0);
  const preset = [...own].sort((a, b) => Number(!!b.defaultForNewProjects) - Number(!!a.defaultForNewProjects) || Number(!!b.starred) - Number(!!a.starred) || time(b) - time(a))[0];
  if (!preset) return { state: "none" };
  const latest = preset.latestPublishedVersion?.number ?? 0;
  if (preset.draft?.problemCount) return { state: "problems", preset, problems: preset.draft.problemCount };
  if (preset.draft) return { state: "draft", preset, next: latest + 1 };
  return { state: "published", preset, number: latest, isDefault: preset.defaultForNewProjects === true };
}

/**
 * Plan §5.1 "Your firm's standard": one row per part (measuring rules, item list, names), each with what it decides,
 * where it stands (none yet / a draft with n problems / version n, default for new projects) and one next action.
 * Read from the presets the Library lists; nothing new is stored.
 */
export function FirmStandard({ canCreate, canSetUp }: { canCreate: boolean; canSetUp: boolean }) {
  const t = useTranslations("library");
  const ts = useTranslations("library.home.standard");
  const { org } = useOrg();
  const presets = useLibraryPresets(org.id, undefined, { layer: "org" });
  if (!presets.data) return null;
  const row = (kind: StandardKind) => {
    const s = standardState(presets.data, kind);
    const open = (label: string, primary: boolean) =>
      s.state !== "none" && (
        <Button variant={primary ? "default" : "outline"} size="sm" render={<Link href={presetHref(org.slug, s.preset)} />} nativeButton={false} data-testid="standard-action">
          {label}
        </Button>
      );
    const status =
      s.state === "none"
        ? ts(kind === "rule_set" ? "noneRuleSet" : "none")
        : s.state === "published"
          ? ts(s.isDefault ? "versionDefault" : "version", { n: s.number })
          : [s.state === "problems" ? ts("draftProblems", { n: s.problems }) : ts("draft"), ...(s.preset.latestPublishedVersion ? [ts("inUse", { n: s.preset.latestPublishedVersion.number ?? 0 })] : [])].join(" · ");
    const action =
      s.state === "none" ? (
        canSetUp ? (
          <Button variant="outline" size="sm" render={<Link href={`/${org.slug}/setup`} />} nativeButton={false} data-testid="standard-action">
            {ts("setUp")}
          </Button>
        ) : canCreate ? (
          <Button variant="outline" size="sm" render={<Link href={createHref(org.slug, kind)} />} nativeButton={false} data-testid="standard-action">
            {ts("new")}
          </Button>
        ) : null
      ) : s.state === "problems" ? (
        open(ts("fix", { n: s.problems }), false)
      ) : s.state === "draft" ? (
        open(ts("publish", { n: s.next }), true)
      ) : (
        open(ts("open"), false)
      );
    return (
      <li key={kind} className="grid grid-cols-1 items-center gap-x-4 gap-y-1 px-3 py-2 md:grid-cols-[minmax(10rem,14rem)_minmax(0,1fr)_minmax(0,16rem)_auto]" data-testid="standard-row" data-kind={kind} data-state={s.state}>
        <span className="font-medium text-foreground-strong">{t(`kindsOne.${kind}`)}</span>
        <span className="text-muted-foreground">{ts(`does.${kind}`)}</span>
        <span className={s.state === "problems" ? "text-error" : s.state === "none" ? "text-muted-foreground" : undefined} data-testid="standard-status">
          {s.state !== "none" && <span className="mr-1.5">{s.preset.name}</span>}
          <span className={s.state === "none" ? undefined : "text-muted-foreground"}>{status}</span>
        </span>
        <span className="md:text-right">{action}</span>
      </li>
    );
  };
  return (
    <Panel flush title={ts("title")} data-testid="firm-standard">
      <p className="px-3 pt-2 text-muted-foreground">{ts("intro")}</p>
      <ol className="flex flex-col divide-y divide-divider">{STANDARD_KINDS.map(row)}</ol>
    </Panel>
  );
}
