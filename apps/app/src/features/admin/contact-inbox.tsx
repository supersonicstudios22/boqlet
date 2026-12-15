"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useAdminContactMessages, useAdminHandleContactMessage, type ContactMessage } from "@/api/hooks/admin";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { StatusTag } from "@/components/ui/status-tag";
import { EmptyState, KeyValue, KeyValueList, Panel } from "@/components/ui/panel";
import { attributionLabel } from "@/lib/attribution";

type Status = "open" | "handled" | "all";
const STATUSES: Status[] = ["open", "handled", "all"];

/**
 * Admin › Support: the public site's contact form messages, below the support inbox. Newest first, read-only apart
 * from marking one handled (or open again); answer by email (the operator's copy has the sender as Reply-To).
 * Messages are deleted 12 months after they arrived.
 */
export function AdminContactMessages() {
  const t = useTranslations("admin.contact");
  const ts = useTranslations("admin.support");
  const [status, setStatus] = useState<Status>("open");
  const [selected, setSelected] = useState<string | null>(null);
  const messages = useAdminContactMessages(status);
  const list = messages.data ?? [];
  const open = list.find((m) => m.id === selected) ?? null;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="admin-contact-title" data-testid="admin-contact">
      <h2 id="admin-contact-title" className="font-semibold text-foreground-strong">
        {t("title")}
      </h2>
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      <label className="flex items-center gap-1.5 self-start">
        <span className="text-muted-foreground">{ts("show")}</span>
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as Status)} data-testid="contact-status">
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {ts(`status.${s}`)}
            </option>
          ))}
        </NativeSelect>
      </label>
      {messages.isError && <InlineError error={messages.error} onRetry={() => messages.refetch()} />}
      {messages.isPending && <LoadingLines />}
      {messages.data && list.length === 0 && (
        <Panel flush>
          <EmptyState>{t("empty")}</EmptyState>
        </Panel>
      )}
      {list.length > 0 && (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Panel flush>
            <ul className="flex flex-col divide-y divide-divider" data-testid="contact-list">
              {list.map((m) => (
                <li key={m.id}>
                  <Button
                    variant="ghost"
                    aria-current={m.id === selected ? "true" : undefined}
                    className="h-auto w-full flex-col items-start justify-start gap-0.5 rounded-none px-3 py-1.5 text-left font-normal whitespace-normal aria-[current]:bg-accent-tint aria-[current]:text-accent-text"
                    onClick={() => setSelected(m.id)}
                    data-testid="contact-row"
                  >
                    <span className="font-semibold break-words">{m.company ? ts("senderOrg", { name: m.name, org: m.company }) : m.name}</span>
                    <span className="text-muted-foreground break-words">{t(`topics.${m.topic}`)}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
          {open ? <ContactDetail message={open} /> : null}
        </div>
      )}
    </section>
  );
}

function ContactDetail({ message: m }: { message: ContactMessage }) {
  const t = useTranslations("admin.contact");
  const format = useFormatter();
  const handle = useAdminHandleContactMessage();
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: "medium", timeStyle: "short" });
  const handled = m.handledAt != null;
  const source = attributionLabel(m.attribution);
  return (
    <article className="flex min-w-0 flex-col border border-border bg-panel" data-testid="contact-detail">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <h3 className="min-w-0 flex-1 font-semibold break-words text-foreground-strong">{t(`topics.${m.topic}`)}</h3>
        {handled && (
          <StatusTag kind="quiet" data-testid="contact-handled">
            {m.handledBy ? t("handledBy", { date: date(m.handledAt!), name: m.handledBy.name }) : t("handled", { date: date(m.handledAt!) })}
          </StatusTag>
        )}
      </header>
      <KeyValueList>
        <KeyValue label={t("from")}>
          <span data-testid="contact-sender">{t("sender", { name: m.name, email: m.email })}</span>
        </KeyValue>
        {m.company && <KeyValue label={t("company")}>{m.company}</KeyValue>}
        {m.country && <KeyValue label={t("country")}>{m.country}</KeyValue>}
        <KeyValue label={t("received")}>{date(m.createdAt)}</KeyValue>
        {m.locale && <KeyValue label={t("language")}>{m.locale}</KeyValue>}
        {source && (
          <KeyValue label={t("source")}>
            <span data-testid="contact-source">{source}</span>
          </KeyValue>
        )}
        {m.humanCheck && <KeyValue label={t("humanCheck")}>{t(`humanChecks.${m.humanCheck}`)}</KeyValue>}
      </KeyValueList>
      <div className="flex flex-col gap-3 px-3 py-3">
        {m.page && <p className="text-muted-foreground">{t("page", { page: m.page })}</p>}
        <p className="whitespace-pre-wrap break-words" data-testid="contact-body">
          {m.message}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={handled ? "outline" : "default"}
            disabled={handle.isPending}
            loading={handle.isPending && handle.variables?.messageId === m.id}
            onClick={() => handle.mutate({ messageId: m.id, handled: !handled })}
            data-testid="contact-toggle"
          >
            {handled ? t("reopen") : t("markHandled")}
          </Button>
          <Button
            render={<a href={`mailto:${m.email}?subject=${encodeURIComponent(t("replySubject"))}`} />}
            nativeButton={false}
            variant="outline"
            data-testid="contact-reply"
          >
            {t("reply")}
          </Button>
        </div>
      </div>
    </article>
  );
}
