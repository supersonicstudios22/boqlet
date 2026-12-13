"use client";

import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Ellipsis } from "lucide-react";
import { toast } from "sonner";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useProjectMembers, useProjects } from "@/api/hooks/projects";
import { useTeams } from "@/features/settings/teams-settings";
import { CountryPicker, CurrencyPicker } from "@/features/orgs/code-pickers";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Panel } from "@/components/ui/panel";
import { PageActions } from "@/components/shell/page-chrome";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { ProjectDefaults } from "@/features/projects/project-defaults";
import { useRefreshProject } from "@/features/projects/use-refresh-project";
import { LIMITS } from "@/lib/limits";

type ProjectRole = Schemas["ProjectRole"];
const ROLES: ProjectRole[] = ["lead", "estimator", "approver", "viewer"];

/** S17: general, members, archive (F02). */
export default function ProjectSettingsPage() {
  const { project } = useProjectScope();
  return (
    // P64: each section a panel; archiving is in the top bar (⋯ while active, Restore when archived).
    <div className="flex max-w-3xl flex-col gap-4">
      <ArchiveAction />
      {/* Ease-of-use plan §6: how the project measures and codes comes first; it is what a person comes here for. */}
      <ProjectDefaults />
      <GeneralForm key={project.updatedAt} />
      <Members />
    </div>
  );
}

