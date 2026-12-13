"use client";

import { useMemo, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useNames } from "@/api/hooks/models";
import { useTerms } from "@/api/hooks/decisions";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { termLabel } from "@/features/questions/model";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InlineError } from "@/components/errors/inline-error";
import { Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { LoadingText } from "@/components/loading";

/**
 * The names preview (F03 §5): distinct material and type names in the model and whether the project's Names
 * (dictionaries) understand them, so upcoming name questions are visible before generating. A meaning shows by its
 * label, never its id (DEC-417).
 */
export function NamesPreview({ versionId }: { versionId: string }) {
  const t = useTranslations("models.names");
  const [open, setOpen] = useState(false);
  const names = useNames(versionId, open);
  const rows = useMemo(() => [...(names.data?.names ?? [])].sort((a, b) => Number(!!a.term) - Number(!!b.term) || b.count - a.count), [names.data]);
  const unresolved = rows.filter((n) => !n.term).length;

  return (
    <Panel
      title={t("title")}
      data-testid="names-preview"
      flush
      end={
        !open && (
          <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="load-names">
            {t("load")}
          </Button>
        )
      }
    >
      {/* Plan §6: once read, the one-line summary takes the intro's place. */}
      {names.data ? (
        <p className="max-w-prose px-3 py-2 text-foreground-strong" data-testid="names-summary">
          {t("summary", { total: rows.length, unresolved })}
        </p>
      ) : (
        <p className="max-w-prose px-3 py-2 text-muted-foreground">{t("intro")}</p>
      )}
      {names.isError && <InlineError error={names.error} onRetry={() => names.refetch()} />}
      {names.isFetching && <LoadingText className="px-3 pb-2">{t("loading")}</LoadingText>}
      {names.data && <NamesTable rows={rows} />}
    </Panel>
  );
}

type NameRow = NonNullable<ReturnType<typeof useNames>["data"]>["names"][number];

/** The names read, each with its meaning by label (the project's terms, fetched once the names are). */
function NamesTable({ rows }: { rows: NameRow[] }) {
  const t = useTranslations("models.names");
  const format = useFormatter();
  const locale = useLocale();
  const { org } = useOrg();
  const { project } = useProjectScope();
  const terms = useTerms(org.id, project.id);
  const byId = useMemo(() => new Map((terms.data ?? []).map((x) => [x.id, x])), [terms.data]);
  const meaning = (id: string) => {
    const term = byId.get(id);
    return term ? termLabel(term, locale) : id;
  };
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("field")}</TableHead>
          <TableHead>{t("name")}</TableHead>
          <TableHead>{t("term")}</TableHead>
          <TableHead className="text-right">{t("elements")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((n) => (
          <TableRow key={`${n.field}:${n.raw}`}>
            <TableCell className="text-muted-foreground">{n.field}</TableCell>
            <TableCell>{n.raw}</TableCell>
            <TableCell>{n.term ? meaning(n.term) : <StatusTag kind="attention">{n.worthAsking ? t("willAsk") : t("unresolved")}</StatusTag>}</TableCell>
            <TableCell className="data text-right tabular-nums">{format.number(n.count)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
