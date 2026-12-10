"use client";

import { Breadcrumb } from "@/components/ui/breadcrumb";
import { usePageTitle } from "@/lib/page-title";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useArchivePreset, useUnarchivePreset, useDiscardDraft, usePreset, useRebaseDraft, useReviewPreset, useUpdatePreset, type Preset, type PreviewResult } from "@/api/hooks/library";
import { useMe } from "@/api/hooks/me";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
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
 * S20 (FE-021 frame): the preset's header (name, layer, based on, latest version, draft, actions) and
 * its tabs: Edit (the draft; the editors of FE-022…FE-024 go here), Versions (history, view, compare,
 * restore as draft) and Where used.
 */
export function PresetPage({ presetId }: { presetId: string }) {
  const t = useTranslations("library");
  const { org, can } = useOrg();
  const preset = usePreset(presetId);
  // Review C-47: "ACME cost codes · Library · Firm · boqlet", and where it sits.
  usePageTitle(3, preset.data?.name, t("home.title"), org.name);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tabParam = params.get("tab");
  const tab: Tab = (TABS as readonly string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "edit";
  const setTab = (next: Tab) => {
    const q = new URLSearchParams();
    if (next !== "edit") q.set("tab", next);
    router.replace(`${pathname}${q.size ? `?${q}` : ""}`, { scroll: false });
  };

  if (preset.isError) {
    return (
      <InlineError error={preset.error} onRetry={() => preset.refetch()} />
    );
  }
  if (!preset.data) return <LoadingLines />;
  const p = preset.data;
  const editable = p.permissions?.edit === true;
  return (
    <div className="flex flex-col gap-6" data-testid="preset-page" data-preset={p.id}>
      <Breadcrumb items={[{ label: t("home.title"), href: `/${org.slug}/library` }, { label: t(`kinds.${p.kind}`), href: `/${org.slug}/library?kind=${p.kind}` }, { label: p.name }]} />
      <PresetHeader preset={p} canCopy={can("editLibrary")} orgId={org.id} orgSlug={org.slug} />
      <nav aria-label={t("preset.tabs")} className="flex gap-6 border-b border-border">
        {TABS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            aria-current={k === tab ? "page" : undefined}
            data-testid={`preset-tab-${k}`}
            className={tabClass(k === tab)}
          >
            {t(`preset.tab.${k}`)}
            {k === "usage" && <span className="ml-1 tabular-nums">{p.usedByCount ?? 0}</span>}
          </button>
        ))}
      </nav>
      {tab === "edit" && <EditTab preset={p} editable={editable} />}
      {tab === "versions" && <PresetVersions preset={p} editable={editable} />}
      {tab === "usage" && <PresetUsage preset={p} />}
    </div>
  );
}

