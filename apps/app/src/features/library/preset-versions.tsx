"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { usePresetVersion, usePresetVersions, useSaveDraft, type Preset, type PresetVersionInfo } from "@/api/hooks/library";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { EmptyState, Panel, PanelHeading } from "@/components/ui/panel";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { DocumentView } from "./document-view";
import { diffDocs } from "./json-diff";
import { structuredDiff, type StructuredDiff } from "./structured-diff";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";

/**
 * Versions (F10 §5): the history (number, note, by, at), any version read-only (`?version=`), two
 * versions compared (`?compare=a,b`): what changed entry by entry (review D-35), in the editors' words (BoQ items from
 * the model, calculated, entered by hand; meanings; name rules), then the JSON diff under "Technical details"; and
 * "Restore as draft" for editors.
 */
export function PresetVersions({ preset, editable }: { preset: Preset; editable: boolean }) {
  const t = useTranslations("library");
  const format = useFormatter();
  const versions = usePresetVersions(preset.id);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const viewing = params.get("version");
  const compare = params.get("compare")?.split(",").filter(Boolean) ?? [];
  const [picked, setPicked] = useState<string[]>([]);
  const go = (q: Record<string, string>) => router.replace(`${pathname}?${new URLSearchParams({ tab: "versions", ...q })}`, { scroll: false });

  if (versions.isError) {
    return (
      <InlineError error={versions.error} onRetry={() => versions.refetch()} />
    );
  }
  const list = versions.data ?? [];
  const label = (v: PresetVersionInfo) => (v.status === "draft" ? t("preset.draft") : t("preset.versionN", { n: v.number ?? 0 }));
  // Older first: drafts are the newest.
  const rank = (id: string) => {
    const v = list.find((x) => x.id === id);
    return v?.number ?? Number.MAX_SAFE_INTEGER;
  };
  const ordered = [...picked].sort((a, b) => rank(a) - rank(b));
  return (
    <div className="flex flex-col gap-3" data-testid="preset-versions">
      <div className="flex min-h-control items-center gap-3">
        <p className="max-w-prose flex-1 text-muted-foreground">{t("versions.hint")}</p>
        <Button variant="outline" disabled={picked.length !== 2} onClick={() => go({ compare: ordered.join(",") })} data-testid="compare-versions">
          {t("versions.compare")}
        </Button>
      </div>
      {versions.data && list.length === 0 && <EmptyState className="border border-border bg-panel">{t("versions.none")}</EmptyState>}
      {list.length > 0 && (
        <Panel flush>
        <Table data-testid="versions-table">
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <span className="sr-only">{t("versions.pick")}</span>
              </TableHead>
              <TableHead>{t("versions.version")}</TableHead>
              <TableHead>{t("versions.note")}</TableHead>
              <TableHead>{t("versions.by")}</TableHead>
              <TableHead>{t("versions.at")}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {list.map((v) => (
              <TableRow key={v.id} data-testid="version-row" data-version={v.id} className={cn(viewing === v.id && "bg-accent-tint")}>
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={t("versions.pickOne", { version: label(v) })}
                    checked={picked.includes(v.id)}
                    onChange={(e) => setPicked((p) => (e.target.checked ? [...p, v.id].slice(-2) : p.filter((x) => x !== v.id)))}
                    data-testid="version-pick"
                  />
                </TableCell>
                <TableCell className="tabular-nums">
                  {label(v)}
                  {v.problemCount ? <span className="ml-2 text-error">{t("preset.problems", { n: v.problemCount })}</span> : null}
                </TableCell>
                <TableCell>{v.changeNote}</TableCell>
                <TableCell className="text-muted-foreground">{v.publishedBy?.name}</TableCell>
                <TableCell className="tabular-nums text-muted-foreground">{v.publishedAt || v.updatedAt ? format.dateTime(new Date((v.publishedAt ?? v.updatedAt)!), { dateStyle: "medium", timeStyle: "short" }) : null}</TableCell>
                <TableCell className="text-right">
                  <Button variant="outline" size="sm" onClick={() => go({ version: v.id })} data-testid="view-version">
                    {t("versions.view")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </Panel>
      )}
      {compare.length === 2 && <VersionDiff preset={preset} older={compare[0]!} newer={compare[1]!} label={(id) => { const v = list.find((x) => x.id === id); return v ? label(v) : ""; }} />}
      {viewing && compare.length !== 2 && <VersionView preset={preset} versionId={viewing} editable={editable} etag={list.find((v) => v.id === viewing)?.etag} />}
    </div>
  );
}

function VersionView({ preset, versionId, editable, etag }: { preset: Preset; versionId: string; editable: boolean; etag?: string }) {
  const t = useTranslations("library");
  const version = usePresetVersion(versionId, etag);
  const restore = useSaveDraft(preset.id);
  if (!version.data) return <LoadingLines />;
  const v = version.data;
  const restorable = editable && v.status === "published";
  const doRestore = async () => {
    await restore.mutateAsync({ doc: v.doc });
    toast(t("versions.restored", { n: v.number ?? 0 }));
  };
  return (
    <section className="flex flex-col gap-3 border border-border bg-panel pb-3 [&>*:not(.panel-heading)]:mx-3" data-testid="version-view" data-version={v.id}>
      <div className="panel-heading">
        <h2 className="min-w-0 flex-1 truncate font-medium">{v.status === "draft" ? t("preset.draft") : t("preset.versionN", { n: v.number ?? 0 })}</h2>
        {restorable &&
          (preset.draft ? (
            <ConfirmDialog
              trigger={<Button variant="outline" data-testid="restore-version">{t("versions.restore")}</Button>}
              title={t("versions.restoreTitle", { n: v.number ?? 0 })}
              body={t("versions.restoreBody", { n: v.number ?? 0 })}
              confirm={t("versions.restore")}
              testId="restore-version-confirm"
              onConfirm={doRestore}
            />
          ) : (
            <Button variant="outline" onClick={() => void doRestore().catch(() => {})} loading={restore.isPending} data-testid="restore-version">
              {t("versions.restore")}
            </Button>
          ))}
      </div>
      {v.status === "published" && <p className="text-muted-foreground">{t("versions.readOnly")}</p>}
      <DocumentView doc={v.doc} fileName={`${preset.slug}-${v.number ?? "draft"}.json`} />
    </section>
  );
}

function VersionDiff({ preset, older, newer, label }: { preset: Preset; older: string; newer: string; label: (id: string) => string }) {
  const t = useTranslations("library.versions");
  const etags = new Map([[preset.draft?.id, preset.draft?.etag]]);
  const a = usePresetVersion(older, etags.get(older));
  const b = usePresetVersion(newer, etags.get(newer));
  if (!a.data || !b.data) return <LoadingLines />;
  const { rows, added, removed } = diffDocs(a.data.doc, b.data.doc);
  return (
    <section className="flex flex-col gap-3 border border-border bg-panel pb-3 [&>*:not(.panel-heading)]:mx-3" data-testid="version-diff">
      <PanelHeading>{t("diffTitle", { older: label(older), newer: label(newer) })}</PanelHeading>
      {added + removed > 0 && <StructuredDiffView diff={structuredDiff(a.data.doc, b.data.doc)} />}
      {added + removed === 0 && (
        <p className="text-muted-foreground" data-testid="diff-summary">
          {t("diffSame")}
        </p>
      )}
      {/* Plan §5.2: the stored form's line diff is a technical detail, closed under the words above. */}
      {added + removed > 0 && (
        <details>
        <summary className="cursor-pointer text-muted-foreground" data-testid="json-diff-toggle">{t("jsonDiff")}</summary>
        <p className="mt-2 text-muted-foreground" data-testid="diff-summary">
          {t("diffSummary", { added, removed })}
        </p>
        <div className="mt-2 max-h-[60vh] overflow-auto rounded-[var(--radius)] border border-border text-ui">
          <table className="w-full border-collapse font-mono">
            <tbody>
              {rows.map((r, i) =>
                r.op === "skip" ? (
                  <tr key={i} className="text-muted-foreground">
                    <td colSpan={4} className="bg-muted px-2">
                      {t("diffSkip", { n: r.count })}
                    </td>
                  </tr>
                ) : (
                  <tr key={i} data-op={r.op} className={cn(r.op === "added" && "bg-change/10", r.op === "removed" && "bg-error/10")}>
                    <td className="w-12 pr-2 text-right text-muted-foreground tabular-nums select-none">{r.a ?? ""}</td>
                    <td className="w-12 pr-2 text-right text-muted-foreground tabular-nums select-none">{r.b ?? ""}</td>
                    <td className="w-4 select-none">{r.op === "added" ? "+" : r.op === "removed" ? "−" : ""}</td>
                    <td className="whitespace-pre">{r.text}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
        </details>
      )}
    </section>
  );
}

/** Review D-35: the entries each version adds, changes and removes, by section, and the settings that differ. */
function StructuredDiffView({ diff }: { diff: StructuredDiff }) {
  const t = useTranslations("library.versions");
  // A nested key reads as "Code list › Codes" (`codeList.codes`).
  const word = (part: string) => (t.has(`sections.${part}`) ? t(`sections.${part}`) : part);
  const section = (key: string) => key.split(".").map(word).join(" › ");
  const changed = diff.sections.filter((s) => s.entries.length > 0);
  return (
    <div className="flex flex-col gap-4" data-testid="structured-diff">
      <h3 className="font-medium text-foreground-strong">{t("whatChanged")}</h3>
      {changed.length === 0 && diff.settings.length === 0 && <p className="text-muted-foreground">{t("noEntryChanged")}</p>}
      {changed.map((s) => (
        <div key={s.key} className="flex flex-col gap-1" data-testid={`diff-section-${s.key}`}>
          <h4 className="font-medium">{section(s.key)}</h4>
          <ul className="flex flex-col gap-0.5">
            {s.entries.map((e) => (
              <li key={`${e.change}:${e.id}`} className="flex flex-wrap gap-x-2" data-change={e.change} data-testid="diff-entry">
                <span className={cn("label-caps w-20 shrink-0", e.change === "added" && "text-change", e.change === "removed" && "text-error")}>{t(`change.${e.change}`)}</span>
                <span>{e.label ?? e.id}</span>
                {e.label && e.label !== e.id && <span className="font-mono text-muted-foreground">{e.id}</span>}
                {e.fields && e.fields.length > 0 && <span className="text-muted-foreground">{t("fields", { fields: e.fields.join(", ") })}</span>}
              </li>
            ))}
          </ul>
          {s.unchanged > 0 && <p className="text-muted-foreground">{t("unchanged", { n: s.unchanged })}</p>}
        </div>
      ))}
      {diff.settings.length > 0 && (
        <p data-testid="diff-settings">
          <span className="label-caps mr-2">{t("settingsChanged")}</span>
          {diff.settings.map(section).join(", ")}
        </p>
      )}
    </div>
  );
}
