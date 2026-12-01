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
    <div className="flex max-w-5xl flex-col gap-6" data-testid="admin-support">
      <header className="flex flex-col gap-2">
        <h1 className="text-title">{t("title")}</h1>
        <p className="text-muted-foreground">{t("intro")}</p>
      </header>
      <label className="flex items-center gap-2">
        <span className="label-caps text-muted-foreground">{t("show")}</span>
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
      {messages.data && list.length === 0 && <p className="text-muted-foreground">{t("empty")}</p>}
      {list.length > 0 && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <ul className="flex flex-col divide-y divide-border border-y border-border" data-testid="support-list">
            {list.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  aria-current={m.id === selected ? "true" : undefined}
                  className="flex w-full flex-col items-start gap-0.5 px-2 py-2 text-left hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-[current]:bg-muted"
                  onClick={() => setSelected(m.id)}
                  data-testid="support-row"
                >
                  <span className="font-semibold break-words">{m.subject}</span>
                  <span className="text-muted-foreground break-words">
                    {m.orgName ? t("senderOrg", { name: m.sender.name, org: m.orgName }) : m.sender.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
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
    <article className="flex min-w-0 flex-col gap-4" data-testid="support-detail">
      <header className="flex flex-col gap-1">
        <h2 className="font-semibold break-words">{m.subject}</h2>
        {handled && (
          <StatusTag kind="quiet" className="self-start" data-testid="support-handled">
            {m.handledBy ? t("handledBy", { date: date(m.handledAt!), name: m.handledBy.name }) : t("handled", { date: date(m.handledAt!) })}
          </StatusTag>
        )}
      </header>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
        <dt className="text-muted-foreground">{t("from")}</dt>
        <dd className="break-words" data-testid="support-sender">
          {t("sender", { name: m.sender.name, email: m.sender.email ?? "" })}
        </dd>
        <dt className="text-muted-foreground">{t("org")}</dt>
        <dd data-testid="support-org">
          {m.orgId ? (
            <Link className="text-link underline" href={`/admin/orgs/${m.orgId}`}>
              {m.orgPlanId ? t("orgPlan", { org: m.orgName ?? "", plan: m.orgPlanId }) : m.orgName}
            </Link>
          ) : (
            t("noOrg")
          )}
        </dd>
        <dt className="text-muted-foreground">{t("received")}</dt>
        <dd>{date(m.createdAt)}</dd>
      </dl>
      {m.page && <p className="text-muted-foreground">{t("page", { page: m.page })}</p>}
      <p className="whitespace-pre-wrap break-words" data-testid="support-body">
        {m.body}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button render={<a href={`mailto:${m.sender.email ?? ""}?subject=${replySubject}`} />} nativeButton={false} variant="outline" data-testid="support-reply">
          {t("reply")}
        </Button>
        <Button
          variant={handled ? "outline" : "default"}
          disabled={handle.isPending}
          onClick={() => handle.mutate({ messageId: m.id, handled: !handled })}
          data-testid="support-toggle"
        >
          {handled ? t("reopen") : t("markHandled")}
        </Button>
      </div>
    </article>
  );
}
