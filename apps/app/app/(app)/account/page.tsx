"use client";

import { useState, useSyncExternalStore } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useMe } from "@/api/hooks/me";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { LastOrgShell } from "@/components/shell/last-org-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, Panel } from "@/components/ui/panel";
import { StatusTag } from "@/components/ui/status-tag";
import { PageNotices, PageTitle } from "@/components/shell/page-chrome";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Ellipsis } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { isApiError } from "@/api/errors";
import { signedOut } from "@/auth";
import { EmailPreferences } from "@/features/notifications/email-preferences";
import { ProfileForm } from "@/features/account/profile-form";
import { TwoStepSignIn } from "@/features/account/two-step";
import { TwoStepHold } from "@/features/account/two-step-hold";
import { heldForTwoStep, subscribeTwoStepHold } from "@/api/two-step-hold";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";

/** S04 inside the app's chrome (review C-48): the left navigation and top bar of the org last opened. */
export default function AccountRoute() {
  // QA BUG-015: held at two-step sign-in, the org's chrome can load nothing: the page alone, as for someone in no org.
  const held = useSyncExternalStore(subscribeTwoStepHold, heldForTwoStep, () => false);
  if (held)
    return (
      <main id="main" className="mx-auto max-w-3xl px-4 py-4">
        <AccountPage held />
      </main>
    );
  return (
    <LastOrgShell>
      <AccountPage />
    </LastOrgShell>
  );
}

/** S04: my name and language, email notifications (F13), my organisations, leaving one, deleting the account (F01). */
function AccountPage({ held = false }: { held?: boolean }) {
  const t = useTranslations("account");
  usePageTitle(2, t("title"));
  const roles = useTranslations("common.roles");
  const message = useErrorMessage();
  const me = useMe();
  const client = useQueryClient();
  const [leaveError, setLeaveError] = useState<{ orgId: string; text: string } | null>(null);
  const leave = useMutation({
    mutationFn: async (orgId: string) => api.DELETE("/orgs/{orgId}/members/{userId}", { params: { path: { orgId, userId: me.data!.user.id } } }),
    onSuccess: async () => {
      setLeaveError(null);
      await client.invalidateQueries({ queryKey: keys.me() });
    },
    onError: (e, orgId) => setLeaveError({ orgId, text: message(e) }),
  });

  // P64: the title in the top bar; each part of the account a panel in one column; leaving an org in its row's ⋯.
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <PageTitle>{t("title")}</PageTitle>
      {held && (
        <PageNotices>
          <TwoStepHold />
        </PageNotices>
      )}
      {me.isError && <InlineError error={me.error} onRetry={() => me.refetch()} />}
      {me.isPending && <LoadingLines />}
      {me.data && <ProfileForm user={me.data.user} />}
      {me.data && <EmailPreferences />}
      {me.data && <TwoStepSignIn />}
      <Panel title={t("orgs")} flush>
        {me.data?.memberships.length === 0 && <EmptyState>{t("noOrgs")}</EmptyState>}
        <ul className="flex flex-col divide-y divide-divider">
          {me.data?.memberships.map((m) => (
            <li key={m.org.id} className="flex flex-col px-3" data-testid={`account-org-${m.org.slug}`}>
              <div className="flex min-h-[30px] items-center gap-3">
                <Link href={`/${m.org.slug}`} className="min-w-0 flex-1 truncate text-foreground-strong hover:underline">
                  {m.org.name}
                </Link>
                <StatusTag kind="quiet">{roles(m.role)}</StatusTag>
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={t("orgMenu", { name: m.org.name })} data-testid={`account-org-menu-${m.org.slug}`} />}>
                    <Ellipsis aria-hidden />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => leave.mutate(m.org.id)} data-testid={`leave-${m.org.slug}`}>
                      {t("leave")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              {leaveError?.orgId === m.org.id && (
                <p role="alert" className="pb-1.5 text-error">
                  {leaveError.text}
                </p>
              )}
            </li>
          ))}
        </ul>
      </Panel>
      {me.data && <DeleteAccount email={me.data.user.email} />}
    </div>
  );
}

/**
 * Review D-48: deleting one's own account. The API anonymises it ("Deleted user" wherever the person is named)
 * and ends the session; an only owner of an organisation is told which ones to hand over or delete first.
 */
function DeleteAccount({ email }: { email: string }) {
  const t = useTranslations("account.delete");
  const message = useErrorMessage();
  const format = useFormatter();
  const [confirm, setConfirm] = useState("");
  const remove = useMutation({
    mutationFn: async () => api.DELETE("/me", { body: { confirmEmail: confirm.trim() } }),
    onSuccess: () => signedOut("account_deleted"),
    onError: () => {},
  });
  const matches = confirm.trim().toLowerCase() === email.toLowerCase();
  const owned = isApiError(remove.error) && remove.error.code === "last_owner"
    ? ((remove.error.details?.orgs as { name?: string }[] | undefined) ?? []).map((o) => o.name ?? "").filter(Boolean)
    : [];
  return (
    <Panel title={<span className="text-error">{t("title")}</span>} bodyClassName="flex flex-col gap-3" data-testid="delete-account">
      <p className="max-w-prose text-muted-foreground">{t("body")}</p>
      <AlertDialog>
        <AlertDialogTrigger render={<Button variant="destructive" className="self-start" data-testid="delete-account-open" />}>{t("open")}</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirmBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <Input type="email" autoComplete="off" maxLength={254} aria-label={t("typeEmail")} placeholder={email} value={confirm} onChange={(e) => setConfirm(e.target.value)} data-testid="delete-account-email" />
          {remove.error && (
            <p role="alert" className="text-error">
              {owned.length > 0 ? t("ownerOf", { orgs: format.list(owned, { type: "conjunction" }) }) : message(remove.error)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" disabled={!matches || remove.isPending} onClick={() => remove.mutate()} data-testid="delete-account-confirm">
              {t("confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Panel>
  );
}