function GeneralForm() {
  const t = useTranslations("projects.settings");
  // Reviews C-45, D-09: the unit-system choice says what imperial does (shown and exported in imperial units).
  const metricOnly = useTranslations("common")("metricOnly");
  const message = useErrorMessage();
  const { project, can } = useProjectScope();
  const refresh = useRefreshProject();
  const editable = can("edit");
  const [form, setForm] = useState({
    name: project.name,
    code: project.code ?? "",
    client: project.client ?? "",
    address: project.location?.address ?? "",
    country: project.location?.country ?? "",
    currency: project.currency,
    unitSystem: project.unitSystem,
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = useMutation({
    mutationFn: async () =>
      api.PATCH("/projects/{projectId}", {
        params: { path: { projectId: project.id } },
        body: {
          name: form.name.trim(),
          code: form.code.trim(),
          client: form.client.trim(),
          location: { address: form.address.trim(), country: form.country.trim().toUpperCase() },
          currency: form.currency.trim().toUpperCase(),
          unitSystem: form.unitSystem,
        },
      }),
    onSuccess: async () => {
      toast(t("saved"));
      await refresh();
    },
    onError: () => {},
  });
  return (
    <Panel title={t("general")}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <fieldset disabled={!editable || save.isPending} className="flex flex-col gap-4">
          <Field id="p-name" label={t("name")}>
            <Input id="p-name" maxLength={LIMITS.name} value={form.name} onChange={set("name")} required data-testid="project-settings-name" />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field id="p-code" label={t("code")}>
              <Input id="p-code" maxLength={LIMITS.name} value={form.code} onChange={set("code")} />
            </Field>
            <Field id="p-client" label={t("client")}>
              <Input id="p-client" maxLength={LIMITS.name} value={form.client} onChange={set("client")} />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr]">
            <Field id="p-address" label={t("address")}>
              <Input id="p-address" maxLength={LIMITS.text} value={form.address} onChange={set("address")} />
            </Field>
            <Field id="p-country" label={t("country")}>
              <CountryPicker id="p-country" value={form.country} onChange={(country) => setForm((f) => ({ ...f, country }))} optional />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field id="p-currency" label={t("currency")}>
              <CurrencyPicker id="p-currency" value={form.currency} onChange={(currency) => setForm((f) => ({ ...f, currency }))} />
            </Field>
            <Field id="p-units" label={t("units")} hint={`${t("unitsHint")} ${metricOnly}`}>
              <NativeSelect id="p-units" value={form.unitSystem} onChange={set("unitSystem")}>
                <option value="metric">{t("metric")}</option>
                <option value="imperial">{t("imperial")}</option>
              </NativeSelect>
            </Field>
          </div>
          {save.error && (
            <p role="alert" className="text-error">
              {message(save.error)}
            </p>
          )}
          {editable && (
            <div>
              <Button type="submit" disabled={!form.name.trim()} loading={save.isPending} data-testid="project-settings-save">
                {t("save")}
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </Panel>
  );
}

function Members() {
  const t = useTranslations("projects.settings");
  const roles = useTranslations("projects.list.roles");
  const message = useErrorMessage();
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const members = useProjectMembers(project.id);
  const orgMembers = useQuery({
    queryKey: keys.members(org.id),
    queryFn: async () => (await api.GET("/orgs/{orgId}/members", { params: { path: { orgId: org.id } } })).data!,
  });
  const refresh = useRefreshProject();
  const manage = can("manageMembers");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ProjectRole>("estimator");
  const [hint, setHint] = useState<string | null>(null);
  // Review D-31: a team or another project's members in one step, and several people off at once.
  const teams = useTeams(org.id);
  const projects = useProjects(org.id, { status: "active" });
  const others = (projects.data ?? []).filter((p) => p.id !== project.id && !p.sample);
  const [teamId, setTeamId] = useState("");
  const [fromId, setFromId] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const bulk = useMutation({
    mutationFn: async (body: { teamIds?: string[]; fromProjectId?: string }) =>
      (await api.POST("/projects/{projectId}/members/bulk", { params: { path: { projectId: project.id } }, body })).data!,
    onSuccess: async (result) => {
      toast(t("staffed", { added: result.added.length, kept: result.skipped.filter((s) => s.reason === "already_member").length }));
      setTeamId("");
      setFromId("");
      await refresh();
    },
    onError: (e) => toast.error(message(e)),
  });
  const removeMany = useMutation({
    mutationFn: async (userIds: string[]) => (await api.POST("/projects/{projectId}/members/remove", { params: { path: { projectId: project.id } }, body: { userIds } })).data!,
    onSuccess: async (result) => {
      toast(t("removedMany", { n: result.removed.length }));
      setPicked([]);
      await refresh();
    },
    onError: (e) => toast.error(message(e)),
  });

  const add = useMutation({
    mutationFn: async (userId: string) => api.POST("/projects/{projectId}/members", { params: { path: { projectId: project.id } }, body: { userId, role } }),
    onSuccess: async () => {
      setEmail("");
      await refresh();
    },
    onError: (e) => setHint(message(e)),
  });
  const change = useMutation({
    mutationFn: async ({ userId, role: r }: { userId: string; role: ProjectRole }) =>
      api.PATCH("/projects/{projectId}/members/{userId}", { params: { path: { projectId: project.id, userId } }, body: { role: r } }),
    onSuccess: refresh,
    onError: (e) => {
      toast.error(message(e));
      void refresh();
    },
  });
  const remove = useMutation({
    mutationFn: async (userId: string) => api.DELETE("/projects/{projectId}/members/{userId}", { params: { path: { projectId: project.id, userId } } }),
    onSuccess: refresh,
    onError: (e) => toast.error(message(e)),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setHint(null);
    const found = orgMembers.data?.find((m) => m.user.email.toLowerCase() === email.trim().toLowerCase());
    // Project members are org members only (P28): anyone else gets a share link (F18).
    if (!found) return setHint(t("notInOrg"));
    add.mutate(found.user.id);
  }

  return (
    <Panel title={t("members")} flush>
      <div className="flex flex-col gap-3 px-3 py-3">
        <p className="max-w-prose text-muted-foreground">{t("membersNote")}</p>
        {manage && (
          <form className="flex flex-wrap items-end gap-3" onSubmit={submit} data-testid="add-project-member">
            <Field id="pm-email" label={t("memberEmail")} className="min-w-48 flex-1" error={hint ?? undefined}>
              <Input id="pm-email" type="email" list="pm-org-members" value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="project-member-email" />
              <datalist id="pm-org-members">
                {orgMembers.data?.map((m) => (
                  <option key={m.user.id} value={m.user.email}>
                    {m.user.name}
                  </option>
                ))}
              </datalist>
            </Field>
            <Field id="pm-role" label={t("role")}>
              <NativeSelect id="pm-role" value={role} onChange={(e) => setRole(e.target.value as ProjectRole)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {roles(r)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            {/* Secondary: "Save changes" is this screen's one primary (P55, C-53; QA BUG-104). */}
            <Button type="submit" variant="outline" disabled={add.isPending} data-testid="project-member-add">
              {t("add")}
            </Button>
          </form>
        )}
        {manage && (
          <div className="flex flex-wrap items-end gap-3" data-testid="staff-project">
            <Field id="pm-team" label={t("addTeam")} hint={t("addTeamHint")}>
              <div className="flex gap-2">
                <NativeSelect id="pm-team" value={teamId} onChange={(e) => setTeamId(e.target.value)} disabled={!teams.data?.length} data-testid="project-add-team">
                  <option value="">{teams.data?.length ? t("chooseTeam") : t("noTeams")}</option>
                  {teams.data?.map((team) => (
                    <option key={team.id} value={team.id}>
                      {t("teamOption", { name: team.name, n: team.members.length, role: roles(team.defaultRole) })}
                    </option>
                  ))}
                </NativeSelect>
                <Button variant="outline" disabled={!teamId || bulk.isPending} reason={!teamId && (teams.data?.length ? t("chooseTeam") : t("noTeams"))} onClick={() => bulk.mutate({ teamIds: [teamId] })} data-testid="project-add-team-submit">
                  {t("add")}
                </Button>
              </div>
            </Field>
            <Field id="pm-copy" label={t("copyFrom")}>
              <div className="flex gap-2">
                <NativeSelect id="pm-copy" value={fromId} onChange={(e) => setFromId(e.target.value)} disabled={!others.length} data-testid="project-copy-from">
                  <option value="">{t("chooseProject")}</option>
                  {others.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </NativeSelect>
                <Button variant="outline" disabled={!fromId || bulk.isPending} reason={!fromId && t("chooseProject")} onClick={() => bulk.mutate({ fromProjectId: fromId })} data-testid="project-copy-submit">
                  {t("copy")}
                </Button>
              </div>
            </Field>
            {picked.length > 0 && (
              <ConfirmDialog
                trigger={
                  <Button variant="outline" className="ml-auto" disabled={removeMany.isPending} data-testid="project-remove-selected">
                    {t("removeSelected", { n: picked.length })}
                  </Button>
                }
                title={t("removeSelectedTitle", { n: picked.length, project: project.name })}
                body={t("removeSelectedBody")}
                confirm={t("removeSelected", { n: picked.length })}
                destructive
                testId="project-remove-selected-confirm"
                onConfirm={() => removeMany.mutateAsync(picked)}
              />
            )}
          </div>
        )}
      </div>
      <Table data-testid="project-members">
        <TableHeader>
          <TableRow>
            {manage && (
              <TableHead className="w-8">
                <span className="sr-only">{t("pick")}</span>
              </TableHead>
            )}
            <TableHead>{t("name")}</TableHead>
            <TableHead>{t("email")}</TableHead>
            <TableHead>{t("role")}</TableHead>
            <TableHead>{t("via")}</TableHead>
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.data?.map((m) => (
            <TableRow key={m.user.id} data-testid={`project-member-${m.user.email}`}>
              {manage && (
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={t("pickOne", { name: m.user.name })}
                    checked={picked.includes(m.user.id)}
                    onChange={(e) => setPicked((now) => (e.target.checked ? [...now, m.user.id] : now.filter((id) => id !== m.user.id)))}
                    data-testid={`project-member-pick-${m.user.email}`}
                  />
                </TableCell>
              )}
              <TableCell>{m.user.name}</TableCell>
              <TableCell className="text-muted-foreground">{m.user.email}</TableCell>
              <TableCell>
                {manage ? (
                  <NativeSelect aria-label={t("roleOf", { name: m.user.name })} value={m.role} onChange={(e) => change.mutate({ userId: m.user.id, role: e.target.value as ProjectRole })}>
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {roles(r)}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  roles(m.role)
                )}
              </TableCell>
              {/* Review E-38: the team that staffed this person (D177: where they came from; the team's changes don't follow). */}
              <TableCell className="text-muted-foreground" data-testid="project-member-via">
                {m.viaTeam ? t(m.viaTeam.id ? "viaTeam" : "viaTeamGone", { name: m.viaTeam.name }) : null}
              </TableCell>
              <TableCell className="text-right">
                {manage && (
                  <ConfirmDialog
                    trigger={<Button variant="ghost" size="sm">{t("remove")}</Button>}
                    title={t("removeTitle", { name: m.user.name, project: project.name })}
                    body={t("removeBody")}
                    confirm={t("remove")}
                    destructive
                    testId="project-member-remove-confirm"
                    onConfirm={() => remove.mutateAsync(m.user.id)}
                  />
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Panel>
  );
}

/**
 * Archive, restore or make writable (F02), in the top bar (P64): while the project is active "Archive project" sits in ⋯
 * (it is rare and takes the project out of use); archived or made read-only by the plan, getting it back is the next
 * step, so it is a button of its own. Each asks first, with what it does.
 */
function ArchiveAction() {
  const t = useTranslations("projects.settings");
  const tc = useTranslations("common");
  const more = useTranslations("boqs.actions")("more");
  const message = useErrorMessage();
  const { project, can } = useProjectScope();
  const refresh = useRefreshProject();
  const [open, setOpen] = useState(false);
  const toggle = useMutation({
    mutationFn: async () =>
      project.status === "archived"
        ? api.POST("/projects/{projectId}/unarchive", { params: { path: { projectId: project.id } } })
        : api.POST("/projects/{projectId}/archive", { params: { path: { projectId: project.id } } }),
    onSuccess: async () => {
      setOpen(false);
      await refresh();
    },
    onError: () => {},
  });
  if (!can("archive")) return null;
  const archiving = project.status !== "archived";
  const title = project.lockedByPlan ? t("unlockTitle") : archiving ? t("archiveTitle") : t("restoreTitle");
  const body = project.lockedByPlan ? t("unlockBody") : archiving ? t("archiveBody") : t("restoreBody");
  const label = project.lockedByPlan ? t("unlock") : archiving ? t("archive") : t("restore");
  const show = () => {
    toggle.reset();
    setOpen(true);
  };
  return (
    <>
      <PageActions>
        {archiving ? (
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={more} data-testid="project-settings-menu" />}>
              <Ellipsis aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onClick={show} data-testid="archive-toggle">
                {label}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <Button variant="outline" onClick={show} data-testid="archive-toggle">
            {label}
          </Button>
        )}
      </PageActions>
      <AlertDialog open={open} onOpenChange={(next) => !toggle.isPending && setOpen(next)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{body}</AlertDialogDescription>
          </AlertDialogHeader>
          {toggle.error && (
            <p role="alert" className="text-error">
              {message(toggle.error)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={toggle.isPending}>{tc("cancel")}</AlertDialogCancel>
            <Button variant={archiving ? "destructive" : "default"} loading={toggle.isPending} onClick={() => toggle.mutate()} data-testid="archive-toggle-confirm">
              {label}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
