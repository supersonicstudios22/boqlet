"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { useRelativeTime } from "@/i18n/use-relative-time";

type Overview = Schemas["TeamOverview"];
type Person = Schemas["UserRef"];

/** `GET /orgs/{orgId}/team` (review D-30). */
export function useTeamOverview(orgId: string) {
  return useQuery({
    queryKey: ["team", orgId],
    queryFn: async () => (await api.GET("/orgs/{orgId}/team", { params: { path: { orgId } } })).data!,
  });
}

/** The people an item names, for the person filter: who submitted, reviews, approved, ran, owns or confirmed it. */
function peopleOf(item: object): Person[] {
  const i = item as Partial<Schemas["TeamReview"] & Schemas["TeamQuestions"] & Schemas["TeamOutdated"] & Schemas["TeamConfirmation"]>;
  return [i.submittedBy, i.approvedBy, i.runBy, i.owner, i.confirmedBy, ...(i.reviewers ?? [])].filter((p): p is Person => !!p);
}

/**
 * S-team (review D-30, LEAD-010): the department's state for its lead: open reviews and their age, blocking questions per
 * BoQ, BoQs behind a newer model version, confirmations of the last 30 days; filters by project and person. Owners and
 * admins see every project, a lead the projects they lead.
 */
export function TeamView() {
  const t = useTranslations("projects.team");
  const { org } = useOrg();
  const relative = useRelativeTime();
  const overview = useTeamOverview(org.id);
  const [project, setProject] = useState("");
  const [person, setPerson] = useState("");
  if (overview.isError) return <InlineError error={overview.error} onRetry={() => overview.refetch()} />;
  if (overview.isPending) return <LoadingLines />;
  const data: Overview = overview.data;
  const everyone = new Map<string, Person>();
  for (const item of [...data.reviews, ...data.questions, ...data.outdated, ...data.confirmations]) for (const p of peopleOf(item)) everyone.set(p.id, p);
  const shown = <T extends { projectId: string }>(list: T[]) =>
    list.filter((item) => (!project || item.projectId === project) && (!person || peopleOf(item).some((p) => p.id === person)));
  const reviews = shown(data.reviews);
  const questions = shown(data.questions);
  const outdated = shown(data.outdated);
  const confirmations = shown(data.confirmations);
  const name = (p?: Person) => p?.name ?? "—";
  const when = (at?: string) => (at ? relative(at) : "—");

  return (
    <div className="flex flex-col gap-10" data-testid="team-view">
      <p className="text-muted-foreground">{data.scope === "org" ? t("scopeOrg") : t("scopeLed", { count: data.projects.length })}</p>
      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="label-caps text-muted-foreground">{t("project")}</span>
          <NativeSelect className="w-64" value={project} onChange={(e) => setProject(e.target.value)} data-testid="team-project">
            <option value="">{t("allProjects")}</option>
            {data.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </NativeSelect>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label-caps text-muted-foreground">{t("person")}</span>
          <NativeSelect className="w-64" value={person} onChange={(e) => setPerson(e.target.value)} data-testid="team-person">
            <option value="">{t("everyone")}</option>
            {[...everyone.values()]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </NativeSelect>
        </label>
      </div>

      <Section title={t("reviews")} count={reviews.length} empty={t("noReviews")} testId="team-reviews">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("boq")}</TableHead>
              <TableHead>{t("status")}</TableHead>
              <TableHead>{t("submittedBy")}</TableHead>
              <TableHead>{t("reviewers")}</TableHead>
              <TableHead>{t("waiting")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reviews.map((r) => (
              <TableRow key={r.revisionId} data-testid="team-review">
                <TableCell>
                  <Link href={r.url} className="hover:underline">
                    {t("boqVersion", { boq: r.boqName, label: r.label })}
                  </Link>
                  <span className="block text-muted-foreground">{r.projectName}</span>
                </TableCell>
                <TableCell>{t(`statuses.${r.status}`)}</TableCell>
                <TableCell>{name(r.submittedBy)}</TableCell>
                <TableCell>{r.reviewers.map((p) => p.name).join(", ") || "—"}</TableCell>
                <TableCell className="tabular-nums">{when(r.status === "approved" ? r.approvedAt : r.submittedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section title={t("questions")} count={questions.length} empty={t("noQuestions")} testId="team-questions">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("boq")}</TableHead>
              <TableHead>{t("blocking")}</TableHead>
              <TableHead>{t("runBy")}</TableHead>
              <TableHead>{t("since")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {questions.map((q) => (
              <TableRow key={q.boqId}>
                <TableCell>
                  <Link href={q.url} className="hover:underline">
                    {q.boqName}
                  </Link>
                  <span className="block text-muted-foreground">{q.projectName}</span>
                </TableCell>
                <TableCell className="tabular-nums">{q.blocking}</TableCell>
                <TableCell>{name(q.runBy)}</TableCell>
                <TableCell className="tabular-nums">{when(q.since)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section title={t("outdated")} count={outdated.length} empty={t("noOutdated")} testId="team-outdated">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("boq")}</TableHead>
              <TableHead>{t("model")}</TableHead>
              <TableHead>{t("owner")}</TableHead>
              <TableHead>{t("uploaded")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {outdated.map((o) => (
              <TableRow key={`${o.boqId}-${o.model}`}>
                <TableCell>
                  <Link href={o.url} className="hover:underline">
                    {o.boqName}
                  </Link>
                  <span className="block text-muted-foreground">{o.projectName}</span>
                </TableCell>
                <TableCell>{t("modelVersions", { model: o.model, used: o.usedVersion, latest: o.latestVersion })}</TableCell>
                <TableCell>{name(o.owner)}</TableCell>
                <TableCell className="tabular-nums">{when(o.latestAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section title={t("confirmations")} count={confirmations.length} empty={t("noConfirmations")} testId="team-confirmations">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("boq")}</TableHead>
              <TableHead>{t("confirmedBy")}</TableHead>
              <TableHead>{t("confirmedAt")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {confirmations.map((c) => (
              <TableRow key={c.boqId}>
                <TableCell>
                  <Link href={c.url} className="hover:underline">
                    {c.boqName}
                  </Link>
                  <span className="block text-muted-foreground">{c.projectName}</span>
                </TableCell>
                <TableCell>{name(c.confirmedBy)}</TableCell>
                <TableCell className="tabular-nums">{when(c.confirmedAt)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>
    </div>
  );
}

function Section({ title, count, empty, testId, children }: { title: string; count: number; empty: string; testId: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3" data-testid={testId} data-count={count}>
      <h2 className="label-caps">
        {title} <span className="tabular-nums text-muted-foreground">{count}</span>
      </h2>
      {count === 0 ? <p className="text-muted-foreground">{empty}</p> : children}
    </section>
  );
}
