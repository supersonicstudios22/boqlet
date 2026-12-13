"use client";

import { usePageTitle } from "@/lib/page-title";

import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Ellipsis } from "lucide-react";
import { useArchivePreset, useUnarchivePreset, useDiscardDraft, useParentRebase, usePreset, useRebaseDraft, useReviewPreset, useUpdatePreset, type Preset, type PreviewResult } from "@/api/hooks/library";
import { useMe } from "@/api/hooks/me";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { noticeRowClass } from "@/components/ui/notice";
import { Crumb, PageActions, PageNotices, PageTitle, ShellTabs, StatusStart } from "@/components/shell/page-chrome";
import { useOrg } from "@/features/orgs/org-context";
import { useRelativeTime } from "@/i18n/use-relative-time";
import { Tag } from "./kinds";
import { CloneDialog } from "./clone-dialog";
import { MeasureStep } from "@/features/setup/measure-step";
import { PresetEditor } from "./preset-editor";
import { TemplateTools } from "./template-tools";
import { PreviewResultContext } from "./preview/preview-context";
import { PreviewPanel } from "./preview/preview-panel";
import { PublishDialog } from "./publish-dialog";
import { useDraft } from "./shared/use-draft";
import { PresetUsage } from "./preset-usage";
import { PresetVersions } from "./preset-versions";
import { ParentBehind } from "./parent-rebase";
import { DictionaryRebase } from "./draft-rebase";
import { LIMITS } from "@/lib/limits";
import { InlineError } from "@/components/errors/inline-error";
import { LoadingLines } from "@/components/loading";
import { tabClass } from "@/components/nav-styles";
import { HintMark } from "@/components/ui/hint-mark";

const TABS = ["edit", "versions", "usage"] as const;
/** Review A-45: the kinds new projects take defaults of (one rule set; classifications and dictionaries may be several). */
const DEFAULT_KINDS: string[] = ["rule_set", "classification", "dictionary"];
type Tab = (typeof TABS)[number];

/**
 * Where the Edit tab puts its parts of the page's chrome (P64): the top bar holds one set of actions and the notices
 * row one set of notices, so the page owns both and leaves an element in each for the draft's own (the template
 * tools, Publish, the draft's notices), which only the Edit tab has.
 */
interface Hosts {
  /** Secondary actions, before the page's own. */
  actions?: HTMLElement | null;
  /** The primary (Publish), last in the top bar. */
  primary?: HTMLElement | null;
  notices?: HTMLElement | null;
}

/** Renders `children` into a host element the page left for it, once it exists. */
function Into({ host, children }: { host: HTMLElement | null | undefined; children: ReactNode }) {
  return host ? createPortal(children, host) : null;
}

/**
 * S20 (FE-021 frame, P64 in the shell): the preset's name and tags in the top bar, its actions there (Publish the
 * primary; Download and Upload, Make a copy secondary; details, star, discard and archive in ⋯), its tabs in the tab
 * row: Edit (the draft; the editors of FE-022…FE-024), Versions (history, view, compare, restore as draft) and Where
 * used. The latest version, what a rule set is built on, its reference and the last edit are in the status bar; the
 * draft's state is one strip over the editor (plan §5.2).
 */