function PresetHeader({ preset: p, canCopy, orgId, orgSlug }: { preset: Preset; canCopy: boolean; orgId: string; orgSlug: string }) {
  const t = useTranslations("library");
  const relativeTime = useRelativeTime();
  const router = useRouter();
  const editable = p.permissions?.edit === true;
  const update = useUpdatePreset(p.id);
  const archive = useArchivePreset(p.id);
  const unarchive = useUnarchivePreset(p.id);
  const back = p.projectId ? `/${orgSlug}/projects/${p.projectId}/library?kind=${p.kind}` : `/${orgSlug}/library?kind=${p.kind}`;
  const copyFrom = p.latestPublishedVersion?.id ?? p.draft?.id;
  return (
    <div className="flex flex-col gap-3">
      <Link href={back} className="text-muted-foreground hover:underline">
        {t(p.projectId ? "preset.backToProject" : "preset.backToLibrary")}
      </Link>
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-title" data-testid="preset-name">
          {p.name}
        </h1>
        <Tag>{t(`kindsOne.${p.kind}`)}</Tag>
        <Tag data-testid="preset-layer">{t(`layers.${p.layer}`)}</Tag>
        {p.starred && <HintMark hint={t("preset.starredHint")}><Tag>{t("preset.starred")}</Tag></HintMark>}
        {p.defaultForNewProjects && <HintMark hint={t("preset.defaultHint")}><Tag data-testid="preset-default">{t("preset.default")}</Tag></HintMark>}
        {p.archived && <Tag data-testid="preset-archived">{t("preset.archived")}</Tag>}
      </div>
      {p.description && <p>{p.description}</p>}
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
        {p.basedOn && (
          <div className="flex gap-1">
            <dt>{t("preset.basedOn")}</dt>
            <dd className="text-foreground">{p.basedOn}</dd>
          </div>
        )}
        <div className="flex gap-1">
          <dt>{t("preset.latest")}</dt>
          <dd className="text-foreground tabular-nums" data-testid="preset-latest">
            {p.latestPublishedVersion ? t("preset.versionN", { n: p.latestPublishedVersion.number ?? 0 }) : t("preset.unpublished")}
          </dd>
        </div>
        {p.draft && (
          <div className="flex gap-1">
            <dt>{t("preset.draft")}</dt>
            <dd className="text-foreground" data-testid="preset-draft">
              {p.draft.problemCount ? t("preset.problems", { n: p.draft.problemCount }) : t("preset.noProblems")}
            </dd>
          </div>
        )}
        {p.layer !== "system" && p.updatedAt && (
          <div className="flex gap-1">
            <dt>{t("preset.lastEdit")}</dt>
            <dd className="tabular-nums">{p.updatedBy ? t("preset.editedBy", { name: p.updatedBy.name, when: relativeTime(p.updatedAt) }) : relativeTime(p.updatedAt)}</dd>
          </div>
        )}
      </dl>
      {p.archived && (
        <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-border bg-muted px-3 py-2" role="status">
          <span className="flex-1">{t("preset.archivedNote")}</span>
          {/* Review D-35: archiving is not the end of a preset. */}
          {p.permissions?.unarchive && (
            <Button
              variant="outline"
              disabled={unarchive.isPending}
              // `mutate`, not an awaited `mutateAsync`: a refusal (402 at the plan's company-preset limit, QA BUG-044,
              // which opens the limit dialog) must not leave a rejected promise nothing catches.
              onClick={() => unarchive.mutate(undefined, { onSuccess: () => toast(t("preset.unarchivedToast", { name: p.name })) })}
              data-testid="preset-unarchive"
            >
              {t("preset.unarchive")}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {editable && <DetailsDialog preset={p} />}
        {editable && p.layer === "org" && (
          <Button variant="outline" onClick={() => update.mutate({ starred: !p.starred })} disabled={update.isPending} data-testid="preset-star">
            {t(p.starred ? "preset.unstar" : "preset.star")}
          </Button>
        )}
        {editable && p.layer === "org" && DEFAULT_KINDS.includes(p.kind) && (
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
        {canCopy && copyFrom && <CloneDialog preset={p} orgId={orgId} orgSlug={orgSlug} />}
        {editable && (
          <ConfirmDialog
            trigger={<Button variant="outline" data-testid="preset-archive">{t("preset.archive")}</Button>}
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
        )}
      </div>
    </div>
  );
}

/** Name, description and "based on" (free text, BR-53). */
function DetailsDialog({ preset: p }: { preset: Preset }) {
  const t = useTranslations("library");
  const tc = useTranslations("common");
  const message = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(p.name);
  const [description, setDescription] = useState(p.description ?? "");
  const [basedOn, setBasedOn] = useState(p.basedOn ?? "");
  const update = useUpdatePreset(p.id);
  return (
    <>
      <Button
        variant="outline"
        onClick={() => {
          setName(p.name);
          setDescription(p.description ?? "");
          setBasedOn(p.basedOn ?? "");
          update.reset();
          setOpen(true);
        }}
        data-testid="preset-details"
      >
        {t("preset.editDetails")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent data-testid="preset-details-dialog">
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim()) return;
              update.mutate({ name: name.trim(), description: description.trim(), basedOn: basedOn.trim() }, { onSuccess: () => setOpen(false) });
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
              <Button type="submit" disabled={!name.trim() || update.isPending} reason={!name.trim() && tc("nameNeeded")} reasonClassName="flex-row-reverse" data-testid="details-save">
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
function EditTab({ preset: p, editable }: { preset: Preset; editable: boolean }) {
  const t = useTranslations("library");
  const relativeTime = useRelativeTime();
  const params = useSearchParams();
  const discard = useDiscardDraft(p.id);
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
  return (
    <PreviewResultContext.Provider value={previewResult}>
      <div className="flex flex-col gap-4" data-testid="preset-edit">
      <div className="flex flex-wrap items-center gap-2">
        {canGuide && (
          <Button variant="outline" onClick={() => setGuided(!guided)} data-testid={guided ? "full-editor" : "guided-mode"}>
            {t(guided ? "guided.full" : "guided.open")}
          </Button>
        )}
        {!guided && <TemplateTools preset={p} draft={draft} editable={canEdit} />}
      </div>
      {submitted && <SubmittedDraft preset={p} editable={editable} />}
      {p.draft && <DraftBehind preset={p} editable={canEdit} draft={draft} />}
      {p.kind === "rule_set" && <ParentBehind preset={p} editable={canEdit} draft={draft} />}
      {p.draft ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex-1">
            {t("edit.draftSaved", { when: p.draft.updatedAt ? relativeTime(p.draft.updatedAt) : "" })}
            {p.latestPublishedVersion && ` ${t("edit.draftOver", { n: p.latestPublishedVersion.number ?? 0 })}`}
          </p>
          {editable && (
            <ConfirmDialog
              trigger={<Button variant="outline" data-testid="discard-draft">{t("edit.discard")}</Button>}
              title={t("edit.discardTitle")}
              body={t(p.latestPublishedVersion ? "edit.discardBody" : "edit.discardBodyNoVersion")}
              confirm={t("edit.discard")}
              testId="discard-draft-confirm"
              destructive
              onConfirm={() => discard.mutateAsync()}
            />
          )}
          {canEdit && (p.permissions?.publish || p.permissions?.submit) && <PublishDialog preset={p} draft={draft} />}
        </div>
      ) : (
        <p className="text-muted-foreground">{p.layer === "system" ? t("edit.system") : editable ? t("edit.noDraft", { n: p.latestPublishedVersion?.number ?? 0 }) : t("edit.readOnly")}</p>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(320px,2fr)]">
        {guided && p.kind === "rule_set" ? (
          <MeasureStep preset={p} draft={draft} orgSlug={org.slug} screenIndex={screen} onScreen={setScreen} onDone={() => setGuided(false)} />
        ) : guided ? (
          <div className="flex flex-col gap-3" data-testid="guided-items">
            <p className="text-muted-foreground">{t("guided.itemsIntro")}</p>
            <PresetEditor preset={p} draft={draft} editable={canEdit} />
          </div>
        ) : (
          <PresetEditor preset={p} draft={draft} editable={canEdit} question={params.get("question")} />
        )}
        {(p.kind === "rule_set" || p.kind === "classification" || p.kind === "dictionary") && <PreviewPanel preset={p} saves={draft.saves} onResult={setPreviewResult} />}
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
    <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-border bg-muted px-3 py-2" role="status" data-testid="draft-submitted">
      <p>
        {t("submitted", { name: p.draft?.submittedBy?.name ?? "", when: p.draft?.submittedAt ? format.dateTime(new Date(p.draft.submittedAt), { dateStyle: "medium", timeStyle: "short" }) : "" })}
        {p.draft?.changeNote && <span className="text-muted-foreground"> {t("note", { note: p.draft.changeNote })}</span>}
      </p>
      {editable && (
        <div className="flex flex-wrap items-center gap-2">
          {p.permissions?.approve && (
            <Button onClick={() => review.mutate({ approve: true })} disabled={review.isPending} data-testid="preset-approve">
              {t("approve", { n: (p.latestPublishedVersion?.number ?? 0) + 1 })}
            </Button>
          )}
          {!own && <Input className="max-w-sm" maxLength={LIMITS.text} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t("comment")} aria-label={t("comment")} data-testid="preset-return-comment" />}
          <Button variant="outline" onClick={() => review.mutate({ approve: false, ...(comment.trim() ? { comment: comment.trim() } : {}) })} disabled={review.isPending} data-testid="preset-return">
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
    <div className="flex flex-col gap-2 rounded-[var(--radius)] border border-border bg-muted px-3 py-2" role="status" data-testid="draft-behind">
      <p>
        {t("edit.behind", { n, base: p.draft?.baseNumber ?? 0 })} {t(dictionary ? "edit.behindDictionary" : "edit.behindOther", { n })}
      </p>
      {/* Review E-36: a dictionary is rebased entry by entry, each conflict chosen on its own. */}
      {editable && dictionary && <DictionaryRebase preset={p} draft={draft} />}
      {editable && !dictionary && (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void run("mine")} disabled={rebase.isPending} data-testid="draft-keep-mine">
            {t("edit.keepMine")}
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
