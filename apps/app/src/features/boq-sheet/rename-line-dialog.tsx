"use client";

import { useGuide } from "@/features/guide/use-guide";
import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { Dictionary, DictionaryEntry, ItemRule, RuleSet, Term } from "@ifc-boq/types";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { useGenerate, usePresets, useUpdateInputs, type Boq } from "@/api/hooks/boqs";
import { usePreset, type Preset } from "@/api/hooks/library";
import type { LineDetail } from "@/api/hooks/sheet";
import { useErrorMessage } from "@/components/errors/use-error-message";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { entryFor, withoutExact } from "@/features/library/dictionary/names";
import { libraryHref } from "@/features/library/links";
import { slug, uniqueId } from "@/features/library/shared/doc";
import { useOrg } from "@/features/orgs/org-context";
import { LIMITS } from "@/lib/limits";
import { kindMeaning, meaningFirst, mergedLineKey, storeySuffix, type TextOrigin } from "./line-origin";
import { ruleItem, ruleLabel, type RunPresets } from "./run-presets";

type Scope = "here" | "type" | "item";
type Outcome = "published" | "submitted" | "drafted";

/** The IFC classes a BoQ item selects by, when it says them plainly (`match: {ifcClass}`): the name rule applies to those only. */
function classesOf(item: ItemRule | undefined): string[] {
  const match = item?.match as { ifcClass?: string | string[] } | undefined;
  const c = match?.ifcClass;
  return typeof c === "string" ? [c] : Array.isArray(c) ? c : [];
}

const sameLabel = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * "Rename…" from the line detail (ease-of-use plan §5.3, DEC-415), in three scopes, each saying what it affects:
 * only this BoQ (the line's description edit), every BoQ for this type (a name rule in the firm's Names and the BoQ item's
 * line text printing that meaning: drafts published, or submitted with Library approval on), every line of the item
 * number (its item text in the item list).
 */