export function PresetPage({ presetId }: { presetId: string }) {
  const t = useTranslations("library");
  const { org, can } = useOrg();
  const preset = usePreset(presetId);
  // Review C-47: "ACME cost codes · Library · Firm · boqlet", and where it sits.
  usePageTitle(3, preset.data?.name, t("home.title"), org.name);
  const pathname = usePathname();
  const params = useSearchParams();
  const tabParam = params.get("tab");
  const tab: Tab = (TABS as readonly string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "edit";
  const [actionsHost, setActionsHost] = useState<HTMLElement | null>(null);
  const [primaryHost, setPrimaryHost] = useState<HTMLElement | null>(null);
  const [noticesHost, setNoticesHost] = useState<HTMLElement | null>(null);

  if (preset.isError) {
    return (
      <InlineError error={preset.error} onRetry={() => preset.refetch()} />
    );
  }
  if (!preset.data) return <LoadingLines />;
  const p = preset.data;
  const editable = p.permissions?.edit === true;
  const library = p.projectId ? `/${org.slug}/projects/${p.projectId}/library` : `/${org.slug}/library`;
  const hosts: Hosts = { actions: actionsHost, primary: primaryHost, notices: noticesHost };
  return (
    <div className="flex flex-col gap-3" data-testid="preset-page" data-preset={p.id}>
      <Crumb level={1} href={library}>
        {t("home.title")}
      </Crumb>
      <Crumb level={2} href={`${library}?kind=${p.kind}`}>
        {t(`kinds.${p.kind}`)}
      </Crumb>
      <PageTitle chip={<PresetTags preset={p} />} data-testid="preset-name">
        {p.name}
      </PageTitle>
      <ShellTabs label={t("preset.tabs")}>
        {TABS.map((k) => (
          <Link
            key={k}
            href={k === "edit" ? pathname : `${pathname}?tab=${k}`}
            replace
            scroll={false}
            aria-current={k === tab ? "page" : undefined}
            data-testid={`preset-tab-${k}`}
            className={tabClass(k === tab)}
          >
            {t(`preset.tab.${k}`)}
            {k === "usage" && <span className="font-mono text-data tabular-nums">{p.usedByCount ?? 0}</span>}
          </Link>
        ))}
      </ShellTabs>
      <PageActions>
        <span ref={setActionsHost} className="contents" />
        <PresetActions preset={p} canCopy={can("editLibrary")} orgId={org.id} orgSlug={org.slug} back={`${library}?kind=${p.kind}`} />
        <span ref={setPrimaryHost} className="contents" />
      </PageActions>
      <PageNotices>
        {p.archived && <ArchivedNotice preset={p} />}
        <div ref={setNoticesHost} className="contents" />
      </PageNotices>
      <StatusStart>
        <PresetFacts preset={p} />
      </StatusStart>
      <PresetAbout preset={p} />
      {tab === "edit" && <EditTab preset={p} editable={editable} hosts={hosts} />}
      {tab === "versions" && <PresetVersions preset={p} editable={editable} />}
      {tab === "usage" && <PresetUsage preset={p} />}
    </div>
  );
}

/** The preset's kind, layer and marks, after its name in the top bar. */
function PresetTags({ preset: p }: { preset: Preset }) {
  const t = useTranslations("library");
  return (
    <span className="flex items-center gap-1.5">
      <Tag>{t(`kindsOne.${p.kind}`)}</Tag>
      <Tag data-testid="preset-layer">{t(`layers.${p.layer}`)}</Tag>
      {p.starred && <HintMark hint={t("preset.starredHint")}><Tag>{t("preset.starred")}</Tag></HintMark>}
      {p.defaultForNewProjects && <HintMark hint={t("preset.defaultHint")}><Tag data-testid="preset-default">{t("preset.default")}</Tag></HintMark>}
      {p.archived && <Tag data-testid="preset-archived">{t("preset.archived")}</Tag>}
    </span>
  );
}

/** The latest version, what it is built on, its reference and the last edit: one line in the status bar. */
function PresetFacts({ preset: p }: { preset: Preset }) {
  const t = useTranslations("library");
  const relativeTime = useRelativeTime();
  // DEC-414: a rule set built on another says so ("Built on As modelled version 3").
  const parent = useParentRebase(p.id, p.kind === "rule_set" && p.layer !== "system").data;
  const fact = (label: string, value: ReactNode, testId?: string) => (
    <span className="flex min-w-0 gap-1 whitespace-nowrap">
      <span>{label}</span>
      <span className="text-foreground tabular-nums" data-testid={testId}>
        {value}
      </span>
    </span>
  );
  return (
    <span className="flex min-w-0 items-center gap-4 overflow-hidden text-muted-foreground">
      {fact(t("preset.latest"), p.latestPublishedVersion ? t("preset.versionN", { n: p.latestPublishedVersion.number ?? 0 }) : t("preset.unpublished"), "preset-latest")}
      {parent?.originalName && fact(t("preset.builtOnLabel"), t("preset.parentVersion", { name: parent.originalName, n: parent.pinnedNumber ?? 0 }), "preset-built-on")}
      {p.basedOn && fact(t("preset.basedOn"), p.basedOn)}
      {p.layer !== "system" && p.updatedAt && fact(t("preset.lastEdit"), p.updatedBy ? t("preset.editedBy", { name: p.updatedBy.name, when: relativeTime(p.updatedAt) }) : relativeTime(p.updatedAt))}
    </span>
  );
}

/** The description and "default for new projects" (a setting of the preset, not an action): one row over the tabs. */
function PresetAbout({ preset: p }: { preset: Preset }) {
  const t = useTranslations("library");
  const editable = p.permissions?.edit === true;
  const update = useUpdatePreset(p.id);
  const toggle = editable && p.layer === "org" && DEFAULT_KINDS.includes(p.kind);
  if (!p.description && !toggle) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
      {p.description && <p className="max-w-prose min-w-0 truncate text-muted-foreground">{p.description}</p>}
      {toggle && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={p.defaultForNewProjects === true}
            disabled={update.isPending || (!p.latestPublishedVersion && !p.defaultForNewProjects)}
            onChange={(e) => update.mutate({ defaultForNewProjects: e.target.checked })}
            data-testid="preset-default-toggle"
          />
          {t(p.kind === "rule_set" ? "preset.defaultRuleSet" : "preset.defaultMany")}
          {/* Review C-52 (G-018): a disabled toggle says why, beside it. */}
          {!p.latestPublishedVersion && !p.defaultForNewProjects && (
            <span className="text-muted-foreground" data-testid="preset-default-reason">
              {t("preset.defaultNeedsVersion")}
            </span>
          )}
        </label>
      )}
    </div>
  );
}

