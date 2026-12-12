"use client";

import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  useAdminAnnouncements,
  useAdminDeleteAnnouncement,
  useAdminSaveAnnouncement,
  type AdminAnnouncement,
  type AnnouncementInput,
} from "@/api/hooks/admin";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { InlineError } from "@/components/errors/inline-error";
import { Field } from "@/components/field";
import { LoadingLines } from "@/components/loading";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusTag } from "@/components/ui/status-tag";
import { PageActions, PageTitle } from "@/components/shell/page-chrome";
import { EmptyState, Panel } from "@/components/ui/panel";

const LEVELS: AnnouncementInput["level"][] = ["info", "warning", "critical"];

/** "2026-12-01T14:30" in the browser's time zone, for a `datetime-local` input. */
export function toLocalInput(iso: string | Date): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A `datetime-local` value (the browser's time zone) as an ISO instant, or null when it isn't one. */
export function fromLocalInput(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** An app path ("/help") or an absolute http(s) address, as the API accepts; blank is none. */
export function validLink(value: string): boolean {
  const link = value.trim();
  if (!link) return true;
  if (/\s|\\/.test(link)) return false;
  if (link.startsWith("/")) return !link.startsWith("//");
  try {
    const url = new URL(link);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
  } catch {
    return false;
  }
}

export function announcementState(a: Pick<AdminAnnouncement, "startsAt" | "endsAt">, now = Date.now()): "running" | "scheduled" | "ended" {
  if (Date.parse(a.endsAt) <= now) return "ended";
  return Date.parse(a.startsAt) > now ? "scheduled" : "running";
}

interface Draft {
  id?: string;
  text: string;
  link: string;
  level: AnnouncementInput["level"];
  startsAt: string;
  endsAt: string;
}

const fresh = (): Draft => ({
  text: "",
  link: "",
  level: "info",
  startsAt: toLocalInput(new Date()),
  endsAt: toLocalInput(new Date(Date.now() + 7 * 86_400_000)),
});

/**
 * Review D-57 (F19 §8): the platform's announcements. Write one (text, optional link, level, start and end), and
 * every signed-in person sees it at the top of the app while it runs, until they dismiss it. The list shows each one's
 * state and how many people dismissed it; end one now, edit it or delete it.
 */
export function AdminAnnouncementsView() {
  const t = useTranslations("admin.announcements");
  const format = useFormatter();
  const list = useAdminAnnouncements();
  const save = useAdminSaveAnnouncement();
  const remove = useAdminDeleteAnnouncement();
  const [draft, setDraft] = useState<Draft | null>(null);
  // Which announcement "End now" saves, so only that button shows the loading mark (the form shares `save`).
  const [ending, setEnding] = useState<string | null>(null);
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: "medium", timeStyle: "short" });
  const endNow = async (a: AdminAnnouncement) => {
    setEnding(a.id);
    try {
      await save.mutateAsync({ id: a.id, text: a.text, link: a.link ?? null, level: a.level, startsAt: a.startsAt, endsAt: new Date().toISOString() });
    } finally {
      setEnding(null);
    }
    toast.success(t("saved"));
  };
  return (
    // P64: the title and "New announcement" (the page's one primary) in the top bar; the form and the list as panels.
    <div className="flex max-w-5xl flex-col gap-4" data-testid="admin-announcements">
      <PageTitle>{t("title")}</PageTitle>
      {!draft && (
        <PageActions>
          <Button onClick={() => setDraft(fresh())} data-testid="announcement-new">
            {t("new")}
          </Button>
        </PageActions>
      )}
      <p className="max-w-prose text-muted-foreground">{t("intro")}</p>
      {draft && (
        <AnnouncementForm
          key={draft.id ?? "new"}
          draft={draft}
          busy={save.isPending}
          saving={save.isPending && ending === null}
          onCancel={() => setDraft(null)}
          onSave={async (input) => {
            await save.mutateAsync({ ...input, id: draft.id });
            toast.success(t("saved"));
            setDraft(null);
          }}
        />
      )}
      {list.isError && <InlineError error={list.error} onRetry={() => list.refetch()} />}
      {list.isPending && <LoadingLines />}
      {list.data && list.data.length === 0 && (
        <Panel flush>
          <EmptyState>{t("empty")}</EmptyState>
        </Panel>
      )}
      {list.data && list.data.length > 0 && (
        <Panel flush>
        <ul className="flex flex-col divide-y divide-divider" data-testid="announcement-list">
          {list.data.map((a) => {
            const state = announcementState(a);
            return (
              <li key={a.id} className="flex flex-col gap-1.5 px-3 py-2" data-testid="announcement-row">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusTag kind={state === "running" ? "working" : "quiet"}>{t(`state.${state}`)}</StatusTag>
                  <StatusTag kind={a.level === "critical" ? "error" : a.level === "warning" ? "attention" : "quiet"}>{t(`levels.${a.level}`)}</StatusTag>
                  <span className="text-muted-foreground">{t("window", { start: date(a.startsAt), end: date(a.endsAt) })}</span>
                </div>
                <p className="break-words">{a.text}</p>
                {a.link && <p className="break-all text-muted-foreground">{a.link}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">{t("dismissals", { count: a.dismissals ?? 0 })}</span>
                  <div className="flex-1" />
                  {state === "running" && (
                    <Button variant="outline" size="sm" disabled={save.isPending} loading={ending === a.id} onClick={() => void endNow(a)} data-testid="announcement-end">
                      {t("endNow")}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDraft({ id: a.id, text: a.text, link: a.link ?? "", level: a.level, startsAt: toLocalInput(a.startsAt), endsAt: toLocalInput(a.endsAt) })
                    }
                    data-testid="announcement-edit"
                  >
                    {t("edit")}
                  </Button>
                  <ConfirmDialog
                    trigger={
                      <Button variant="outline" size="sm" data-testid="announcement-delete">
                        {t("delete")}
                      </Button>
                    }
                    title={t("deleteTitle")}
                    body={t("deleteBody")}
                    confirm={t("delete")}
                    destructive
                    testId="announcement-delete-confirm"
                    onConfirm={async () => {
                      await remove.mutateAsync(a.id);
                      toast.success(t("deleted"));
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        </Panel>
      )}
    </div>
  );
}

function AnnouncementForm({
  draft,
  busy,
  saving,
  onCancel,
  onSave,
}: {
  draft: Draft;
  busy: boolean;
  saving: boolean;
  onCancel: () => void;
  onSave: (input: AnnouncementInput) => Promise<void>;
}) {
  const t = useTranslations("admin.announcements");
  const [value, setValue] = useState(draft);
  const set = <K extends keyof Draft>(key: K, v: Draft[K]) => setValue((d) => ({ ...d, [key]: v }));
  const startsAt = fromLocalInput(value.startsAt);
  const endsAt = fromLocalInput(value.endsAt);
  const textOk = value.text.trim().length > 0 && value.text.trim().length <= 500;
  const linkOk = validLink(value.link);
  const windowOk = startsAt !== null && endsAt !== null && Date.parse(endsAt) > Date.parse(startsAt);
  const ok = textOk && linkOk && windowOk && !busy;
  return (
    <Panel title={draft.id ? t("edit") : t("new")}>
    <form
      className="flex max-w-2xl flex-col gap-4"
      data-testid="announcement-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ok) return;
        await onSave({ text: value.text.trim(), link: value.link.trim() || null, level: value.level, startsAt: startsAt!, endsAt: endsAt! });
      }}
    >
      <Field id="announcement-text" label={t("text")} hint={t("textHint")}>
        <Textarea
          id="announcement-text"
          aria-describedby="announcement-text-hint"
          rows={3}
          maxLength={500}
          value={value.text}
          onChange={(e) => set("text", e.target.value)}
          className="rounded-[var(--radius)] border border-input bg-control px-2 py-1 text-ui outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="announcement-text"
        />
      </Field>
      <Field id="announcement-link" label={t("link")} hint={t("linkHint")} error={linkOk ? undefined : t("linkInvalid")}>
        <Input id="announcement-link" className="w-full max-w-xl" maxLength={2000} value={value.link} onChange={(e) => set("link", e.target.value)} data-testid="announcement-link" />
      </Field>
      <div className="flex flex-wrap gap-4">
        <Field id="announcement-level" label={t("level")}>
          <NativeSelect id="announcement-level" value={value.level} onChange={(e) => set("level", e.target.value as Draft["level"])} data-testid="announcement-level">
            {LEVELS.map((l) => (
              <option key={l} value={l}>
                {t(`levels.${l}`)}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field id="announcement-starts" label={t("startsAt")}>
          <Input id="announcement-starts" type="datetime-local" value={value.startsAt} onChange={(e) => set("startsAt", e.target.value)} data-testid="announcement-starts" />
        </Field>
        <Field id="announcement-ends" label={t("endsAt")} error={windowOk || startsAt === null || endsAt === null ? undefined : t("endBeforeStart")}>
          <Input id="announcement-ends" type="datetime-local" value={value.endsAt} onChange={(e) => set("endsAt", e.target.value)} data-testid="announcement-ends" />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={!ok} loading={saving} reason={!busy && t("saveNeeded")} data-testid="announcement-save">
          {draft.id ? t("save") : t("create")}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t("cancel")}
        </Button>
      </div>
    </form>
    </Panel>
  );
}
