"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  useOrgDomains,
  useScimToken,
  useSsoConnection,
  useSsoMutations,
  type OrgDomain,
  type ScimTokenCreated,
  type SsoConnection,
  type SsoDefaultRole,
} from "@/api/hooks/sso";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineError } from "@/components/errors/inline-error";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { useOrg } from "@/features/orgs/org-context";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { useHydrated } from "@/components/hydration";

const DEFAULT_ROLES: SsoDefaultRole[] = ["member", "library_editor", "admin"];

/** The app's origin once in the browser (empty in the server's HTML, so hydration matches). */
function useOrigin(): string {
  return useHydrated() ? window.location.origin : "";
}

/**
 * Review D-51: Settings > Sign-in. The org's email domains (proven with a DNS TXT record), its OIDC connection
 * (single sign-on, just-in-time accounts) and its SCIM token (provisioning from the identity provider). Owners
 * change them; admins read them.
 */
export function SsoSettings() {
  const t = useTranslations("settings.sso");
  const { can } = useOrg();
  if (!can("seeSso")) return <p className="text-muted-foreground">{t("notAllowed")}</p>;
  return <SsoSections manage={can("manageSso")} />;
}

function SsoSections({ manage }: { manage: boolean }) {
  const t = useTranslations("settings.sso");
  return (
    <div className="flex max-w-3xl flex-col gap-4" data-testid="sso-settings">
      <p className="max-w-prose text-muted-foreground">{t(manage ? "intro" : "readOnly")}</p>
      <DomainsSection manage={manage} />
      <ConnectionSection manage={manage} />
      <ScimSection manage={manage} />
    </div>
  );
}

function Copyable({ value, testId }: { value: string; testId?: string }) {
  const t = useTranslations("settings.sso");
  return (
    <span className="flex items-center gap-2">
      <code className="break-all rounded-[var(--radius)] bg-control px-1.5 py-0.5 font-mono text-data" data-testid={testId}>{value}</code>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            toast.success(t("copied"));
          } catch {
            toast.error(t("copyFailed"));
          }
        }}
      >
        {t("copy")}
      </Button>
    </span>
  );
}

function DomainsSection({ manage }: { manage: boolean }) {
  const t = useTranslations("settings.sso.domains");
  const { org } = useOrg();
  const domains = useOrgDomains(org.id);
  const { addDomain, verifyDomain, removeDomain } = useSsoMutations(org.id);
  const message = useErrorMessage();
  const [domain, setDomain] = useState("");
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (domain.trim()) addDomain.mutate(domain.trim(), { onSuccess: () => setDomain("") });
  };
  return (
    <Panel title={t("title")} bodyClassName="flex flex-col gap-3" data-testid="sso-domains">
      <p className="max-w-prose text-muted-foreground">{t("hint")}</p>
      {domains.isError && <InlineError error={domains.error} onRetry={() => domains.refetch()} />}
      {domains.isPending && <LoadingLines />}
      {domains.data?.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ul className="flex flex-col gap-4">
        {(domains.data ?? []).map((d: OrgDomain) => (
          <li key={d.domain} className="flex flex-col gap-2 border-l-2 border-border pl-3" data-testid={`domain-${d.domain}`}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-medium">{d.domain}</span>
              <span className={d.verified ? "" : "text-muted-foreground"} data-testid={`domain-status-${d.domain}`}>
                {d.verified ? t("verified") : t("unverified")}
              </span>
              {manage && !d.verified && (
                <Button type="button" variant="outline" size="sm" disabled={verifyDomain.isPending} loading={verifyDomain.isPending && verifyDomain.variables === d.domain}
                  onClick={() => verifyDomain.mutate(d.domain)} data-testid={`verify-${d.domain}`}>
                  {t("verify")}
                </Button>
              )}
              {manage && (
                <ConfirmDialog
                  trigger={<Button type="button" variant="ghost" size="sm">{t("remove")}</Button>}
                  title={t("removeTitle", { domain: d.domain })}
                  body={t("removeBody")}
                  confirm={t("remove")}
                  destructive
                  onConfirm={() => removeDomain.mutateAsync(d.domain)}
                />
              )}
            </div>
            {!d.verified && (
              <div className="flex flex-col gap-1 text-muted-foreground">
                <p>{t("txtHint")}</p>
                <p className="flex flex-wrap items-center gap-2">{t("txtName")} <Copyable value={d.txtName} /></p>
                <p className="flex flex-wrap items-center gap-2">{t("txtValue")} <Copyable value={d.txtValue} /></p>
              </div>
            )}
          </li>
        ))}
      </ul>
      {verifyDomain.error && <p role="alert" className="text-error">{message(verifyDomain.error)}</p>}
      {removeDomain.error && <p role="alert" className="text-error">{message(removeDomain.error)}</p>}
      {manage && (
        <form onSubmit={add} className="flex flex-wrap items-end gap-3">
          <Field id="sso-domain" label={t("add")} error={addDomain.error ? message(addDomain.error) : undefined}>
            <Input id="sso-domain" value={domain} maxLength={253} placeholder={t("placeholder")}
              onChange={(e) => setDomain(e.target.value)} data-testid="sso-domain-input" />
          </Field>
          <Button type="submit" variant="outline" disabled={!domain.trim()} loading={addDomain.isPending} reason={!domain.trim() && t("domainNeeded")} data-testid="sso-domain-add">
            {t("addButton")}
          </Button>
        </form>
      )}
    </Panel>
  );
}

