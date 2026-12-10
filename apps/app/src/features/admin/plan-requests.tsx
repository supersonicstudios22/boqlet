"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import type { Schemas } from "@ifc-boq/api";
import { useAdminClosePlanRequest } from "@/api/hooks/admin";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReasonDialog } from "./reason-dialog";

export type PlanRequest = Schemas["PlanRequest"];

/**
 * Plans owners asked for (review D-19): when, which org (on the overview), the plan they are on and the
 * one they asked for, who asked, their message, and whether it is still open. The operator sets the plan
 * on the org's page; that handles the request. One they won't act on is closed with a reason the owner sees
 * on the billing page (review E-25).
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
          <TableHead>
            <span className="sr-only">{t("actions")}</span>
          </TableHead>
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
            {/* BUG-084: the name and the email each on a line of their own, and a narrower message, so the table,
                its "Close request" button included, fits beside the console's nav at 1440 px. */}
            <TableCell className="max-w-56 whitespace-normal" data-testid="plan-request-by">
              {r.requestedBy ? (
                <span className="flex flex-col">
                  <span className="break-words">{r.requestedBy.name}</span>
                  {r.requestedBy.email && <span className="text-muted-foreground [overflow-wrap:anywhere]">{r.requestedBy.email}</span>}
                </span>
              ) : (
                t("unknown")
              )}
            </TableCell>
            <TableCell className="max-w-xs whitespace-pre-wrap break-words">{r.message ?? ""}</TableCell>
            <TableCell className="max-w-xs" data-testid="plan-request-status">
              {r.handledAt && r.closedReason ? (
                <span className="flex flex-col">
                  <span className="whitespace-nowrap">{t("closed", { date: date(r.handledAt) })}</span>
                  <span className="whitespace-pre-wrap break-words text-muted-foreground">{r.closedReason}</span>
                </span>
              ) : r.handledAt ? (
                <span className="whitespace-nowrap">{t("handled", { date: date(r.handledAt) })}</span>
              ) : (
                t("open")
              )}
            </TableCell>
            <TableCell className="whitespace-nowrap">{!r.handledAt && <CloseRequest request={r} />}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Review E-25: "Close request" with a reason for the owner; the plan stays as it is and the owner can ask again. */
function CloseRequest({ request }: { request: PlanRequest }) {
  const t = useTranslations("admin.planRequests");
  const close = useAdminClosePlanRequest();
  return (
    <ReasonDialog
      testId={`plan-request-close-${request.id}`}
      trigger={
        <Button variant="outline" size="sm" data-testid="plan-request-close">
          {t("close")}
        </Button>
      }
      title={t("closeTitle", { plan: request.planName, org: request.orgName })}
      body={t("closeBody")}
      submit={t("close")}
      onSubmit={async (reason) => {
        await close.mutateAsync({ requestId: request.id, reason });
        toast.success(t("closedToast"));
      }}
    />
  );
}
