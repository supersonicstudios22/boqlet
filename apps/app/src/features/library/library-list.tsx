"use client";

import { Tooltip } from "@/components/ui/tooltip";
import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useLibraryPresets, type Preset, type PresetKind, type PresetLayer } from "@/api/hooks/library";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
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
 * The Library's tables (F10 §1): one tab per kind; name, layer, based on, latest version, draft, last
 * edit, used by. System presets are read-only with "Make a copy". The org Library filters by layer;
 * a project's Library lists only its own presets (`projectId`). Tab and filters live in the URL.
 *
 * P64: in the org Library the kinds are the shell's tab row and "New <kind>" the top bar's primary, after the page's
 * own `actions`. A project's Library keeps them in the page: the shell's tab row and actions are the project's there.
 */
export function LibraryList({ projectId, canCreate, actions }: { projectId?: string; canCreate: boolean; actions?: ReactNode }) {
  const t = useTranslations("library");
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
        {canCreate && p.layer === "system" && p.latestPublishedVersion && (
          <Button variant="outline" size="sm" render={<Link href={createHref(org.slug, p.kind, { mode: "copy", from: p.latestPublishedVersion.id, projectId })} />} nativeButton={false} data-testid="make-copy">
            {t("preset.makeCopy")}
          </Button>
        )}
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
          <EmptyState>{t(projectId ? "home.emptyProject" : "home.empty")}</EmptyState>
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
