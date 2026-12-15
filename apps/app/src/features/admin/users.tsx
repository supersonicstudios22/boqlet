"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useAdminEndSession, useAdminUsers } from "@/api/hooks/admin";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { PageTitle } from "@/components/shell/page-chrome";
import { EmptyState, Panel } from "@/components/ui/panel";
import { sessionDevice } from "@/auth/session-device";
import { useDebounced } from "@/lib/use-debounced";
import { attributionLabel } from "@/lib/attribution";

/** S36 users (F19 §5): orgs and roles, last sign-in, the active session; end it for a support case. */
export function AdminUsersView() {
  const t = useTranslations("admin.users");
  const tr = useTranslations("common.roles");
  const ts = useTranslations("auth.session");
  const format = useFormatter();
  const [q, setQ] = useState("");
  const search = useDebounced(q.trim(), 250);
  const users = useAdminUsers(search);
  const end = useAdminEndSession();
  const rows = users.data?.pages.flatMap((p) => p.items) ?? [];
  const date = (d: string | null | undefined) => (d ? format.dateTime(new Date(d), { dateStyle: "medium", timeStyle: "short" }) : "—");
  return (
    <div className="flex flex-col gap-4" data-testid="admin-users">
      <PageTitle>{t("title")}</PageTitle>
      {/* P64: the search is the page's toolbar row, its label inline. */}
      <label className="flex items-center gap-1.5 self-start">
        <span className="text-muted-foreground">{t("search")}</span>
        <Input type="search" className="w-64" value={q} onChange={(e) => setQ(e.target.value)} data-testid="users-search" />
      </label>
      {users.isError && <InlineError error={users.error} onRetry={() => users.refetch()} />}
      {users.isPending && <LoadingLines />}
      {users.data && rows.length === 0 && (
        <Panel flush>
          <EmptyState>{t("none")}</EmptyState>
        </Panel>
      )}
      {rows.length > 0 && (
        <Panel flush>
        <Table data-testid="users-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t("name")}</TableHead>
              <TableHead>{t("email")}</TableHead>
              <TableHead>{t("orgs")}</TableHead>
              <TableHead>{t("lastSignIn")}</TableHead>
              <TableHead>{t("created")}</TableHead>
              <TableHead>{t("source")}</TableHead>
              <TableHead>{t("session")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((u) => (
              <TableRow key={u.id} data-testid={`users-row-${u.email}`}>
                <TableCell>{u.name}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>{(u.orgs ?? []).map((o) => t("orgRole", { org: o.orgName ?? "", role: o.role && tr.has(o.role) ? tr(o.role) : (o.role ?? "") })).join(", ")}</TableCell>
                <TableCell>{date(u.lastSignInAt)}</TableCell>
                <TableCell>{date(u.createdAt)}</TableCell>
                {/* Where the account's public sign-up came from (its page's utm_* and ref). */}
                <TableCell data-testid={`users-source-${u.email}`}>{attributionLabel(u.signUpAttribution) || t("noSource")}</TableCell>
                <TableCell>
                  {u.activeSession ? (
                    <div className="flex items-center gap-3">
                      <span data-testid={`users-session-${u.email}`}>{sessionDevice(ts, u.activeSession)}</span>
                      <ConfirmDialog
                        trigger={
                          <Button variant="outline" size="sm" data-testid={`users-end-${u.email}`}>
                            {t("endSession")}
                          </Button>
                        }
                        title={t("endSessionTitle", { name: u.name })}
                        body={t("endSessionBody", { device: sessionDevice(ts, u.activeSession) })}
                        confirm={t("endSession")}
                        destructive
                        testId="users-end-confirm"
                        onConfirm={async () => {
                          await end.mutateAsync(u.id);
                          toast.success(t("ended"));
                        }}
                      />
                    </div>
                  ) : (
                    <span className="text-muted-foreground">{t("noSession")}</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </Panel>
      )}
      {users.hasNextPage && (
        <Button variant="outline" className="self-start" onClick={() => users.fetchNextPage()} loading={users.isFetchingNextPage}>
          {t("more")}
        </Button>
      )}
    </div>
  );
}