/** Review D-35: archiving is not the end of a preset; the notice says so and brings it back. */
function ArchivedNotice({ preset: p }: { preset: Preset }) {
  const t = useTranslations("library");
  const unarchive = useUnarchivePreset(p.id);
  return (
    <div className={noticeRowClass("info", "flex-row flex-wrap items-center gap-3")} role="status">
      <span className="min-w-0 flex-1">{t("preset.archivedNote")}</span>
      {p.permissions?.unarchive && (
        <Button
          variant="outline"
          loading={unarchive.isPending}
          // `mutate`, not an awaited `mutateAsync`: a refusal (402 at the plan's company-preset limit, QA BUG-044,
          // which opens the limit dialog) must not leave a rejected promise nothing catches.
          onClick={() => unarchive.mutate(undefined, { onSuccess: () => toast(t("preset.unarchivedToast", { name: p.name })) })}
          data-testid="preset-unarchive"
        >
          {t("preset.unarchive")}
        </Button>
      )}
    </div>
  );
}

/**
 * The preset's own actions in the top bar: Make a copy as a secondary button; edit details, star, discard the draft
 * and archive in ⋯ (P64: one primary, the rest secondary or in the menu). The menu's items open their dialogs, which
 * live outside the menu so they stay open when it closes.
 */
