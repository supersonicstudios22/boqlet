"use client";

import { useContext, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { RuleSet } from "@ifc-boq/types";
import { usePresetVersion, type Preset } from "@/api/hooks/library";
import { Button } from "@/components/ui/button";
import { CodePicker } from "@/features/library/classification/class-table";
import { CodeImport } from "@/features/library/classification/code-import";
import { emptyRow, lineKinds, readTable, suggest, writeRow, type LineKind } from "@/features/library/classification/model";
import { engineText, type PreviewLine } from "@/features/library/classification/item-text";
import { ItemTextWords } from "@/features/library/classification/item-text-box";
import { CodesContext } from "@/features/library/classification/nav";
import { PreviewResultContext } from "@/features/library/preview/preview-context";
import type { ClassificationDoc } from "@/features/library/shared/doc";
import type { Draft } from "@/features/library/shared/use-draft";
import { LoadingText } from "@/components/loading";

/**
 * The BoQ items a rule set switches on (F16 §2): items, calculated items and by-hand items whose `enabled` is
 * true or unset under its own answers.
 */
export function switchedOn(rs: RuleSet): LineKind[] {
  const params = rs.params ?? {};
  const on = (entry: { enabled?: unknown }) => {
    const en = entry.enabled;
    if (en === undefined || en === true) return true;
    if (en === false) return false;
    if (en && typeof en === "object" && "param" in en) return params[String((en as { param: string }).param)]?.value !== false;
    return true;
  };
  const entries = new Map([...(rs.items ?? []), ...(rs.derived ?? []), ...(rs.manual ?? [])].map((e) => [e.id, e as { enabled?: unknown }]));
  return lineKinds(rs).filter((k) => on(entries.get(k.id) ?? {}));
}

/**
 * Step 2 "Item numbers and texts" (F16 §2, review C-36b): one row per BoQ item the step-1 rule set switches on,
 * those with elements in the preview model first (with their line count), then the rest; a code per row from the
 * classification draft's code list, "Suggest codes" matching each row's label to the codes' titles (the Library's
 * own matcher, `suggest`), and under each chosen code its item text as the preview fills it; until the preview has
 * caught up with a new choice, the chosen code's own text, never another code's (G-043). Each row is one map
 * rule (`match: {ruleId}`); rows without a code stay unclassified (`onUnmapped: "flag"`). Classification only:
 * no quantity depends on it (rule 6). Plan §5.7: with no codes yet, the Library's code import opens here, in place, into
 * the same draft.
 */
export function ItemsStep({ draft, rules, href, onNext }: { draft: Draft<unknown>; rules: Preset; href: string; onNext: () => void }) {
  const t = useTranslations("setup.items");
  const preview = useContext(PreviewResultContext);
  const doc = draft.doc as ClassificationDoc;
  const { codeList, map } = doc;
  const version = usePresetVersion(rules.draft?.id ?? rules.latestPublishedVersion?.id, rules.draft?.etag);
  const rs = version.data ? ((version.data.flattened ?? version.data.doc) as RuleSet | undefined) : undefined;
  const kinds = useMemo(() => (rs && Array.isArray(rs.items) ? switchedOn(rs) : null), [rs]);
  const [suggested, setSuggested] = useState<Record<string, string>>({});
  const [importing, setImporting] = useState(false);
  const listId = useId();
  const codes = useMemo(
    () => ({ titles: new Map(codeList.codes.map((c) => [c.code, c.title])), texts: new Map(codeList.codes.flatMap((c) => (c.description ? [[c.code, c.description] as const] : []))), listId, systemId: codeList.id }),
    [codeList, listId],
  );
  const { rows } = readTable(map);
  // A row's target: a code, the model's own code (`fromSource`, set in the Library), or none.
  const targetOf = (id: string) => rows.get(id)?.code ?? null;
  const codeOf = (id: string) => {
    const target = targetOf(id);
    return typeof target === "string" ? target : undefined;
  };
  const set = (id: string, code: string | undefined) => {
    draft.setDoc({ ...doc, map: writeRow(map, id, { ...(rows.get(id) ?? emptyRow()), code: code ?? null }) });
    setSuggested((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== id)));
  };

  // Lines of the preview per BoQ item, and each item's first line (for its filled item text).
  const lines = useMemo(() => {
    const count = new Map<string, number>();
    const first = new Map<string, PreviewLine>();
    for (const l of preview?.lines ?? []) {
      count.set(l.ruleId, (count.get(l.ruleId) ?? 0) + 1);
      if (!first.has(l.ruleId)) first.set(l.ruleId, l);
    }
    return { count, first };
  }, [preview]);
  const inModel = (kinds ?? []).filter((k) => (lines.count.get(k.id) ?? 0) > 0);
  const others = (kinds ?? []).filter((k) => !(lines.count.get(k.id) ?? 0));
  const coded = (kinds ?? []).filter((k) => targetOf(k.id) !== null).length;

  const runSuggest = () => {
    const out: Record<string, string> = {};
    for (const k of kinds ?? []) {
      if (targetOf(k.id) !== null) continue;
      const s = suggest(`${k.label} ${k.id.replace(/-/g, " ")}`, codeList.codes);
      if (s) out[k.id] = s;
    }
    setSuggested(out);
  };
  const acceptAll = () => {
    let m = map;
    for (const [id, code] of Object.entries(suggested)) m = writeRow(m, id, { ...(rows.get(id) ?? emptyRow()), code });
    draft.setDoc({ ...doc, map: m });
    setSuggested({});
  };

  const row = (k: LineKind) => {
    const code = codeOf(k.id);
    // The preview's text only when its line has this code: while the preview reruns after a new choice, its line still
    // carries the previous code's text (G-043). Until then, the chosen code's own text, filled from that line's values.
    const first = lines.first.get(k.id);
    const text = code && first ? engineText(first, codeList.id, code) : undefined;
    const template = code && !text ? codes.texts.get(code) : undefined;
    return (
      <li key={k.id} className="grid grid-cols-1 gap-2 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" data-testid="setup-item" data-item={k.id}>
        <div className="flex flex-col">
          <span>{k.label}</span>
          <span className="text-muted-foreground">{lines.count.get(k.id) ? t("lines", { n: lines.count.get(k.id)! }) : t("notInModel")}</span>
        </div>
        <div className="flex flex-col gap-1">
          {targetOf(k.id) !== null && !code ? (
            <span className="text-muted-foreground">{t("fromSource")}</span>
          ) : (
            <CodePicker value={code} onChange={(v) => set(k.id, v)} aria-label={t("codeFor", { item: k.label })} />
          )}
          {suggested[k.id] && (
            <Button variant="outline" size="sm" className="self-start" onClick={() => set(k.id, suggested[k.id])} data-testid="setup-item-suggestion">
              {t("useSuggestion", { code: suggested[k.id]!, title: codes.titles.get(suggested[k.id]!) ?? "" })}
            </Button>
          )}
          {text && <p className="text-muted-foreground" data-testid="setup-item-text">{text}</p>}
          {template && (
            <p className="text-muted-foreground" data-testid="setup-item-text-pending">
              <ItemTextWords template={template} line={first} />
            </p>
          )}
        </div>
      </li>
    );
  };

  return (
    <CodesContext.Provider value={codes}>
      <div className="flex flex-col gap-4" data-testid="setup-items">
        <div className="flex flex-col gap-1">
          <h3 className="text-title">{t("title")}</h3>
          <p className="prose-text text-muted-foreground">{codeList.codes.length ? t("tableIntro") : t("cardIntro")}</p>
        </div>
        {importing ? (
          <CodeImport
            list={codeList}
            onImport={(cl) => {
              draft.setDoc({ ...doc, codeList: cl });
              setImporting(false);
            }}
            onCancel={() => setImporting(false)}
          />
        ) : codeList.codes.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius)] border border-border p-3" data-testid="setup-card-current">
            <p className="min-w-0 flex-1">{t("none")}</p>
            <Button variant="outline" onClick={() => setImporting(true)} data-testid="setup-import-items">
              {t("importHere")}
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground tabular-nums">{t("coded", { coded, total: kinds?.length ?? 0 })}</span>
              <Button variant="outline" onClick={runSuggest} disabled={!kinds} data-testid="setup-suggest">
                {t("suggest")}
              </Button>
              {Object.keys(suggested).length > 0 && (
                <Button variant="outline" onClick={acceptAll} data-testid="setup-accept-all">
                  {t("acceptAll", { n: Object.keys(suggested).length })}
                </Button>
              )}
            </div>
            {!kinds && <LoadingText>{t("loading")}</LoadingText>}
            <datalist id={listId}>
              {codeList.codes.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.title}
                </option>
              ))}
            </datalist>
            {inModel.length > 0 && <ul className="flex flex-col divide-y divide-border border-y border-border">{inModel.map(row)}</ul>}
            {others.length > 0 && (
              <details>
                <summary className="cursor-pointer text-muted-foreground">{t("notInModelGroup", { n: others.length })}</summary>
                <ul className="flex flex-col divide-y divide-border">{others.map(row)}</ul>
              </details>
            )}
          </>
        )}
        {!importing && (
          <div className="flex flex-wrap gap-2 border-t border-border pt-4">
            <Button onClick={onNext} data-testid="setup-next">
              {coded ? t("next") : t("later")}
            </Button>
            <Button variant="outline" render={<Link href={href} />} nativeButton={false} data-testid="setup-open-library">
              {t("open")}
            </Button>
          </div>
        )}
      </div>
    </CodesContext.Provider>
  );
}
