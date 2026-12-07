"use client";

import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { Button } from "@/components/ui/button";
import { useLegalDocument, type LegalKind } from "@/features/legal/legal-documents";
import { ReasonDialog } from "./reason-dialog";

/**
 * Review D-10: the platform admin publishes the owner's terms of use and privacy notice (Markdown).
 * Each publish is a new version; a new terms version asks every account to accept it again. boqlet
 * never writes these texts.
 */
export function LegalTexts() {
  const t = useTranslations("admin.settings.legal");
  return (
    <section className="flex flex-col gap-6 border-t pt-6" data-testid="admin-legal">
      <div className="flex flex-col gap-1">
        <h2 className="text-title">{t("title")}</h2>
        <p className="text-muted-foreground">{t("intro")}</p>
      </div>
      <LegalText kind="terms" />
      <LegalText kind="privacy" />
    </section>
  );
}

function LegalText({ kind }: { kind: LegalKind }) {
  const t = useTranslations("admin.settings.legal");
  const tl = useTranslations("legal");
  const format = useFormatter();
  const doc = useLegalDocument(kind);
  const client = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? doc.data?.body ?? "";
  const publish = useMutation({
    mutationFn: async (reason: string) =>
      (await api.PUT("/admin/legal/{kind}", { params: { path: { kind } }, body: { body: text, reason } })).data!,
    onSuccess: async () => {
      setDraft(null);
      toast.success(t("published"));
      await client.invalidateQueries({ queryKey: ["legal", kind] });
      await client.invalidateQueries({ queryKey: keys.adminSettings() });
    },
  });
  const changed = text.trim() !== "" && text.trim() !== (doc.data?.body ?? "").trim();
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`legal-${kind}`} className="font-semibold">{tl(kind)}</label>
      <p className="text-muted-foreground" data-testid={`admin-legal-${kind}-state`}>
        {!doc.data || doc.data.version === 0
          ? t("placeholder")
          : t("current", { version: doc.data.version, date: format.dateTime(new Date(doc.data.publishedAt ?? 0), { dateStyle: "medium" }) })}
      </p>
      <Textarea
        id={`legal-${kind}`}
        className="min-h-48 rounded-md border bg-transparent p-3 font-mono text-ui"
        value={text}
        maxLength={200_000}
        onChange={(e) => setDraft(e.target.value)}
        data-testid={`admin-legal-${kind}`}
      />
      <ReasonDialog
        testId={`admin-legal-${kind}-publish`}
        trigger={<Button className="self-start" variant="outline" disabled={!changed} reason={t("publishNeeded")} data-testid={`admin-legal-${kind}-publish`}>{t("publish")}</Button>}
        title={t("publishTitle", { document: tl(kind) })}
        body={kind === "terms" ? t("publishTermsBody") : t("publishPrivacyBody")}
        submit={t("publish")}
        canSubmit={changed}
        onSubmit={(reason) => publish.mutateAsync(reason)}
      />
    </div>
  );
}