function PresetActions({ preset: p, canCopy, orgId, orgSlug, back }: { preset: Preset; canCopy: boolean; orgId: string; orgSlug: string; back: string }) {
  const t = useTranslations("library");
  const tb = useTranslations("boqs.actions");
  const router = useRouter();
  const editable = p.permissions?.edit === true;
  const update = useUpdatePreset(p.id);
  const archive = useArchivePreset(p.id);
  const discard = useDiscardDraft(p.id);
  const [dialog, setDialog] = useState<"details" | "archive" | "discard" | null>(null);
  const copyFrom = p.latestPublishedVersion?.id ?? p.draft?.id;
  const close = (open: boolean) => {
    if (!open) setDialog(null);
  };
  return (
    <>
      {canCopy && copyFrom && <CloneDialog preset={p} orgId={orgId} orgSlug={orgSlug} />}
      {editable && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={tb("more")} data-testid="preset-menu" />}>
            <Ellipsis aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setDialog("details")} data-testid="preset-details">
              {t("preset.editDetails")}
            </DropdownMenuItem>
            {p.layer === "org" && (
              <DropdownMenuItem onClick={() => update.mutate({ starred: !p.starred })} disabled={update.isPending} data-testid="preset-star">
                {t(p.starred ? "preset.unstar" : "preset.star")}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {p.draft && (
              <DropdownMenuItem onClick={() => setDialog("discard")} data-testid="discard-draft">
                {t("edit.discard")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem variant="destructive" onClick={() => setDialog("archive")} data-testid="preset-archive">
              {t("preset.archive")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {editable && dialog === "details" && <DetailsDialog preset={p} onClose={() => setDialog(null)} />}
      <Confirm
        open={dialog === "archive"}
        onOpenChange={close}
        title={t("preset.archiveTitle", { name: p.name })}
        body={t("preset.archiveBody")}
        confirm={t("preset.archive")}
        testId="preset-archive-confirm"
        onConfirm={async () => {
          await archive.mutateAsync();
          toast(t("preset.archivedToast", { name: p.name }));
          router.push(back);
        }}
      />
      <Confirm
        open={dialog === "discard"}
        onOpenChange={close}
        title={t("edit.discardTitle")}
        body={t(p.latestPublishedVersion ? "edit.discardBody" : "edit.discardBodyNoVersion")}
        confirm={t("edit.discard")}
        testId="discard-draft-confirm"
        destructive
        onConfirm={() => discard.mutateAsync()}
      />
    </>
  );
}

/**
 * `ConfirmDialog` opened from a menu item: the same question, open while the action runs and closed when it succeeds,
 * but opened by the page (a menu item can't be its trigger: the menu closes and takes the trigger with it).
 */
function Confirm({ open, onOpenChange, title, body, confirm, onConfirm, testId, destructive }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  body: ReactNode;
  confirm: ReactNode;
  onConfirm: () => Promise<unknown>;
  testId: string;
  destructive?: boolean;
}) {
  const tc = useTranslations("common");
  const [busy, setBusy] = useState(false);
  return (
    <AlertDialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{body}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{tc("cancel")}</AlertDialogCancel>
          <Button
            variant={destructive ? "destructive" : "default"}
            loading={busy}
            data-testid={testId}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
                onOpenChange(false);
              } catch {
                // The mutation's own error handling has told the person; the dialog stays open.
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Name, description and "based on" (free text, BR-53). */
function DetailsDialog({ preset: p, onClose }: { preset: Preset; onClose: () => void }) {
  const t = useTranslations("library");
  const tc = useTranslations("common");
  const message = useErrorMessage();
  // Mounted while open (from the ⋯ menu): each opening starts from the preset's current details.
  const [name, setName] = useState(p.name);
  const [description, setDescription] = useState(p.description ?? "");
  const [basedOn, setBasedOn] = useState(p.basedOn ?? "");
  const update = useUpdatePreset(p.id);
  return (
    <>
      <Dialog open onOpenChange={(open) => !open && onClose()}>
        <DialogContent data-testid="preset-details-dialog">
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              update.mutate({ name: name.trim(), description: description.trim(), basedOn: basedOn.trim() }, { onSuccess: onClose });
            }}
          >
            <DialogHeader>
              <DialogTitle>{t("preset.editDetails")}</DialogTitle>
              <DialogDescription>{t("preset.detailsHint")}</DialogDescription>
            </DialogHeader>
            <Field id="details-name" label={t("create.name")} error={update.error ? message(update.error) : undefined}>
              <Input id="details-name" maxLength={LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} data-testid="details-name" />
            </Field>
            <Field id="details-description" label={tc("optionalLabel", { label: t("create.description") })}>
              <Input id="details-description" maxLength={LIMITS.text} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field id="details-based-on" label={tc("optionalLabel", { label: t("create.basedOn") })} hint={t("create.basedOnHint")}>
              <Input id="details-based-on" maxLength={LIMITS.name} value={basedOn} onChange={(e) => setBasedOn(e.target.value)} />
            </Field>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" type="button" />}>{t("create.cancel")}</DialogClose>
              <Button type="submit" disabled={!name.trim()} loading={update.isPending} reason={!name.trim() && tc("nameNeeded")} reasonClassName="flex-row-reverse" data-testid="details-save">
                {t("preset.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * The document in its editor (FE-022 rule sets, FE-023 classifications, FE-024 dictionaries; the
 * advanced kinds as JSON). The first change starts a draft; "Discard draft" goes back to the latest
 * version.
 */
function EditTab({ preset: p, editable, hosts }: { preset: Preset; editable: boolean; hosts: Hosts }) {
  const t = useTranslations("library");
  const relativeTime = useRelativeTime();
  const params = useSearchParams();
  const draft = useDraft<unknown>(p);
  // review D-27: a draft submitted for approval is read-only until it is approved or sent back
  const submitted = !!p.draft?.submittedAt;
  const canEdit = editable && !submitted;
  const [previewResult, setPreviewResult] = useState<PreviewResult | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const { org } = useOrg();
  const [screen, setScreen] = useState(0);
  // Guided mode (F10 §2, P24): the setup wizard's step for this kind, one topic at a time.
  const canGuide = editable && (p.kind === "rule_set" || p.kind === "classification");
  const guided = canGuide && params.get("mode") === "guided";
  const setGuided = (on: boolean) => router.replace(on ? `${pathname}?mode=guided` : pathname, { scroll: false });
  const preview = p.kind === "rule_set" || p.kind === "classification" || p.kind === "dictionary";
  return (
    <PreviewResultContext.Provider value={previewResult}>
      {/* P64: Download and Upload as secondary actions in the top bar, Publish the primary; the draft's notices in the notices row. */}
      <Into host={hosts.actions}>{!guided && <TemplateTools preset={p} draft={draft} editable={canEdit} />}</Into>
      <Into host={hosts.primary}>{p.draft && canEdit && (p.permissions?.publish || p.permissions?.submit) && <PublishDialog preset={p} draft={draft} />}</Into>
      <Into host={hosts.notices}>
        {submitted && <SubmittedDraft preset={p} editable={editable} />}
        {p.draft && <DraftBehind preset={p} editable={canEdit} draft={draft} />}
        {p.kind === "rule_set" && <ParentBehind preset={p} editable={canEdit} draft={draft} />}
      </Into>
      <div className="flex flex-col gap-3" data-testid="preset-edit">
        {/* The view's toolbar: the draft's state as one strip (plan §5.2: "Draft · saved · 2 problems · Publish version 4"),
            and the guided view (a way of looking, not an action). The problems themselves stay listed above the editor. */}
        <div className="flex min-h-control flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-muted-foreground" data-testid="draft-strip">
            {p.draft ? (
              <>
                <span className="text-foreground">{t("edit.draftSaved", { when: p.draft.updatedAt ? relativeTime(p.draft.updatedAt) : "" })}</span>
                {" · "}
                <span className={draft.problems.length ? "text-error" : undefined} data-testid="preset-draft">
                  {draft.problems.length ? t("preset.problems", { n: draft.problems.length }) : t("preset.noProblems")}
                </span>
                {" · "}
                {p.latestPublishedVersion ? t("edit.draftOver", { next: (p.latestPublishedVersion.number ?? 0) + 1, n: p.latestPublishedVersion.number ?? 0 }) : t("edit.draftFirst")}
              </>
            ) : p.layer === "system"
                ? t("edit.system")
                : editable
                  ? t("edit.noDraft", { n: p.latestPublishedVersion?.number ?? 0 })
                  : t("edit.readOnly")}
          </p>
          {canGuide && (
            <Button variant="outline" onClick={() => setGuided(!guided)} data-testid={guided ? "full-editor" : "guided-mode"}>
              {t(guided ? "guided.full" : "guided.open")}
            </Button>
          )}
        </div>
        <div className={preview ? "grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(320px,30%)]" : "flex flex-col"}>
          {guided && p.kind === "rule_set" ? (
            <MeasureStep preset={p} draft={draft} orgSlug={org.slug} screenIndex={screen} onScreen={setScreen} onDone={() => setGuided(false)} />
          ) : guided ? (
            <div className="flex flex-col gap-3" data-testid="guided-items">
              <p className="max-w-prose text-muted-foreground">{t("guided.itemsIntro")}</p>
              <PresetEditor preset={p} draft={draft} editable={canEdit} />
            </div>
          ) : (
            <PresetEditor preset={p} draft={draft} editable={canEdit} question={params.get("question")} />
          )}
          {preview && <PreviewPanel preset={p} saves={draft.saves} onResult={setPreviewResult} />}
        </div>
      </div>
    </PreviewResultContext.Provider>
  );
}

/**
 * Review D-27: the draft is submitted for approval. Another owner, admin or library editor approves it (which publishes
 * it) or sends it back with a comment; its submitter withdraws it.
 */
function SubmittedDraft({ preset: p, editable }: { preset: Preset; editable: boolean }) {
  const t = useTranslations("library.approval");
  const format = useFormatter();
  const message = useErrorMessage();
  const review = useReviewPreset(p.id);
  const me = useMe().data?.user.id;
  const [comment, setComment] = useState("");
  const own = p.draft?.submittedBy?.id === me;
  return (
    <div className={noticeRowClass("info")} role="status" data-testid="draft-submitted">
      <p>
        {t("submitted", { name: p.draft?.submittedBy?.name ?? "", when: p.draft?.submittedAt ? format.dateTime(new Date(p.draft.submittedAt), { dateStyle: "medium", timeStyle: "short" }) : "" })}
        {p.draft?.changeNote && <span className="text-muted-foreground"> {t("note", { note: p.draft.changeNote })}</span>}
      </p>
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          {p.permissions?.approve && (
            <Button onClick={() => review.mutate({ approve: true })} disabled={review.isPending} loading={review.isPending && review.variables?.approve === true} data-testid="preset-approve">
              {t("approve", { n: (p.latestPublishedVersion?.number ?? 0) + 1 })}
            </Button>
          )}
          {!own && <Input className="max-w-sm" maxLength={LIMITS.text} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t("comment")} aria-label={t("comment")} data-testid="preset-return-comment" />}
          <Button variant="outline" onClick={() => review.mutate({ approve: false, ...(comment.trim() ? { comment: comment.trim() } : {}) })} disabled={review.isPending} loading={review.isPending && review.variables?.approve === false} data-testid="preset-return">
            {own ? t("withdraw") : t("sendBack")}
          </Button>
        </div>
      )}
      {review.error ? <p role="alert" className="text-error">{message(review.error)}</p> : null}
    </div>
  );
}

/**
 * Review A-43: a version was published after the draft started (a promoted name answer). A dictionary's
 * publish takes that version's changes; other kinds (and conflicting entries) need a choice first.
 */
function DraftBehind({ preset: p, editable, draft }: { preset: Preset; editable: boolean; draft: Pick<ReturnType<typeof useDraft>, "flush" | "reload"> }) {
  const t = useTranslations("library");
  const rebase = useRebaseDraft(p.id);
  const latest = p.latestPublishedVersion;
  const base = p.draft?.baseVersionId;
  if (!latest || !base || base === latest.id) return null;
  const n = latest.number ?? 0;
  const dictionary = p.kind === "dictionary";
  const run = async (keep: "mine" | "theirs") => {
    await draft.flush();
    await rebase.mutateAsync({ keep });
    await draft.reload();
    toast(t("edit.rebased", { n }));
  };
  return (
    <div className={noticeRowClass("warning")} role="status" data-testid="draft-behind">
      <p>
        {t("edit.behind", { n, base: p.draft?.baseNumber ?? 0 })} {t(dictionary ? "edit.behindDictionary" : "edit.behindOther", { n })}
      </p>
      {/* Review E-36: a dictionary is rebased entry by entry, each conflict chosen on its own. */}
      {editable && dictionary && <DictionaryRebase preset={p} draft={draft} />}
      {editable && !dictionary && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void run("mine")} disabled={rebase.isPending} loading={rebase.isPending && rebase.variables?.keep === "mine"} data-testid="draft-keep-mine">
            {t("edit.keepMine", { n })}
          </Button>
          <ConfirmDialog
            trigger={<Button variant="outline" disabled={rebase.isPending} data-testid="draft-take-theirs">{t("edit.takeTheirs", { n })}</Button>}
            title={t("edit.takeTheirsTitle", { n })}
            body={t("edit.takeTheirsBody", { n })}
            confirm={t("edit.takeTheirs", { n })}
            testId="draft-take-theirs-confirm"
            onConfirm={() => run("theirs")}
          />
        </div>
      )}
    </div>
  );
}
