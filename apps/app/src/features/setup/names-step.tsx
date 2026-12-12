"use client";

import { useContext, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import type { DictField, Dictionary } from "@ifc-boq/types";
import type { Schemas } from "@ifc-boq/api";
import { api } from "@/api/client";
import { keys } from "@/api/keys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { assignNames, MATERIAL_FIELDS, type Row } from "@/features/library/dictionary/names";
import { PreviewResultContext } from "@/features/library/preview/preview-context";
import type { Draft } from "@/features/library/shared/use-draft";
import { useOrg } from "@/features/orgs/org-context";
import { termPath } from "@/features/questions/model";
import { LoadingText } from "@/components/loading";

type Name = Schemas["PreviewName"];

/** A preview name as a row of "Names in the model", so the dictionary editor's writing rules apply (`assignNames`). */
export function rowOf(n: Name): Row {
  const group = MATERIAL_FIELDS.includes(n.field as DictField) ? "materials" : "types";
  return { key: `${group}|${n.raw}|`, group, raw: n.raw, fields: [n.field as DictField], uses: [], term: null, count: n.occurrences, classes: [], worthAsking: true };
}

/**
 * Step 3 "Names" (F16 §3, review C-36): only the names that change a line on the preview model, as the preview
 * run asks them (`PreviewResult.names`: read by a rule, feeding a line), most lines first. Each answer goes into
 * the company-dictionary draft; the preview runs again and the name leaves the list. "Skip" leaves the rest as
 * questions on the first BoQ.
 */
export function NamesStep({ draft, hasModel, href, onNext }: { draft: Draft<unknown>; hasModel: boolean; href: string; onNext: () => void }) {
  const t = useTranslations("setup.names");
  const locale = useLocale();
  const { org } = useOrg();
  const listId = useId();
  const preview = useContext(PreviewResultContext);
  const terms = useQuery({
    queryKey: keys.terms(org.id, undefined),
    staleTime: 5 * 60_000,
    queryFn: async () => (await api.GET("/orgs/{orgId}/terms", { params: { path: { orgId: org.id } } })).data!,
  });
  const byId = useMemo(() => new Map((terms.data ?? []).map((x) => [x.id, x])), [terms.data]);
  const doc = draft.doc as Dictionary;
  // Answered here and waiting for the next preview: not offered again meanwhile.
  const [answered, setAnswered] = useState<string[]>([]);
  const names = (preview?.names ?? []).filter((n) => !answered.includes(`${n.field}|${n.raw}`));
  const taught = doc.entries.length;
  const answer = (n: Name, term: string) => {
    draft.setDoc(assignNames(doc, [rowOf(n)], term));
    setAnswered((a) => [...a, `${n.field}|${n.raw}`]);
  };

  return (
    <div className="flex flex-col gap-4" data-testid="setup-names">
      <div className="flex flex-col gap-1">
        <h3 className="text-title">{t("title")}</h3>
        <p className="prose-text text-muted-foreground">{hasModel ? t("worthIntro") : t("noModel")}</p>
      </div>
      {hasModel && !preview && <LoadingText>{t("loading")}</LoadingText>}
      {hasModel && preview && names.length === 0 && (
        <p className="rounded-[var(--radius)] border border-border p-3" data-testid="setup-names-none">
          {taught ? t("allTaught", { n: taught }) : t("noneWorth")}
        </p>
      )}
      {names.length > 0 && (
        <ul className="flex flex-col divide-y divide-border border-y border-border" data-testid="setup-names-list">
          {names.map((n) => (
            <NameRow key={`${n.field}|${n.raw}`} name={n} listId={listId} label={(id) => termPath(id, byId, locale).at(-1) ?? id} onAnswer={(term) => answer(n, term)} />
          ))}
        </ul>
      )}
      <datalist id={listId}>
        {(terms.data ?? []).map((x) => (
          <option key={x.id} value={x.id}>
            {termPath(x.id, byId, locale).join(" › ")}
          </option>
        ))}
      </datalist>
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button onClick={onNext} data-testid="setup-next">
          {names.length ? t("skip") : t("next")}
        </Button>
        <Button variant="outline" render={<Link href={href} />} nativeButton={false} data-testid="setup-open-library">
          {t("open")}
        </Button>
      </div>
    </div>
  );
}

function NameRow({ name: n, listId, label, onAnswer }: { name: Name; listId: string; label: (id: string) => string; onAnswer: (term: string) => void }) {
  const t = useTranslations("setup.names");
  const [other, setOther] = useState("");
  return (
    <li className="flex flex-col gap-2 py-3" data-testid="setup-name" data-raw={n.raw}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-mono">{n.raw}</span>
        <span className="text-muted-foreground">{t(`fields.${n.field === "type_name" ? "type" : n.field === "space_name" ? "space" : "material"}`)}</span>
        <span className="text-muted-foreground">{t("feeds", { lines: n.lines, elements: n.occurrences })}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(n.candidates ?? []).map((id) => (
          <Button key={id} variant="outline" size="sm" onClick={() => onAnswer(id)} data-testid="setup-name-candidate" data-term={id}>
            {label(id)}
          </Button>
        ))}
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (other.trim()) onAnswer(other.trim());
          }}
        >
          <Input list={listId} className="w-56" value={other} onChange={(e) => setOther(e.target.value)} placeholder={t("otherTerm")} aria-label={t("otherTermFor", { name: n.raw })} />
          <Button type="submit" variant="ghost" size="sm" disabled={!other.trim()}>
            {t("assign")}
          </Button>
        </form>
      </div>
    </li>
  );
}
