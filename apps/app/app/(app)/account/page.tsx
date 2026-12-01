"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useMe } from "@/api/hooks/me";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { LastOrgShell } from "@/components/shell/last-org-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { TwoStepSignIn } from "@/features/account/two-step";
import { LOCALE_COOKIE, offeredLocales } from "@/i18n/config";
import { LIMITS } from "@/lib/limits";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { usePageTitle } from "@/lib/page-title";

/** S04 inside the app's chrome (review C-48): the left navigation and top bar of the org last opened. */
export default function AccountRoute() {
  return (
    <LastOrgShell>
      <AccountPage />
    </LastOrgShell>
  );
}

/** S04: my name and language, email notifications (F13), my organisations, leaving one, deleting the account (F01). */
function AccountPage() {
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

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-10">
      <h1 className="text-title">{t("title")}</h1>
      {me.isError && <InlineError error={me.error} onRetry={() => me.refetch()} />}
      {me.isPending && <LoadingLines />}
      {me.data && <ProfileForm user={me.data.user} />}
      {me.data && <EmailPreferences />}
      {me.data && <TwoStepSignIn />}
      <section className="flex flex-col gap-3">
        <h2 className="label-caps">{t("orgs")}</h2>
        {me.data?.memberships.length === 0 && <p className="text-muted-foreground">{t("noOrgs")}</p>}
        <ul className="flex flex-col divide-y divide-border border-y border-border">
          {me.data?.memberships.map((m) => (
            <li key={m.org.id} className="flex flex-col gap-1 py-2" data-testid={`account-org-${m.org.slug}`}>
              <div className="flex items-center gap-4">
                <Link href={`/${m.org.slug}`} className="flex-1 hover:underline">
                  {m.org.name}
                </Link>
                <span className="label-caps text-muted-foreground">{roles(m.role)}</span>
                <Button variant="ghost" onClick={() => leave.mutate(m.org.id)} data-testid={`leave-${m.org.slug}`}>
                  {t("leave")}
                </Button>
              </div>
              {leaveError?.orgId === m.org.id && (
                <p role="alert" className="text-error">
                  {leaveError.text}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>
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
    <section className="flex flex-col gap-3 border-t border-[var(--status-error)] pt-6" data-testid="delete-account">
      <h2 className="label-caps text-error">{t("title")}</h2>
      <p className="prose-text text-muted-foreground">{t("body")}</p>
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
    </section>
  );
}

/** Name and language, starting from the server's values. */
function ProfileForm({ user }: { user: { name: string; email: string; locale: string } }) {
  const t = useTranslations("account");
  const message = useErrorMessage();
  const client = useQueryClient();
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [locale, setLocale] = useState(user.locale);

  const save = useMutation({
    mutationFn: async () => (await api.PATCH("/me", { body: { name: name.trim(), locale } })).data!,
    onSuccess: async (user) => {
      document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(user.locale)}; path=/; max-age=31536000; samesite=lax`;
      toast(t("saved"));
      await client.invalidateQueries({ queryKey: keys.me() });
      router.refresh();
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
      <h2 className="label-caps">{t("profile")}</h2>
      <Field id="account-name" label={t("name")}>
        <Input id="account-name" maxLength={LIMITS.personName} value={name} onChange={(e) => setName(e.target.value)} required data-testid="account-name" />
      </Field>
      <Field id="account-email" label={t("email")} hint={t("emailHint")}>
        <Input id="account-email" value={user.email} readOnly />
      </Field>
      <Field id="account-locale" label={t("language")}>
        <NativeSelect id="account-locale" value={locale} onChange={(e) => setLocale(e.target.value)} data-testid="account-locale">
          {offeredLocales(user.locale).map((l) => (
            <option key={l} value={l}>
              {t(`languages.${l}`)}
            </option>
          ))}
        </NativeSelect>
      </Field>
      {save.error && (
        <p role="alert" className="text-error">
          {message(save.error)}
        </p>
      )}
      <div>
        <Button type="submit" disabled={!name.trim() || save.isPending} data-testid="account-save">
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
