"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { useProjects } from "@/api/hooks/projects";
import { NativeSelect } from "@/components/native-select";
import { EmptyState, Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { PageTitle } from "@/components/shell/page-chrome";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { useCanCreateProjects } from "@/features/projects/project-creation";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";
import { ProjectsActions } from "@/features/projects/sample";

/** All projects I can see, active or archived, with a search (F02). */
export default function ProjectsPage() {
  const t = useTranslations("projects.list");
  const relativeTime = useRelativeTime();
  const { org } = useOrg();
  const canCreate = useCanCreateProjects();
  usePageTitle(2, t("title"), org.name);
  const [status, setStatus] = useState<"active" | "archived">("active");
  const [q, setQ] = useState("");
  // Review D-17: a project the plan made read-only is listed with the active ones (marked), not with the archive.
  const listed = useProjects(org.id, q ? { q } : {});
  const projects = { ...listed, data: listed.data?.filter((p) => (status === "active") === (p.status === "active" || !!p.lockedByPlan)) };
  return (
    <div className="flex flex-col gap-3">
      <PageTitle>{t("title")}</PageTitle>
      <ProjectsActions org={org} canCreate={canCreate} />
      {/* P64: the search and the status filter the list: a toolbar row over it, not top-bar actions. */}
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label={t("search")} placeholder={t("search")} value={q} onChange={(e) => setQ(e.target.value)} className="w-full max-w-xs" />
        <NativeSelect aria-label={t("status")} value={status} onChange={(e) => setStatus(e.target.value as "active" | "archived")} data-testid="project-status-filter">
          <option value="active">{t("active")}</option>
          <option value="archived">{t("archived")}</option>
        </NativeSelect>
      </div>
      <Panel flush>
        {projects.isError && (
          <div className="px-3 py-3">
            <InlineError error={projects.error} onRetry={() => projects.refetch()} />
          </div>
        )}
        {projects.isPending && <LoadingLines className="px-3 py-3" />}
        {/* Review C-32 (G-017): someone who may not create projects isn't pointed to a "New project" they don't have. */}
        {projects.data?.length === 0 && (
          <EmptyState data-testid="projects-empty" data-variant={canCreate ? "create" : "member"}>
            {canCreate ? t("empty") : t("emptyMember", { org: org.name })}
          </EmptyState>
        )}
        {!!projects.data?.length && (
          <Table data-testid="projects-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t("name")}</TableHead>
                <TableHead>{t("code")}</TableHead>
                <TableHead>{t("client")}</TableHead>
                <TableHead>{t("myRole")}</TableHead>
                <TableHead>{t("lastActivity")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {projects.data.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="max-w-[28rem] truncate" title={p.name}>
                    <Link href={`/${org.slug}/projects/${p.id}`} className="text-foreground-strong hover:underline">
                      {p.name}
                    </Link>
                    {p.lockedByPlan && (
                      <StatusTag kind="quiet" className="ml-2">
                        {t("lockedByPlan")}
                      </StatusTag>
                    )}
                  </TableCell>
                  <TableCell className="data text-muted-foreground">{p.code}</TableCell>
                  <TableCell className="text-muted-foreground">{p.client}</TableCell>
                  <TableCell>{p.myRole ? t(`roles.${p.myRole}`) : null}</TableCell>
                  <TableCell className="tabular-nums text-muted-foreground">
                    {p.lastActivityAt ? relativeTime(p.lastActivityAt) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Panel>
    </div>
  );
}
