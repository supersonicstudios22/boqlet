"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { siteLocaleOf } from "@/i18n/config";
import { api } from "@/api/client";
import { isApiError } from "@/api/errors";
import { useMe } from "@/api/hooks/me";
import { keys } from "@/api/keys";
import { authAdapter } from "@/auth";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Review D-10: when the platform admin publishes a new version of the terms of use, everyone signed in
 * is asked to accept it before going on (`Me.terms.required`). The dialog can't be dismissed: accept,
 * or sign out. Reading the terms opens them in a new tab.
 */
export function TermsGate() {
  const t = useTranslations("legal");
  const locale = useLocale();
  const message = useErrorMessage();
  const me = useMe();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const terms = me.data?.terms;
  if (!terms?.required) return null;
  // The site's text in the person's language (`/{lang}/terms`), English where the site has none.
  const site = siteLocaleOf(locale);
  const link = (kind: "terms" | "privacy") => function LegalLink(chunks: React.ReactNode) {
    return <a className="text-link underline" href={`/${site}/${kind}`} target="_blank" rel="noopener noreferrer">{chunks}</a>;
  };

  async function accept() {
    setBusy(true);
    setError("");
    try {
      await api.POST("/me/terms-acceptance", { body: { version: terms!.current } });
    } catch (e) {
      setError(isApiError(e) && e.code === "terms_changed" ? t("changedSince") : message(e));
    } finally {
      await client.invalidateQueries({ queryKey: keys.me() });
      setBusy(false);
    }
  }

  return (
    <AlertDialog open>
      <AlertDialogContent data-testid="terms-gate">
        <AlertDialogHeader>
          <AlertDialogTitle>{t("updatedTitle")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.rich("updatedBody", { version: terms.current, terms: link("terms"), privacy: link("privacy") })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && <p role="alert" className="text-error">{error}</p>}
        <AlertDialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => void authAdapter.signOut()}>{t("signOut")}</Button>
          <Button loading={busy} onClick={() => void accept()} data-testid="terms-accept">{t("acceptUpdated")}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
