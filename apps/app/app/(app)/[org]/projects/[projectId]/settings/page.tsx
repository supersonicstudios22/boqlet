"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useProjectMembers, useProjects } from "@/api/hooks/projects";
import { useTeams } from "@/features/settings/teams-settings";
import { usePresetCatalogue, type RevisionInputs } from "@/api/hooks/boqs";
import { CountryPicker, CurrencyPicker } from "@/features/orgs/code-pickers";
import { OrderedPresets, RuleSetSection } from "@/features/boqs/setup-tab";
import { NewerPresets } from "@/features/library/newer-presets";
import { hasExamples, ShowExamples } from "@/features/library/shared/examples";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOrg } from "@/features/orgs/org-context";
import { useProjectScope } from "@/features/projects/project-context";
import { LIMITS } from "@/lib/limits";

type ProjectRole = Schemas["ProjectRole"];
const ROLES: ProjectRole[] = ["lead", "estimator", "approver", "viewer"];

/** S17: general, members, archive (F02). */
export default function ProjectSettingsPage() {
  const { project } = useProjectScope();
  return (
    <div className="flex max-w-3xl flex-col gap-12">
      <GeneralForm key={project.updatedAt} />
      <DefaultsSection />
      <Members />
      <ArchiveSection />
    </div>
  );
}

function useRefreshProject() {
  const client = useQueryClient();
  const { project } = useProjectScope();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: keys.project(project.id) }),
      client.invalidateQueries({ queryKey: keys.projects() }),
      client.invalidateQueries({ queryKey: ["projectMembers", project.id] }),
      client.invalidateQueries({ queryKey: ["projectAudit", project.id] }),
    ]);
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
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h2 className="label-caps">{t("general")}</h2>
      <fieldset disabled={!editable || save.isPending} className="flex flex-col gap-4">
        <Field id="p-name" label={t("name")}>
          <Input id="p-name" maxLength={LIMITS.name} value={form.name} onChange={set("name")} required data-testid="project-settings-name" />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field id="p-code" label={t("code")}>
            <Input id="p-code" maxLength={LIMITS.name} value={form.code} onChange={set("code")} />
          </Field>
          <Field id="p-client" label={t("client")}>
            <Input id="p-client" maxLength={LIMITS.name} value={form.client} onChange={set("client")} />
          </Field>
        </div>
        <div className="grid grid-cols-[2fr_1fr] gap-4">
          <Field id="p-address" label={t("address")}>
            <Input id="p-address" maxLength={LIMITS.text} value={form.address} onChange={set("address")} />
          </Field>
          <Field id="p-country" label={t("country")}>
            <CountryPicker id="p-country" value={form.country} onChange={(country) => setForm((f) => ({ ...f, country }))} optional />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-4">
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
            <Button type="submit" disabled={!form.name.trim()} data-testid="project-settings-save">
              {t("save")}
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

/**
 * Review A-44 (FM-12, DEC-44): the presets new BoQs of this project start from, as versions (BR-07): pick
 * another preset or version; a newer published version shows as available, an archived preset as a warning.
 * BoQs already made keep their inputs; they move from their own Setup tab or the preset's Where used.
 */
