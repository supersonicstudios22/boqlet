"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { toast } from "sonner";
import { api } from "@/api/client";
import { freeSeatRoles, useEntitlements, useQuota } from "@/api/hooks/billing";
import { isApiError } from "@/api/errors";
import { keys } from "@/api/keys";
import { useMe } from "@/api/hooks/me";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Panel } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { orgCan, type OrgRole } from "@/lib/permissions";
import { fullQuotaKey } from "@/lib/quota-message";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { idempotencyHeaders } from "@/api/idempotency";
import type { Schemas } from "@ifc-boq/api";
import { useProjects } from "@/api/hooks/projects";
import { PROJECT_ROLES, TeamsSettings } from "./teams-settings";
import { setInviteProjectRole, toggleInviteProject, type InviteProject } from "./invite-projects";

const ROLES: OrgRole[] = ["owner", "admin", "library_editor", "member"];

/** S22: members (role, remove), invitations (invite, resend, revoke; F01 §5–§8) and teams (review D-31). */
export function MembersSettings() {
  const t = useTranslations("settings.members");
  const roles = useTranslations("common.roles");
  const projectRoles = useTranslations("projects.list.roles");
  const format = useFormatter();
  const relativeTime = useRelativeTime();
  const message = useErrorMessage();
  const { org, role: myRole, can } = useOrg();
  const me = useMe();
  const client = useQueryClient();
  const manage = can("manageMembers");
  // Only those who may make owners (src/lib/permissions.ts, TF-024) give or change the owner role.
  const assignable = ROLES.filter((r) => r !== "owner" || orgCan(myRole, "makeOwner"));

  const members = useQuery({
    queryKey: keys.members(org.id),
    queryFn: async () => (await api.GET("/orgs/{orgId}/members", { params: { path: { orgId: org.id } } })).data!,
  });
  const invitations = useQuery({
    queryKey: ["invitations", org.id],
    enabled: manage,
    queryFn: async () => (await api.GET("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } } })).data!,
  });
  // The seat quota beside the invite comes from the entitlements: every change here can move it (QA BUG-016).
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.members(org.id) }),
      client.invalidateQueries({ queryKey: ["invitations", org.id] }),
      client.invalidateQueries({ queryKey: keys.entitlements(org.id) }),
    ]);

  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<OrgRole>("member");
  // Review D-31, E-38: the projects the person joins on accepting, each with its own project role (ticked order).
  const [inviteProjects, setInviteProjects] = useState<InviteProject[]>([]);
  const activeProjects = useProjects(org.id, { status: "active" });
  const invite = useMutation({
    mutationFn: async () => {
      const body = { email: email.trim(), role: inviteRole, ...(inviteProjects.length ? { projects: inviteProjects } : {}) };
      return (await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body, headers: idempotencyHeaders(`inviteMember:${org.id}`, body) })).data!;
    },
    onSuccess: async (inv) => {
      toast(t("invited", { email: inv.email }));
      setEmail("");
      setInviteProjects([]);
      await refresh();
    },
    // 402 opens the limit dialog (global handler); other errors show under the form.
    onError: () => {},
  });

  const changeRole = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: OrgRole }) =>
      api.PATCH("/orgs/{orgId}/members/{userId}", { params: { path: { orgId: org.id, userId } }, body: { role } }),
    onSuccess: refresh,
    onError: (e) => {
      toast.error(message(e));
      void refresh();
    },
  });
  const removeMember = useMutation({
    mutationFn: async (userId: string) => api.DELETE("/orgs/{orgId}/members/{userId}", { params: { path: { orgId: org.id, userId } } }),
    onSuccess: refresh,
    onError: (e) => toast.error(message(e)),
  });
  const resend = useMutation({
    mutationFn: async (invitationId: string) =>
      api.POST("/orgs/{orgId}/invitations/{invitationId}/resend", { params: { path: { orgId: org.id, invitationId } }, headers: idempotencyHeaders(`resendOrgInvitation:${invitationId}`) }),
    onSuccess: async () => {
      toast(t("resent"));
      await refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: async (invitationId: string) =>
      api.DELETE("/orgs/{orgId}/invitations/{invitationId}", { params: { path: { orgId: org.id, invitationId } } }),
    onSuccess: refresh,
  });

  const seats = useQuota(org.id, "seats");
  // Review D-20: on a plan where viewers or approvers use no seat, a new member needs none until given another project role.
  const free = freeSeatRoles(useEntitlements(org.id).data?.limits as Record<string, unknown> | undefined);
  const blocked = !!seats?.full && !(free && inviteRole === "member");
  const inviteError = invite.error && !(isApiError(invite.error) && invite.error.status === 402) ? message(invite.error) : null;

  return (
    <div className="flex flex-col gap-4">
      {/* P64: the invite is one row in a panel, its projects and the seat quota under it. */}
      {manage && (
        <Panel title={t("invite")} bodyClassName="flex max-w-3xl flex-col gap-2">
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim()) invite.mutate();
            }}
            data-testid="invite-form"
          >
            <Field id="invite-email" label={t("email")} className="min-w-56 flex-1" error={inviteError ?? undefined}>
              <Input id="invite-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="invite-email" />
            </Field>
            <Field id="invite-role" label={t("role")}>
              <NativeSelect id="invite-role" value={inviteRole} onChange={(e) => setInviteRole(e.target.value as OrgRole)} data-testid="invite-role">
                {assignable.map((r) => (
                  <option key={r} value={r}>
                    {roles(r)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Button type="submit" disabled={blocked} loading={invite.isPending} aria-describedby={blocked ? "invite-quota" : undefined} data-testid="invite-submit">
              {t("invite")}
            </Button>
          </form>
          {!!activeProjects.data?.length && (
            <details data-testid="invite-projects">
              <summary className="cursor-pointer text-link">{inviteProjects.length ? t("inviteProjectsChosen", { n: inviteProjects.length }) : t("inviteProjects")}</summary>
              <div className="mt-2 flex flex-col gap-2">
                <p className="text-muted-foreground">{t("inviteProjectsHint")}</p>
                <ul className="flex flex-col gap-1">
                  {activeProjects.data.filter((p) => !p.sample).map((p) => {
                    const chosen = inviteProjects.find((c) => c.projectId === p.id);
                    return (
                      <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_12rem] items-center gap-3">
                        <label className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={!!chosen}
                            onChange={(e) => setInviteProjects((now) => toggleInviteProject(now, p.id, e.target.checked))}
                            data-testid={`invite-project-${p.name}`}
                          />
                          <span className="truncate">{p.name}</span>
                        </label>
                        {chosen && (
                          <NativeSelect
                            aria-label={t("inviteProjectRoleOf", { project: p.name })}
                            value={chosen.role}
                            onChange={(e) => setInviteProjects((now) => setInviteProjectRole(now, p.id, e.target.value as Schemas["ProjectRole"]))}
                            data-testid={`invite-project-role-${p.name}`}
                          >
                            {PROJECT_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {projectRoles(r)}
                              </option>
                            ))}
                          </NativeSelect>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </details>
          )}
          {/* Review C-44: the seat quota beside the invite, and why it is disabled when the plan is full. */}
          {seats && (
            <p className={blocked ? "text-error" : "text-muted-foreground"} id="invite-quota" data-testid="invite-quota" data-full={seats.full}>
              {seats.full ? t(fullQuotaKey(seats, "seatsFull", "seatsOver"), { used: seats.used, max: seats.max }) : t("seatsUsed", { used: seats.used, max: seats.max })}
              {free && <> {t("seatsFree", { roles: free })}</>}
            </p>
          )}
        </Panel>
      )}

      <Panel title={t("members")} flush>
        {members.isError && (
          <div className="p-3">
            <InlineError error={members.error} onRetry={() => members.refetch()} />
          </div>
        )}
        {members.isPending && (
          <div className="p-3">
            <LoadingLines />
          </div>
        )}
        {members.data && (
          <Table data-testid="members-table">
            <TableHeader>
              <TableRow>
                <TableHead>{t("name")}</TableHead>
                <TableHead>{t("email")}</TableHead>
                <TableHead>{t("role")}</TableHead>
                <TableHead>{t("joined")}</TableHead>
                <TableHead>{t("lastActive")}</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.data.map((m) => {
                const self = m.user.id === me.data?.user.id;
                const canEdit = manage && !self && (m.role !== "owner" || orgCan(myRole, "makeOwner"));
                return (
                  <TableRow key={m.user.id} data-testid={`member-${m.user.email}`}>
                    <TableCell>{m.user.name}</TableCell>
                    <TableCell className="text-muted-foreground">{m.user.email}</TableCell>
                    <TableCell>
                      {canEdit ? (
                        <NativeSelect
                          aria-label={t("roleOf", { name: m.user.name })}
                          value={m.role}
                          onChange={(e) => changeRole.mutate({ userId: m.user.id, role: e.target.value as OrgRole })}
                        >
                          {assignable.concat(assignable.includes(m.role) ? [] : [m.role]).map((r) => (
                            <option key={r} value={r}>
                              {roles(r)}
                            </option>
                          ))}
                        </NativeSelect>
                      ) : (
                        roles(m.role)
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-data">{format.dateTime(new Date(m.createdAt), { dateStyle: "medium" })}</TableCell>
                    <TableCell className="font-mono text-data">{m.lastActiveAt ? relativeTime(m.lastActiveAt) : t("never")}</TableCell>
                    <TableCell className="text-right">
                      {canEdit && (
                        <ConfirmDialog
                          trigger={
                            <Button variant="ghost" size="sm" aria-label={t("removeOf", { name: m.user.name })}>
                              {t("remove")}
                            </Button>
                          }
                          title={t("removeTitle", { name: m.user.name, org: org.name })}
                          body={t("removeBody")}
                          confirm={t("remove")}
                          destructive
                          testId="member-remove-confirm"
                          onConfirm={() => removeMember.mutateAsync(m.user.id)}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Panel>

      <TeamsSettings />

      {manage && (
        <Panel title={t("invitations")} flush>
          {invitations.isPending && (
            <div className="p-3">
              <LoadingLines lines={2} />
            </div>
          )}
          {invitations.isError && (
            <div className="p-3">
              <InlineError error={invitations.error} onRetry={() => invitations.refetch()} />
            </div>
          )}
          {invitations.data?.length === 0 && <EmptyState>{t("noInvitations")}</EmptyState>}
          {!!invitations.data?.length && (
            <Table data-testid="invitations-table">
              <TableHeader>
                <TableRow>
                  <TableHead>{t("email")}</TableHead>
                  <TableHead>{t("role")}</TableHead>
                  <TableHead>{t("status")}</TableHead>
                  <TableHead>{t("expires")}</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.data.map((inv) => (
                  <TableRow key={inv.id} data-testid={`invitation-${inv.email}`}>
                    <TableCell>
                      {inv.email}
                      {!!inv.projects?.length && (
                        <span className="block text-muted-foreground" data-testid="invitation-projects">
                          {t("invitationProjects", { projects: inv.projects.map((p) => `${p.projectName ?? ""} (${projectRoles(p.role)})`).join(", ") })}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>{roles(inv.role)}</TableCell>
                    <TableCell>{t(`invitationStatus.${inv.status}`)}</TableCell>
                    <TableCell className="font-mono text-data">{format.dateTime(new Date(inv.expiresAt), { dateStyle: "medium" })}</TableCell>
                    <TableCell className="flex justify-end gap-2">
                      {(inv.status === "pending" || inv.status === "expired") && (
                        <>
                          {inv.status === "pending" && (
                            <Button variant="ghost" size="sm" loading={resend.isPending && resend.variables === inv.id} onClick={() => resend.mutate(inv.id)}>
                              {t("resend")}
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" loading={revoke.isPending && revoke.variables === inv.id} onClick={() => revoke.mutate(inv.id)}>
                            {t("revoke")}
                          </Button>
                        </>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Panel>
      )}
    </div>
  );
}