function ConnectionSection({ manage }: { manage: boolean }) {
  const t = useTranslations("settings.sso.connection");
  const roles = useTranslations("common.roles");
  const { org } = useOrg();
  const connection = useSsoConnection(org.id);
  const { saveConnection, deleteConnection } = useSsoMutations(org.id);
  const message = useErrorMessage();
  const origin = useOrigin();
  if (connection.isError) return <InlineError error={connection.error} onRetry={() => connection.refetch()} />;
  if (connection.isPending) return <LoadingLines />;
  return (
    <Panel title={t("title")} bodyClassName="flex flex-col gap-3" data-testid="sso-connection">
      <p className="max-w-prose text-muted-foreground">{t("hint")}</p>
      <p className="flex flex-wrap items-center gap-2">
        {t("redirectUri")}{" "}
        <Copyable value={connection.data?.redirectUri ?? `${origin}/sso/callback`}
          testId="sso-redirect-uri" />
      </p>
      <ConnectionForm key={connection.data?.updatedAt ?? "new"} current={connection.data ?? null} manage={manage}
        roles={(role) => roles(role)} error={saveConnection.error ? message(saveConnection.error) : undefined}
        busy={saveConnection.isPending}
        onSave={(body) => saveConnection.mutate(body, { onSuccess: () => toast.success(t("saved")) })} />
      {manage && connection.data && (
        <ConfirmDialog
          trigger={<Button type="button" variant="ghost" className="self-start" data-testid="sso-delete">{t("delete")}</Button>}
          title={t("deleteTitle")}
          body={t("deleteBody")}
          confirm={t("delete")}
          destructive
          onConfirm={() => deleteConnection.mutateAsync()}
        />
      )}
    </Panel>
  );
}

function ConnectionForm({
  current,
  manage,
  roles,
  error,
  busy,
  onSave,
}: {
  current: SsoConnection | null;
  manage: boolean;
  roles: (role: SsoDefaultRole) => string;
  error?: string;
  busy: boolean;
  onSave: (body: { issuer: string; clientId: string; clientSecret?: string; defaultRole: SsoDefaultRole; enabled: boolean; enforced: boolean }) => void;
}) {
  const t = useTranslations("settings.sso.connection");
  const [issuer, setIssuer] = useState(current?.issuer ?? "");
  const [clientId, setClientId] = useState(current?.clientId ?? "");
  const [secret, setSecret] = useState("");
  const [role, setRole] = useState<SsoDefaultRole>(current?.defaultRole ?? "member");
  const [enabled, setEnabled] = useState(current?.enabled ?? false);
  const [enforced, setEnforced] = useState(current?.enforced ?? false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave({
      issuer: issuer.trim(),
      clientId: clientId.trim(),
      ...(secret ? { clientSecret: secret } : {}),
      defaultRole: role,
      enabled,
      enforced: enabled && enforced,
    });
  };
  const ready = issuer.trim() && clientId.trim() && (secret || current?.hasClientSecret);
  return (
    <form onSubmit={submit} className="flex flex-col gap-4" data-testid="sso-form">
      <Field id="sso-issuer" label={t("issuer")} hint={t("issuerHint")}>
        <Input id="sso-issuer" type="url" value={issuer} maxLength={500} disabled={!manage} required
          onChange={(e) => setIssuer(e.target.value)} data-testid="sso-issuer" />
      </Field>
      <Field id="sso-client-id" label={t("clientId")}>
        <Input id="sso-client-id" value={clientId} maxLength={500} disabled={!manage} required
          onChange={(e) => setClientId(e.target.value)} data-testid="sso-client-id" />
      </Field>
      {manage && (
        <Field id="sso-client-secret" label={t("clientSecret")} hint={current?.hasClientSecret ? t("secretKept") : t("secretHint")}>
          <Input id="sso-client-secret" type="password" autoComplete="off" value={secret} maxLength={2000}
            onChange={(e) => setSecret(e.target.value)} data-testid="sso-client-secret" />
        </Field>
      )}
      <Field id="sso-role" label={t("defaultRole")} hint={t("defaultRoleHint")}>
        <NativeSelect id="sso-role" value={role} disabled={!manage} onChange={(e) => setRole(e.target.value as SsoDefaultRole)}
          data-testid="sso-role">
          {DEFAULT_ROLES.map((r) => (
            <option key={r} value={r}>{roles(r)}</option>
          ))}
        </NativeSelect>
      </Field>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={enabled} disabled={!manage} onChange={(e) => {
            setEnabled(e.target.checked);
            if (!e.target.checked) setEnforced(false);
          }}
          data-testid="sso-enabled" />
        <span>{t("enabled")}<span className="block text-muted-foreground">{t("enabledHint")}</span></span>
      </label>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={enforced} disabled={!manage || !enabled}
          onChange={(e) => setEnforced(e.target.checked)} data-testid="sso-enforced" />
        <span>{t("enforced")}<span className="block text-muted-foreground">{t("enforcedHint")}</span></span>
      </label>
      {error && <p role="alert" className="text-error">{error}</p>}
      {manage && (
        <Button type="submit" disabled={!ready} loading={busy} reason={!ready && t("saveNeeded")} reasonClassName="self-start" data-testid="sso-save">
          {t("save")}
        </Button>
      )}
    </form>
  );
}