function DefaultsSection() {
  const t = useTranslations("projects.settings");
  const ts = useTranslations("boqs.setup");
  const message = useErrorMessage();
  const { org } = useOrg();
  const { project, can } = useProjectScope();
  const refresh = useRefreshProject();
  const catalogue = usePresetCatalogue(org.id, project.id);
  const editable = can("edit");
  const d = project.defaults;
  const ids = {
    ruleSetVersionId: d.ruleSetVersionId ?? null,
    classificationVersionIds: d.classificationVersionIds ?? [],
    dictionaryVersionIds: d.dictionaryVersionIds ?? [],
    federationVersionId: d.federationVersionId ?? null,
  };
  const save = useMutation({
    mutationFn: async (patch: Partial<typeof ids>) => api.PATCH("/projects/{projectId}", { params: { path: { projectId: project.id } }, body: { defaults: { ...ids, ...patch } } }),
    onSuccess: async () => {
      toast(t("defaultsSaved"));
      await refresh();
    },
    onError: () => {},
  });
  const change = (patch: Partial<RevisionInputs>) =>
    save.mutate({
      ...(patch.ruleSetVersionId ? { ruleSetVersionId: patch.ruleSetVersionId } : {}),
      ...(patch.classificationVersionIds ? { classificationVersionIds: patch.classificationVersionIds } : {}),
      ...(patch.dictionaryVersionIds ? { dictionaryVersionIds: patch.dictionaryVersionIds } : {}),
    });
  const asInputs = { ...ids, models: [], ruleSetVersionId: ids.ruleSetVersionId ?? "" } as RevisionInputs;
  return (
    <section className="flex flex-col gap-6" data-testid="project-defaults" aria-busy={save.isPending}>
      <div className="flex flex-col gap-1">
        <h2 className="label-caps">{t("defaults")}</h2>
        <p className="prose-text text-muted-foreground">{t("defaultsHint")}</p>
      </div>
      <NewerPresets list={project.defaultPresets} ids={ids} editable={editable} pending={save.isPending} onUse={(patch) => save.mutate(patch as Partial<typeof ids>)} testId="project-default-newer" />
      {save.error ? (
        <p role="alert" className="text-error">
          {message(save.error)}
        </p>
      ) : null}
      {editable && hasExamples(catalogue.list) && <ShowExamples checked={catalogue.showExamples} onChange={catalogue.setShowExamples} />}
      <RuleSetSection inputs={asInputs} catalogue={catalogue} editable={editable} onChange={change} />
      <OrderedPresets
        kind="classification"
        title={ts("classifications")}
        hint={ts("classificationsHint")}
        chosen={ids.classificationVersionIds}
        catalogue={catalogue}
        editable={editable}
        onChange={(next) => change({ classificationVersionIds: next })}
      />
      <OrderedPresets
        kind="dictionary"
        title={ts("dictionaries")}
        hint={ts("dictionariesHint")}
        chosen={ids.dictionaryVersionIds}
        catalogue={catalogue}
        editable={editable}
        onChange={(next) => change({ dictionaryVersionIds: next })}
        fixedLast={catalogue.list.find((p) => p.kind === "dictionary" && p.layer === "project")}
      />
    </section>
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
    <section className="flex flex-col gap-4">
      <h2 className="label-caps">{t("members")}</h2>
      <p className="text-muted-foreground">{t("membersNote")}</p>
      {manage && (
        <form className="flex items-end gap-3" onSubmit={submit} data-testid="add-project-member">
          <Field id="pm-email" label={t("memberEmail")} className="flex-1" error={hint ?? undefined}>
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
          <Button type="submit" disabled={add.isPending} data-testid="project-member-add">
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
              <Button variant="outline" disabled={!teamId || bulk.isPending} onClick={() => bulk.mutate({ teamIds: [teamId] })} data-testid="project-add-team-submit">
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
              <Button variant="outline" disabled={!fromId || bulk.isPending} onClick={() => bulk.mutate({ fromProjectId: fromId })} data-testid="project-copy-submit">
                {t("copy")}
              </Button>
            </div>
          </Field>
          {picked.length > 0 && (
            <Button variant="outline" className="ml-auto" disabled={removeMany.isPending} onClick={() => removeMany.mutate(picked)} data-testid="project-remove-selected">
              {t("removeSelected", { n: picked.length })}
            </Button>
          )}
        </div>
      )}
      <Table data-testid="project-members">
        <TableHeader>
          <TableRow>
            {manage && (
              <TableHead className="w-8">
                <span className="sr-only">{t("pick")}</span>
              </TableHead>
            )}
            <TableHead className="label-caps">{t("name")}</TableHead>
            <TableHead className="label-caps">{t("email")}</TableHead>
            <TableHead className="label-caps">{t("role")}</TableHead>
            <TableHead className="label-caps">{t("via")}</TableHead>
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
                  <Button variant="ghost" onClick={() => remove.mutate(m.user.id)}>
                    {t("remove")}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
}

function ArchiveSection() {
  const t = useTranslations("projects.settings");
  const message = useErrorMessage();
  const { project, can } = useProjectScope();
  const refresh = useRefreshProject();
  const toggle = useMutation({
    mutationFn: async () =>
      project.status === "archived"
        ? api.POST("/projects/{projectId}/unarchive", { params: { path: { projectId: project.id } } })
        : api.POST("/projects/{projectId}/archive", { params: { path: { projectId: project.id } } }),
    onSuccess: refresh,
    onError: () => {},
  });
  if (!can("archive")) return null;
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-6">
      <h2 className="label-caps">{project.lockedByPlan ? t("unlockTitle") : project.status === "archived" ? t("restoreTitle") : t("archiveTitle")}</h2>
      <p className="prose-text text-muted-foreground">
        {project.lockedByPlan ? t("unlockBody") : project.status === "archived" ? t("restoreBody") : t("archiveBody")}
      </p>
      {toggle.error && (
        <p role="alert" className="text-error">
          {message(toggle.error)}
        </p>
      )}
      <div>
        <Button variant="outline" onClick={() => toggle.mutate()} disabled={toggle.isPending} data-testid="archive-toggle">
          {project.lockedByPlan ? t("unlock") : project.status === "archived" ? t("restore") : t("archive")}
        </Button>
      </div>
    </section>
  );
}
