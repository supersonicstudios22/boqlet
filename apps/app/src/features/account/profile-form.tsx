"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { LOCALE_COOKIE, offeredLocales } from "@/i18n/config";
import { LIMITS } from "@/lib/limits";

/**
 * S04: name and language, starting from the server's values. A name over the limit is said, not cut: the input has
 * no `maxLength` (it drops the end of a paste without a word), and nothing is saved until it fits (QA BUG-057).
 */
export function ProfileForm({ user }: { user: { name: string; email: string; locale: string } }) {
  const t = useTranslations("account");
  const message = useErrorMessage();
  const client = useQueryClient();
  const router = useRouter();
  const [name, setName] = useState(user.name);
  const [locale, setLocale] = useState(user.locale);
  const tooLong = name.trim().length > LIMITS.personName;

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

  // P64: a panel with its heading; the fields in one column, Save the panel's one primary.
  return (
    <Panel title={t("profile")}>
      <form
        className="flex max-w-md flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!tooLong) save.mutate();
        }}
      >
        <Field id="account-name" label={t("name")} error={tooLong ? t("nameTooLong", { max: LIMITS.personName }) : undefined}>
          <Input
            id="account-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            aria-invalid={tooLong || undefined}
            aria-describedby={tooLong ? "account-name-error" : undefined}
            data-testid="account-name"
          />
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
          <Button type="submit" disabled={!name.trim()} loading={save.isPending} data-testid="account-save">
            {t("save")}
          </Button>
        </div>
      </form>
    </Panel>
  );
}
