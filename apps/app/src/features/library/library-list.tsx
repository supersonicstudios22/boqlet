"use client";

import { Tooltip } from "@/components/ui/tooltip";
import Link from "next/link";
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
import { tabClass } from "@/components/nav-styles";
import { HintMark } from "@/components/ui/hint-mark";

/**
 * The Library's tables (F10 §1): one tab per kind; name, layer, based on, latest version, draft, last
 * edit, used by. System presets are read-only with "Make a copy". The org Library filters by layer;
 * a project's Library lists only its own presets (`projectId`). Tab and filters live in the URL.
 */
export function LibraryList({ projectId, canCreate }: { projectId?: string; canCreate: boolean }) {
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
          <TableHead className="label-caps">{t("columns.name")}</TableHead>
          <TableHead className="label-caps">{t("columns.layer")}</TableHead>
          <TableHead className="label-caps">{t("columns.basedOn")}</TableHead>
          <TableHead className="label-caps">{t("columns.version")}</TableHead>
          <TableHead className="label-caps">{t("columns.edited")}</TableHead>
          <TableHead className="label-caps text-right">{t("columns.usedBy")}</TableHead>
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
      <TableCell className="tabular-nums">
        <span className="flex items-center gap-2">
          {p.latestPublishedVersion ? t("preset.versionN", { n: p.latestPublishedVersion.number ?? 0 }) : <span className="text-muted-foreground">{t("preset.unpublished")}</span>}
          {p.draft && <Tag data-testid="draft-tag">{p.draft.problemCount ? t("preset.draftProblems", { n: p.draft.problemCount }) : t("preset.draft")}</Tag>}
        </span>
      </TableCell>
      <TableCell className="text-muted-foreground">
        {p.layer === "system" ? null : (
          <span className="tabular-nums">
            {p.updatedBy ? t("preset.editedBy", { name: p.updatedBy.name, when: p.updatedAt ? relativeTime(p.updatedAt) : "" }) : p.updatedAt ? relativeTime(p.updatedAt) : null}
          </span>
        )}
      </TableCell>
      <TableCell className="text-right tabular-nums">{p.usedByCount ?? 0}</TableCell>
      <TableCell className="text-right">
        {canCreate && p.layer === "system" && p.latestPublishedVersion && (
          <Button variant="outline" size="sm" render={<Link href={createHref(org.slug, p.kind, { mode: "copy", from: p.latestPublishedVersion.id, projectId })} />} nativeButton={false} data-testid="make-copy">
            {t("preset.makeCopy")}
          </Button>
        )}
      </TableCell>
    </TableRow>
  );
  return (
    <div className="flex flex-col gap-4" data-testid="library-list">
      <nav aria-label={t("home.kinds")} className="flex flex-wrap items-end gap-x-6 gap-y-2 border-b border-border">
        {LIBRARY_KINDS.map((k) => (
          <span key={k} className="flex items-end gap-x-6">
            {/* Review C-42: federation and resolution are for federated models; they sit after an "Advanced" label. */}
            {k === ADVANCED_KINDS[0] && (
              <span className="label-caps pb-2 text-muted-foreground" data-testid="library-advanced">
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
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-3">
        <p className="flex-1 text-muted-foreground">{t(`hints.${kind}`)}</p>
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
        {canCreate && (
          <Button render={<Link href={createHref(org.slug, kind, { projectId })} />} nativeButton={false} data-testid="library-new">
            {t(`home.new.${kind}`)}
          </Button>
        )}
      </div>
      {presets.isError && (
        <InlineError error={presets.error} onRetry={() => presets.refetch()} />
      )}
      {presets.isPending && <LoadingLines />}
      {presets.data && rows.length === 0 && <p className="text-muted-foreground">{t(projectId ? "home.emptyProject" : "home.empty")}</p>}
      {rows.length > 0 && table(rows, "library-table")}
      {examples.length > 0 && (
        <details className="flex flex-col gap-3" data-testid="library-examples">
          <summary className="label-caps cursor-pointer">{t("examples.title", { n: examples.length })}</summary>
          <p className="mt-2 max-w-[72ch] text-muted-foreground">{t("examples.hint")}</p>
          {table(examples, "library-examples-table")}
        </details>
      )}
    </div>
  );
}

/** The firm's own presets first, then the system's. */
const layerOrder = (p: Preset) => (p.layer === "project" ? 0 : p.layer === "org" ? 1 : 2);