export function RenameLineDialog({
  line,
  shownText,
  origin,
  codeSystem,
  presets,
  boq,
  onRenameHere,
  onClose,
}: {
  line: LineDetail;
  shownText: string;
  origin: TextOrigin;
  codeSystem: string | null;
  presets: RunPresets;
  boq?: Boq;
  /** The description edit (only in this BoQ); absent where the line can't be edited. */
  onRenameHere?: (text: string) => string | undefined;
  onClose: () => void;
}) {
  const t = useTranslations("boqs.detail.rename");
  const message = useErrorMessage();
  const client = useQueryClient();
  const { org, can } = useOrg();
  const [name, setName] = useState(shownText);
  const [scope, setScope] = useState<Scope>(onRenameHere ? "here" : "type");
  const [merge, setMerge] = useState(false);
  const [useHere, setUseHere] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [problem, setProblem] = useState<string | undefined>();
  // The first-run checklist's "Make a line read your way" (DEC-419).
  const { markSeen } = useGuide();
  const [done, setDone] = useState<{ outcome: Outcome; usedHere: boolean } | null>(null);

  const all = usePresets(org.id);
  const ruleSetPreset = usePreset(presets.ruleSet?.presetId ?? "");
  const revision = boq?.currentRevision;
  const updateInputs = useUpdateInputs(revision?.id ?? "", boq?.id ?? "");
  const generate = useGenerate(revision?.id ?? "", boq?.id ?? "");
  const canEditBoq = !!boq && boq.status !== "confirmed" && revision?.status !== "issued" && revision?.permissions.editBoqs === true;

  // --- Every BoQ: this type
  const rawType = typeof line.keys.type_name === "string" && line.keys.type_name.trim() ? line.keys.type_name : null;
  const item = ruleItem(presets, line.ruleId);
  const itemLabel = ruleLabel(presets, line.ruleId);
  const template = typeof item?.description === "string" ? item.description : null;
  const written = template === null ? null : meaningFirst(template);
  // The firm's Names: the company dictionary this BoQ uses, else the firm's default one (or its only one).
  const ownDicts = (all.data ?? []).filter((p) => p.kind === "dictionary" && p.layer === "org" && !p.archived);
  const usedDict = presets.dictionaries.find((d) => d.doc.layer === "company");
  const namesPreset: Preset | undefined = usedDict ? (all.data ?? []).find((p) => p.id === usedDict.presetId) : (ownDicts.find((p) => p.defaultForNewProjects) ?? (ownDicts.length === 1 ? ownDicts[0] : undefined));
  const rsLayer = ruleSetPreset.data?.layer;
  const knownTerms = new Map<string, Term>(presets.dictionaries.flatMap((d) => (d.doc.terms ?? []).map((term) => [term.id, term] as const)));
  const existingMeaning = [...knownTerms.values()].find((x) => x.category === "element_type" && sameLabel(x.label, name));
  // "Merge them into one line" only when another type already has this meaning.
  const shared =
    !!existingMeaning &&
    presets.dictionaries.some((d) => d.doc.entries.some((e) => e.term === existingMeaning.id && !("exact" in e.match && (Array.isArray(e.match.exact) ? e.match.exact : [e.match.exact]).includes(rawType ?? ""))));
  const typeWhy =
    origin !== "rule"
      ? "notRuleText"
      : !rawType
        ? "noType"
        : written === null
          ? "cantWrite"
          : !can("editLibrary") || ((rsLayer === "org" || rsLayer === "project") && ruleSetPreset.data?.permissions?.edit !== true) || (namesPreset && namesPreset.permissions?.edit === false)
            ? "notEditor"
            : !namesPreset && all.data
              ? "noNames"
              : undefined;
  const typeReason = typeWhy ? t(`why.${typeWhy}`, { origin, item: itemLabel }) : undefined;
  // The firm's Names and the rule set's owner are still loading: nothing to say yet, nothing to save.
  const typeLoading = !typeWhy && (!namesPreset || !ruleSetPreset.data || !presets.ruleSet);
  const preview = `${name.trim()}${storeySuffix(line.description, line.location?.storey)}`;
  const builtIn = rsLayer === "system";

  // --- Every line of this item number
  const code = codeSystem ? line.codes[codeSystem] : undefined;
  const list = codeSystem ? presets.classifications.get(codeSystem) : undefined;
  const itemReason = !codeSystem || !list ? t("why.noList") : !code ? t("why.noCode") : undefined;
  const itemHref = code && list ? libraryHref(org.slug, "classification", list.presetId, { code: code.code }) : null;

  const hereReason = onRenameHere ? undefined : t("why.notEditable");
  const reason = scope === "here" ? hereReason : scope === "type" ? typeReason : itemReason;
  const empty = scope !== "item" && !name.trim();
  const waiting = scope === "type" && typeLoading;

  /** Changes a preset's draft (its latest version, or the draft under way) and publishes or submits it; a draft someone had started is only added to. */
  const editPreset = async (presetId: string, change: (doc: unknown, flattened: unknown) => unknown, ours: boolean): Promise<{ outcome: Outcome | "unchanged"; versionId?: string }> => {
    const preset = (await api.GET("/presets/{presetId}", { params: { path: { presetId } } })).data!;
    const from = preset.draft?.id ?? preset.latestPublishedVersion?.id;
    const version = (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: from! } } })).data!;
    const next = change(version.doc, (version as { flattened?: unknown }).flattened);
    if (next === null) return { outcome: "unchanged", versionId: preset.draft ? undefined : preset.latestPublishedVersion?.id };
    await api.PUT("/presets/{presetId}/draft", { params: { path: { presetId }, ...(preset.draft?.etag ? { header: { "If-Match": preset.draft.etag } } : {}) }, body: { doc: next } });
    if (preset.draft && !ours) return { outcome: "drafted" };
    const changeNote = t("changeNote", { type: rawType ?? "", name: name.trim() });
    if (preset.permissions?.publish !== true && preset.permissions?.submit === true) {
      await api.POST("/presets/{presetId}/submit", { params: { path: { presetId } }, body: { changeNote } });
      return { outcome: "submitted" };
    }
    const published = (await api.POST("/presets/{presetId}/publish", { params: { path: { presetId } }, body: { changeNote } })).data!;
    return { outcome: "published", versionId: published.id };
  };

  const renameNames = (raw: unknown): Dictionary | null => {
    const doc = raw as Dictionary;
    const terms = doc.terms ?? [];
    const own = terms.find((x) => x.category === "element_type" && sameLabel(x.label, name));
    let termId = own?.id ?? existingMeaning?.id;
    let nextTerms = terms;
    if (!termId) {
      const all = new Map([...knownTerms, ...terms.map((x) => [x.id, x] as const)]);
      const broader = kindMeaning(classesOf(item)[0], all);
      const base = slug(name).replace(/-/g, "_");
      termId = uniqueId(broader ? `${broader}.${base}` : base, all.keys());
      nextTerms = [...terms, { id: termId, category: "element_type", label: name.trim(), ...(broader ? { broader } : {}) }];
    }
    const kept: DictionaryEntry[] = withoutExact(doc, rawType!, ["type_name"]);
    const entry = entryFor({ ...doc, entries: kept }, ["type_name"], { exact: rawType! }, termId, classesOf(item));
    return { ...doc, terms: nextTerms, entries: [...kept, entry] };
  };

  const rewriteItem = (raw: unknown, flattened: unknown): RuleSet | null => {
    const doc = raw as RuleSet;
    const items = doc.items ?? [];
    const at = items.findIndex((i) => i.id === line.ruleId);
    const base = at >= 0 ? items[at]! : (((flattened as RuleSet | undefined)?.items ?? []).find((i) => i.id === line.ruleId) ?? item);
    if (!base || typeof base.description !== "string") throw new Error(t("why.cantWrite", { item: itemLabel }));
    const description = meaningFirst(base.description);
    if (description === null) throw new Error(t("why.cantWrite", { item: itemLabel }));
    const lineKey = merge ? mergedLineKey((base.lineKey ?? []) as string[]) : base.lineKey;
    if (description === base.description && JSON.stringify(lineKey) === JSON.stringify(base.lineKey)) return null;
    const next = { ...base, description, ...(lineKey ? { lineKey } : {}) } as ItemRule;
    return { ...doc, items: at >= 0 ? items.map((i, n) => (n === at ? next : i)) : [...items, next] };
  };

  /** The firm's measuring rules this change goes into: the org's own the BoQ uses, else the firm's built on the built-in one (created when there is none). */
  const firmRuleSet = async (): Promise<{ presetId: string; ours: boolean }> => {
    const rs = presets.ruleSet!;
    if (!builtIn) return { presetId: rs.presetId, ours: false };
    const candidates = (all.data ?? []).filter((p) => p.kind === "rule_set" && p.layer === "org" && !p.archived);
    for (const p of candidates) {
      const v = p.draft?.id ?? p.latestPublishedVersion?.id;
      if (!v) continue;
      const doc = (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: v } } })).data!.doc as { extends?: string };
      if (doc.extends && doc.extends === rs.doc.id) return { presetId: p.id, ours: false };
    }
    const created = (await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind: "rule_set", name: t("firmRules", { org: org.name }), start: { mode: "patch", fromVersionId: rs.versionId } } })).data!;
    return { presetId: created.id, ours: true };
  };

  const saveEveryBoq = async () => {
    const names = await editPreset(namesPreset!.id, renameNames, false);
    const target = await firmRuleSet();
    // Once per item: a line text already in this form is left as it is (only the name rule is added).
    const rules = await editPreset(target.presetId, rewriteItem, target.ours);
    const outcomes = [names.outcome, rules.outcome];
    const outcome: Outcome = outcomes.includes("drafted") ? "drafted" : outcomes.includes("submitted") ? "submitted" : "published";
    let usedHere = false;
    if (outcome === "published" && useHere && canEditBoq && revision) {
      const dictionaryVersionIds = [...revision.inputs.dictionaryVersionIds];
      if (names.versionId) {
        const old = revision.presetInputs?.find((p) => p.presetId === namesPreset!.id)?.versionId;
        const at = old ? dictionaryVersionIds.indexOf(old) : -1;
        if (at >= 0) dictionaryVersionIds[at] = names.versionId;
        else if (!dictionaryVersionIds.includes(names.versionId)) dictionaryVersionIds.push(names.versionId);
      }
      await updateInputs.mutateAsync({ dictionaryVersionIds, ...(rules.versionId ? { ruleSetVersionId: rules.versionId } : {}) });
      usedHere = true;
    }
    await client.invalidateQueries({ queryKey: ["presets"] });
    if (boq) await client.invalidateQueries({ queryKey: keys.boq(boq.id) });
    setDone({ outcome, usedHere });
  };

  const save = async () => {
    setError(null);
    setProblem(undefined);
    if (scope === "here") {
      const refused = onRenameHere?.(name);
      if (refused) setProblem(refused);
      else {
        markSeen("done.lineEdit");
        onClose();
      }
      return;
    }
    setBusy(true);
    try {
      await saveEveryBoq();
      markSeen("done.lineEdit");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  const option = (value: Scope, title: string, hint: React.ReactNode, why: string | undefined) => (
    <label className="flex gap-2" data-testid={`rename-scope-${value}`} data-disabled={why ? "true" : undefined}>
      <input type="radio" name="rename-scope" className="mt-1" checked={scope === value} onChange={() => setScope(value)} />
      <span className="flex flex-col gap-1">
        <span className="font-medium">{title}</span>
        <span className="text-muted-foreground">{hint}</span>
        {why && scope === value && (
          <span className="text-muted-foreground" data-testid="rename-reason">
            {why}
          </span>
        )}
      </span>
    </label>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="rename-dialog">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("current", { text: shownText })}</DialogDescription>
        </DialogHeader>
        {done ? (
          <div className="flex flex-col gap-4" role="status" data-testid="rename-done" data-outcome={done.outcome}>
            <p>{t(`done.${done.outcome}`)}</p>
            {done.outcome === "published" && !done.usedHere && <p className="text-muted-foreground">{t("useNewVersions")}</p>}
            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                {t("close")}
              </Button>
              {done.outcome === "published" && done.usedHere && canEditBoq && (
                <Button
                  onClick={() => generate.mutate(undefined, { onSuccess: onClose })}
                  loading={generate.isPending}
                  data-testid="rename-generate"
                >
                  {t("generate")}
                </Button>
              )}
            </DialogFooter>
            {generate.error ? (
              <p role="alert" className="text-error">
                {message(generate.error)}
              </p>
            ) : null}
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason && !empty && !waiting) void save();
            }}
          >
            {scope !== "item" && (
              <label className="flex flex-col gap-1">
                <span className="label-caps text-muted-foreground">{t("newName")}</span>
                <Input autoFocus value={name} maxLength={scope === "type" ? 200 : LIMITS.lineText} onChange={(e) => setName(e.target.value)} data-testid="rename-input" />
                {problem && (
                  <span role="alert" className="text-error">
                    {problem}
                  </span>
                )}
              </label>
            )}
            <fieldset className="flex flex-col gap-3">
              <legend className="label-caps mb-1 text-muted-foreground">{t("scope")}</legend>
              {option("here", t("here"), t("hereHint"), hereReason)}
              {option(
                "type",
                t("everyType"),
                rawType ? t("everyTypeHint", { type: rawType, name: name.trim() || "…", item: itemLabel }) : t("everyTypeHintNoType"),
                typeReason,
              )}
              {option("item", t("everyItem"), code && list ? t("everyItemHint", { code: code.code, list: list.doc.codeList?.name ?? "" }) : t("everyItemHintNone"), itemReason)}
            </fieldset>
            {scope === "type" && !typeReason && !typeLoading && (
              <div className="flex flex-col gap-2 border-l-2 border-border pl-3" data-testid="rename-type-details">
                <p data-testid="rename-preview">{t("preview", { text: preview })}</p>
                <p className="text-muted-foreground">{t("others", { item: itemLabel })}</p>
                {builtIn && <p className="text-muted-foreground">{t("builtOn", { rules: ruleSetPreset.data?.name ?? "" })}</p>}
                {shared && (
                  <label className="flex gap-2">
                    <input type="checkbox" className="mt-1" checked={merge} onChange={(e) => setMerge(e.target.checked)} data-testid="rename-merge" />
                    <span className="flex flex-col">
                      <span>{t("merge")}</span>
                      <span className="text-muted-foreground">{t("mergeHint", { name: name.trim() })}</span>
                    </span>
                  </label>
                )}
                {canEditBoq && (
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={useHere} onChange={(e) => setUseHere(e.target.checked)} data-testid="rename-use-here" />
                    {t("useHere")}
                  </label>
                )}
              </div>
            )}
            {scope === "type" && typeWhy === "noNames" && (
              <Link href={`/${org.slug}/setup`} className="text-link hover:underline" data-testid="rename-setup">
                {t("setupNames")}
              </Link>
            )}
            {error ? (
              <p role="alert" className="text-error">
                {message(error)}
              </p>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>
                {t("cancel")}
              </Button>
              {scope === "item" ? (
                itemHref ? (
                  <Button render={<Link href={itemHref} />} nativeButton={false} data-testid="rename-open-item">
                    {t("openItemText")}
                  </Button>
                ) : (
                  <Button type="button" disabled reason={itemReason} reasonClassName="flex-row-reverse">
                    {t("openItemText")}
                  </Button>
                )
              ) : (
                <Button type="submit" disabled={!!reason || empty || waiting} loading={busy} reason={reason ?? (empty ? t("why.empty") : undefined)} reasonClassName="flex-row-reverse" data-testid="rename-save">
                  {t("save")}
                </Button>
              )}
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
