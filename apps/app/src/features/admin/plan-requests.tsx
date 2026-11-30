"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { Schemas } from "@ifc-boq/api";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export type PlanRequest = Schemas["PlanRequest"];

/**
 * Plans owners asked for (review D-19): when, which org (on the overview), the plan they are on and the
 * one they asked for, who asked, their message, and whether it is still open. The operator sets the plan
 * on the org's page; that handles the request.
 */
export function PlanRequestsTable({ requests, showOrg, testId }: { requests: PlanRequest[]; showOrg: boolean; testId: string }) {
  const t = useTranslations("admin.planRequests");
  const format = useFormatter();
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: "medium", timeStyle: "short" });
  return (
    <Table data-testid={testId}>
      <TableHeader>
        <TableRow>
          <TableHead>{t("at")}</TableHead>
          {showOrg && <TableHead>{t("org")}</TableHead>}
          <TableHead>{t("plan")}</TableHead>
          <TableHead>{t("by")}</TableHead>
          <TableHead>{t("message")}</TableHead>
          <TableHead>{t("status")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {requests.map((r) => (
          <TableRow key={r.id} data-testid="plan-request" data-plan={r.planId} data-open={r.handledAt ? "false" : "true"}>
            <TableCell className="whitespace-nowrap">{date(r.createdAt)}</TableCell>
            {showOrg && (
              <TableCell>
                <Link href={`/admin/orgs/${r.orgId}`} className="text-link underline-offset-4 hover:underline">
                  {r.orgName}
                </Link>
              </TableCell>
            )}
            <TableCell className="whitespace-nowrap">{r.currentPlanId ? t("from", { from: r.currentPlanId, to: r.planName }) : r.planName}</TableCell>
            <TableCell>{r.requestedBy ? `${r.requestedBy.name}${r.requestedBy.email ? ` (${r.requestedBy.email})` : ""}` : t("unknown")}</TableCell>
            <TableCell className="max-w-md whitespace-pre-wrap break-words">{r.message ?? ""}</TableCell>
            <TableCell className="whitespace-nowrap">{r.handledAt ? t("handled", { date: date(r.handledAt) }) : t("open")}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