function ScimSection({ manage }: { manage: boolean }) {
  const t = useTranslations("settings.sso.scim");
  const { org } = useOrg();
  const token = useScimToken(org.id);
  const { createScimToken, revokeScimToken } = useSsoMutations(org.id);
  const relative = useRelativeTime();
  const [created, setCreated] = useState<ScimTokenCreated | null>(null);
  const origin = useOrigin();
  const baseUrl = created?.baseUrl ?? token.data?.baseUrl ?? `${origin}/api/v1/scim/v2`;
  const create = async () => setCreated(await createScimToken.mutateAsync());
  return (
    <Panel title={t("title")} bodyClassName="flex flex-col gap-3" data-testid="sso-scim">
      <p className="max-w-prose text-muted-foreground">{t("hint")}</p>
      <p className="flex flex-wrap items-center gap-2">{t("baseUrl")} <Copyable value={baseUrl} testId="scim-base-url" /></p>
      {token.isError && <InlineError error={token.error} onRetry={() => token.refetch()} />}
      {token.isPending && <LoadingLines />}
      {token.data === null && !created && <p className="text-muted-foreground">{t("none")}</p>}
      {token.data && (
        <p className="text-muted-foreground" data-testid="scim-token-status">
          {token.data.lastUsedAt
            ? t("statusUsed", { created: relative(token.data.createdAt), used: relative(token.data.lastUsedAt) })
            : t("status", { created: relative(token.data.createdAt) })}
        </p>
      )}
      {created && (
        <div role="status" className="flex flex-col gap-1 border-l-2 border-[var(--status-attention)] pl-3" data-testid="scim-token-created">
          <p>{t("showOnce")}</p>
          <Copyable value={created.token} testId="scim-token" />
        </div>
      )}
      {manage && (
        <div className="flex flex-wrap gap-3">
          {token.data ? (
            <ConfirmDialog
              trigger={<Button type="button" variant="outline" data-testid="scim-replace">{t("replace")}</Button>}
              title={t("replaceTitle")}
              body={t("replaceBody")}
              confirm={t("replace")}
              onConfirm={create}
            />
          ) : (
            <Button type="button" variant="outline" loading={createScimToken.isPending} onClick={() => void create().catch(() => {})}
              data-testid="scim-create">
              {t("create")}
            </Button>
          )}
          {token.data && (
            <ConfirmDialog
              trigger={<Button type="button" variant="ghost" data-testid="scim-revoke">{t("revoke")}</Button>}
              title={t("revokeTitle")}
              body={t("revokeBody")}
              confirm={t("revoke")}
              destructive
              onConfirm={async () => {
                await revokeScimToken.mutateAsync();
                setCreated(null);
              }}
            />
          )}
        </div>
      )}
    </Panel>
  );
}
