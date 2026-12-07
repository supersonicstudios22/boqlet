"use client";

import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useMe } from "@/api/hooks/me";
import { useSendSupportMessage } from "@/api/hooks/support";
import { Field } from "@/components/field";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOrgScope } from "@/features/orgs/org-context";
import { usePageTitle } from "@/lib/page-title";
import { useSupportEmail } from "./support";

/** The app path the person came from (`?from=`), when it is one. */
export function fromPage(value: string | null): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.length > 500) return null;
  return value;
}

/**
 * Review D-57: "Contact support" from the Help menu. The message reaches the platform admin's support inbox with the
 * sender's account and the organisation they choose (the one open by default), and the support address gets a copy
 * to answer by email. The support address itself stays below, for those who prefer email.
 */
export function ContactForm() {
  const t = useTranslations("help.contactPage");
  usePageTitle(2, t("title"));
  const me = useMe();
  const scope = useOrgScope();
  const params = useSearchParams();
  const support = useSupportEmail().data;
  const send = useSendSupportMessage();
  const memberships = me.data?.memberships ?? [];
  const [org, setOrg] = useState<string | null>(null);
  const orgId = org ?? scope?.org.id ?? "";
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState(false);
  const email = me.data?.user.email ?? "";
  const valid = subject.trim().length > 0 && subject.trim().length <= 200 && body.trim().length > 0 && body.trim().length <= 5000;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-6 py-10" data-testid="help-contact-page">
      <header className="flex flex-col gap-2">
        <h1 className="text-title">{t("title")}</h1>
        <p className="prose-text text-muted-foreground">{t("intro", { email })}</p>
      </header>
      {sent ? (
        <div className="flex flex-col items-start gap-3" role="status" data-testid="help-contact-sent">
          <p>{t("sent", { email })}</p>
          <Button
            variant="outline"
            onClick={() => {
              setSubject("");
              setBody("");
              setSent(false);
            }}
          >
            {t("another")}
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!valid || send.isPending) return;
            await send.mutateAsync({ subject: subject.trim(), body: body.trim(), orgId: orgId || null, page: fromPage(params.get("from")) });
            setSent(true);
          }}
        >
          {memberships.length > 0 && (
            <Field id="contact-org" label={t("org")}>
              <NativeSelect id="contact-org" className="w-80 max-w-full" value={orgId} onChange={(e) => setOrg(e.target.value)} data-testid="help-contact-org">
                <option value="">{t("noOrg")}</option>
                {memberships.map((m) => (
                  <option key={m.org.id} value={m.org.id}>
                    {m.org.name}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          <Field id="contact-subject" label={t("subject")}>
            <Input id="contact-subject" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} data-testid="help-contact-subject" />
          </Field>
          <Field id="contact-message" label={t("message")} hint={t("messageHint")}>
            <Textarea
              id="contact-message"
              aria-describedby="contact-message-hint"
              rows={8}
              maxLength={5000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="rounded-[var(--radius)] border border-input bg-transparent px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="help-contact-message"
            />
          </Field>
          <Button type="submit" disabled={!valid || send.isPending} reason={!valid && t("sendNeeded")} reasonClassName="self-start" data-testid="help-contact-send">
            {t("send")}
          </Button>
        </form>
      )}
      {support && (
        <p className="text-muted-foreground">
          {t.rich("orEmail", { email: support, link: (chunks) => <a className="text-link underline" href={`mailto:${support}`}>{chunks}</a> })}
        </p>
      )}
    </div>
  );
}
