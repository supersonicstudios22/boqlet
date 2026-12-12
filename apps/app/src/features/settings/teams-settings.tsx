"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineError } from "@/components/errors/inline-error";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { LoadingLines } from "@/components/loading";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EmptyState, Panel } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { LIMITS } from "@/lib/limits";

type Team = Schemas["Team"];
type ProjectRole = Schemas["ProjectRole"];
export const PROJECT_ROLES: ProjectRole[] = ["lead", "estimator", "approver", "viewer"];

/** Review D-31: the org's teams, readable by every member (a lead adds a team to a project). */
export function useTeams(orgId: string) {
  return useQuery({
    queryKey: keys.teams(orgId),
    queryFn: async () => (await api.GET("/orgs/{orgId}/teams", { params: { path: { orgId } } })).data!,
  });
}

/**
 * Review D-31 (LEAD-014, FM-101): teams on the members page: a name, a default project role and members. Owners and
 * admins create, edit and delete them; a team only staffs projects (adding it adds its people at that moment).
 */
export function TeamsSettings() {
  const t = useTranslations("settings.teams");
  const roles = useTranslations("projects.list.roles");
  const { org, can } = useOrg();
  const manage = can("manageMembers");
  const teams = useTeams(org.id);
  const client = useQueryClient();
  const message = useErrorMessage();
  const remove = useMutation({
    mutationFn: async (teamId: string) => api.DELETE("/teams/{teamId}", { params: { path: { teamId } } }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.teams(org.id) }),
    onError: (e) => toast.error(message(e)),
  });
  return (
    <Panel title={t("title")} end={manage && <TeamDialog />} flush data-testid="teams-section">
      <p className="max-w-prose border-b border-divider px-3 py-2 text-muted-foreground">{t("hint")}</p>
      {teams.isPending && (
        <div className="p-3">
          <LoadingLines lines={2} />
        </div>
      )}
      {teams.isError && (
        <div className="p-3">
          <InlineError error={teams.error} onRetry={() => teams.refetch()} />
        </div>
      )}
      {teams.data?.length === 0 && <EmptyState>{t("none")}</EmptyState>}
      {!!teams.data?.length && (
        <Table data-testid="teams-table">
          <TableHeader>
            <TableRow>
              <TableHead>{t("name")}</TableHead>
              <TableHead>{t("defaultRole")}</TableHead>
              <TableHead>{t("members")}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {teams.data.map((team) => (
              <TableRow key={team.id} data-testid={`team-${team.name}`}>
                <TableCell>{team.name}</TableCell>
                <TableCell>{roles(team.defaultRole)}</TableCell>
                <TableCell className="max-w-md truncate text-muted-foreground" title={team.members.map((m) => m.name).join(", ")}>
                  {team.members.length ? team.members.map((m) => m.name).join(", ") : t("empty")}
                </TableCell>
                <TableCell className="flex justify-end gap-2">
                  {manage && (
                    <>
                      <TeamDialog team={team} />
                      <ConfirmDialog
                        trigger={<Button variant="ghost" size="sm">{t("delete")}</Button>}
                        title={t("deleteTitle", { name: team.name })}
                        body={t("deleteBody")}
                        confirm={t("delete")}
                        destructive
                        onConfirm={() => remove.mutateAsync(team.id)}
                      />
                    </>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}

/** Create a team, or edit one (name, default role, members). */
function TeamDialog({ team }: { team?: Team }) {
  const t = useTranslations("settings.teams");
  const tc = useTranslations("common");
  const roles = useTranslations("projects.list.roles");
  const { org } = useOrg();
  const client = useQueryClient();
  const message = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(team?.name ?? "");
  const [role, setRole] = useState<ProjectRole>(team?.defaultRole ?? "estimator");
  const [chosen, setChosen] = useState<string[]>(team?.members.map((m) => m.id) ?? []);
  const members = useQuery({
    queryKey: keys.members(org.id),
    enabled: open,
    queryFn: async () => (await api.GET("/orgs/{orgId}/members", { params: { path: { orgId: org.id } } })).data!,
  });
  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim(), defaultRole: role, memberIds: chosen };
      return team
        ? (await api.PATCH("/teams/{teamId}", { params: { path: { teamId: team.id } }, body })).data!
        : (await api.POST("/orgs/{orgId}/teams", { params: { path: { orgId: org.id } }, body })).data!;
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: keys.teams(org.id) });
      setOpen(false);
      if (!team) {
        setName("");
        setChosen([]);
      }
    },
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant={team ? "ghost" : "outline"} size="sm" onClick={() => setOpen(true)} data-testid={team ? `edit-team-${team.name}` : "new-team"}>
        {team ? t("edit") : t("new")}
      </Button>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" data-testid="team-dialog">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) save.mutate();
          }}
        >
          <DialogHeader>
            <DialogTitle>{team ? t("editTitle", { name: team.name }) : t("newTitle")}</DialogTitle>
          </DialogHeader>
          <Field id="team-name" label={t("name")} error={save.error ? message(save.error) : undefined}>
            <Input id="team-name" maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} required data-testid="team-name" />
          </Field>
          <Field id="team-role" label={t("defaultRole")} hint={t("defaultRoleHint")}>
            <NativeSelect id="team-role" value={role} onChange={(e) => setRole(e.target.value as ProjectRole)} data-testid="team-role">
              {PROJECT_ROLES.map((r) => (
                <option key={r} value={r}>
                  {roles(r)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <fieldset className="flex flex-col gap-1">
            <legend className="label-caps mb-1 text-muted-foreground">{t("members")}</legend>
            {members.data?.map((m) => (
              <label key={m.user.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={chosen.includes(m.user.id)}
                  onChange={(e) => setChosen((now) => (e.target.checked ? [...now, m.user.id] : now.filter((id) => id !== m.user.id)))}
                  data-testid={`team-member-${m.user.email}`}
                />
                <span>{m.user.name}</span>
                <span className="text-muted-foreground">{m.user.email}</span>
              </label>
            ))}
          </fieldset>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" type="button" />}>{t("cancel")}</DialogClose>
            <Button type="submit" disabled={!name.trim()} loading={save.isPending} reason={!name.trim() && tc("nameNeeded")} reasonClassName="flex-row-reverse" data-testid="team-save">
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
