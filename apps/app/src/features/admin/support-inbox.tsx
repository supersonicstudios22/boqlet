"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useAdminHandleSupportMessage, useAdminSupportMessages, type SupportMessage } from "@/api/hooks/admin";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { StatusTag } from "@/components/ui/status-tag";
import { PageTitle } from "@/components/shell/page-chrome";
import { EmptyState, KeyValue, KeyValueList, Panel } from "@/components/ui/panel";

type Status = "open" | "handled" | "all";
const STATUSES: Status[] = ["open", "handled", "all"];

/**
 * Review D-57 (F19 §8): the support inbox. Messages from Help → Contact support, newest first, with the sender's
 * account and organisation; open one to read it, answer by email, and mark it handled (or open again).
 */
export function AdminSupportView() {
  const t = useTranslations("admin.support");
  const [status, setStatus] = useState<Status>("open");
  const [selected, setSelected] = useState<string | null>(null);
  const messages = useAdminSupportMessages(status);
  const list = messages.data ?? [];
  const open = list.find((m) => m.id === selected) ?? null;
  return (
    <div className="flex flex-col gap-4" data-testid="admin-support">
      <PageTitle>{t("title")}</PageTitle>
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      {/* P64: which messages show is a filter: the page's toolbar row. */}
      <label className="flex items-center gap-1.5 self-start">
        <span className="text-muted-foreground">{t("show")}</span>
        <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as Status)} data-testid="support-status">
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`status.${s}`)}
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
            <ul className="flex flex-col divide-y divide-divider" data-testid="support-list">
              {list.map((m) => (
                <li key={m.id}>
                  {/* P64: a row of the list is the shared quiet button, the open one marked "you are here". */}
                  <Button
                    variant="ghost"
                    aria-current={m.id === selected ? "true" : undefined}
                    className="h-auto w-full flex-col items-start justify-start gap-0.5 rounded-none px-3 py-1.5 text-left font-normal whitespace-normal aria-[current]:bg-accent-tint aria-[current]:text-accent-text"
                    onClick={() => setSelected(m.id)}
                    data-testid="support-row"
                  >
                    <span className="font-semibold break-words">{m.subject}</span>
                    <span className="text-muted-foreground break-words">
                      {m.orgName ? t("senderOrg", { name: m.sender.name, org: m.orgName }) : m.sender.name}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>
          {open ? <MessageDetail message={open} /> : null}
        </div>
      )}
    </div>
  );
}

function MessageDetail({ message: m }: { message: SupportMessage }) {
  const t = useTranslations("admin.support");
  const format = useFormatter();
  const handle = useAdminHandleSupportMessage();
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: "medium", timeStyle: "short" });
  const handled = m.handledAt != null;
  const replySubject = encodeURIComponent(t("replySubject", { subject: m.subject }));
  return (
    <article className="flex min-w-0 flex-col border border-border bg-panel" data-testid="support-detail">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <h2 className="min-w-0 flex-1 font-semibold break-words text-foreground-strong">{m.subject}</h2>
        {handled && (
          <StatusTag kind="quiet" data-testid="support-handled">
            {m.handledBy ? t("handledBy", { date: date(m.handledAt!), name: m.handledBy.name }) : t("handled", { date: date(m.handledAt!) })}
          </StatusTag>
        )}
      </header>
      <KeyValueList>
        <KeyValue label={t("from")}>
          <span data-testid="support-sender">{t("sender", { name: m.sender.name, email: m.sender.email ?? "" })}</span>
        </KeyValue>
        <KeyValue label={t("org")}>
          <span data-testid="support-org">
            {m.orgId ? (
              <Link className="text-link underline" href={`/admin/orgs/${m.orgId}`}>
                {m.orgPlanId ? t("orgPlan", { org: m.orgName ?? "", plan: m.orgPlanId }) : m.orgName}
              </Link>
            ) : (
              t("noOrg")
            )}
          </span>
        </KeyValue>
        <KeyValue label={t("received")}>{date(m.createdAt)}</KeyValue>
      </KeyValueList>
      <div className="flex flex-col gap-3 px-3 py-3">
        {m.page && <p className="text-muted-foreground">{t("page", { page: m.page })}</p>}
        <p className="whitespace-pre-wrap break-words" data-testid="support-body">
          {m.body}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={handled ? "outline" : "default"}
            disabled={handle.isPending}
            loading={handle.isPending && handle.variables?.messageId === m.id}
            onClick={() => handle.mutate({ messageId: m.id, handled: !handled })}
            data-testid="support-toggle"
          >
            {handled ? t("reopen") : t("markHandled")}
          </Button>
          <Button render={<a href={`mailto:${m.sender.email ?? ""}?subject=${replySubject}`} />} nativeButton={false} variant="outline" data-testid="support-reply">
            {t("reply")}
          </Button>
        </div>
      </div>
    </article>
  );
}
