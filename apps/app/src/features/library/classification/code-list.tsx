"use client";

/**
 * The Code list tab (the PoC's `CodesTab` and `AboutList`): the codes as a tree, edited in place,
 * with "About this list" and the spreadsheet import. Big lists (Uniclass has thousands of codes)
 * are filtered and shown a page at a time, so only one page of rows is ever in the DOM. Under each
 * code, its item text (F10 §13, item-text-box.tsx); the insert buttons show for one box at a time.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { CodeList } from "@ifc-boq/types";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Panel } from "@/components/ui/panel";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { put, removeAt, replaceAt } from "../shared/doc";
import { Check, Field, LazyText, Section, Select, StringList, Text, inputClass, matches } from "../shared/fields";
import { CodeImport } from "./code-import";
import { Fold } from "./fold";
import { ItemTextBox } from "./item-text-box";
import type { PreviewLine } from "./item-text";
import { newCode, pageOf, PAGE_SIZE, renameCode, treeOrder } from "./model";
import { NavLink } from "./nav";
import { UNIT_CHOICES } from "@/i18n/unit-choices";
import { useUnit } from "@/i18n/units";

export function CodesTab({ list, onChange, usage, onRenameId, samples, itemLabel, focusCode }: {
  list: CodeList;
  onChange: (cl: CodeList) => void;
  usage: Record<string, string[]>;
  onRenameId: (id: string) => void;
  /** The first line of the latest preview that gets each code; null without a preview. */
  samples?: Map<string, PreviewLine> | null;
  /** A BoQ item's label, by its id. */
  itemLabel: (id: string) => string;
  /** A code a link asked for (`?code=`, DEC-418): its page opens with its item text box focused. */
  focusCode?: string;
}) {
  const t = useTranslations("classificationEditor.codes");
  const unitLabel = useUnit();
  const [q, setQ] = useState("");
  const [page, setPage] = useState(() => {
    const at = focusCode ? treeOrder(list.codes, list.separator).findIndex(({ c }) => c.code === focusCode) : -1;
    return at > 0 ? Math.floor(at / PAGE_SIZE) : 0;
  });
  const codes = list.codes;
  const sep = list.separator;
  const [importing, setImporting] = useState(codes.length === 0);
  /** The code (index) whose item text box shows its insert buttons. */
  const [active, setActive] = useState<number | null>(null);
  /** Plan §5.5: item texts shown under each code, or one row per code. */
  const [showTexts, setShowTexts] = useState(true);
  const [withoutText, setWithoutText] = useState(false);
  const setCodes = (c: CodeList["codes"]) => onChange({ ...list, codes: c });

  const ordered = useMemo(() => treeOrder(codes, sep), [codes, sep]);
  const shown = useMemo(
    () => ordered.filter(({ c }) => (!q || matches(q, c.code, c.title)) && (!withoutText || !c.description?.trim())),
    [ordered, q, withoutText],
  );
  const { rows, current, pages, from } = pageOf(shown, page);

  // `?code=`: the page opens on the code (see `page` above); put the cursor in its item text, once.
  const focused = useRef(false);
  useEffect(() => {
    if (!focusCode || focused.current || importing) return;
    focused.current = true;
    const box = document.querySelector<HTMLTextAreaElement>(`[data-testid="item-text"][data-code="${CSS.escape(focusCode)}"]`);
    box?.scrollIntoView({ block: "center" });
    box?.focus();
  }, [focusCode, importing]);

  /** Add a code and turn to the page that shows it. */
  const add = (parent?: string) => {
    const next = [...codes, newCode(codes, sep, parent, t("newTitle"))];
    const at = treeOrder(next, sep).findIndex((r) => r.i === next.length - 1);
    setQ("");
    setPage(Math.floor(at / PAGE_SIZE));
    setCodes(next);
  };

  if (importing)
    return (
      <CodeImport
        list={list}
        onImport={(cl) => {
          onChange(cl);
          setImporting(false);
          setPage(0);
        }}
        onCancel={() => setImporting(false)}
      />
    );

  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-prose text-muted-foreground">{t("hint", { hasSep: sep ? "yes" : "no", sep: sep ?? "" })}</p>
      <AboutList list={list} onChange={onChange} onRenameId={onRenameId} />
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          className={cn(inputClass, "w-64 flex-1")}
          placeholder={t("filter")}
          aria-label={t("filter")}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(0);
          }}
          data-testid="code-filter"
        />
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={showTexts} onChange={(e) => setShowTexts(e.target.checked)} data-testid="code-show-texts" />
          {t("showTexts")}
        </label>
        <label className="inline-flex items-center gap-2">
          <input
            type="checkbox"
            checked={withoutText}
            onChange={(e) => {
              setWithoutText(e.target.checked);
              setPage(0);
            }}
            data-testid="code-without-text"
          />
          {t("withoutText")}
        </label>
        <Button type="button" variant="outline" onClick={() => add()} data-testid="code-add-top">
          {t("addTop")}
        </Button>
        <Button type="button" variant="outline" onClick={() => setImporting(true)} data-testid="code-import">
          {t("import")}
        </Button>
      </div>
      {/* P64: the codes are a table in a flush panel; each code's item text is the row under it */}
      <Panel flush>
        <Table data-testid="code-table">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-[35%] px-3">{t("headCode")}</TableHead>
              <TableHead>{t("headTitle")}</TableHead>
              <TableHead className="w-24">{t("headUnit")}</TableHead>
              <TableHead className="w-[20%]">{t("headUsage")}</TableHead>
              <TableHead className="w-28 pr-3">
                <span className="sr-only">{t("headActions")}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ c, i, depth }) => {
              const line = samples?.get(c.code);
              return (
                <Fragment key={i}>
                  <TableRow className={cn(showTexts && "border-b-0", "align-top hover:bg-transparent", depth === 0 && "font-semibold text-foreground-strong")} data-testid="code-row" data-code={c.code}>
                    <TableCell className="px-3 pb-0.5 align-top">
                      <div style={{ paddingLeft: depth * 18 }}>
                        <LazyText mono value={c.code} aria-label={t("codeLabel")} onCommit={(v) => v.trim() && setCodes(renameCode(codes, i, v.trim()))} />
                      </div>
                    </TableCell>
                    <TableCell className="pb-0.5 align-top whitespace-normal">
                      <LazyText value={c.title} aria-label={t("titleLabel", { code: c.code })} onCommit={(v) => setCodes(replaceAt(codes, i, { ...c, title: v }))} />
                    </TableCell>
                    <TableCell className="pb-0.5 align-top font-normal">
                      {/* the unit a client's item states (review E-21); the engine's line keeps its rule's unit */}
                      <Select value={c.unit} options={UNIT_CHOICES} labels={unitLabel} empty={t("noUnit")} aria-label={t("unitLabel", { code: c.code })}
                        onChange={(v) => setCodes(replaceAt(codes, i, put(c, "unit", v)))} data-testid="code-unit" />
                    </TableCell>
                    <TableCell className="pb-0.5 align-top font-normal break-words whitespace-normal">
                      <span className="flex min-h-control items-center">{usage[c.code]?.join(t("comma")) ?? <span className="text-muted-foreground">—</span>}</span>
                    </TableCell>
                    <TableCell className="pr-3 pb-0.5 align-top font-normal">
                      <span className="flex items-center gap-1">
                        <Button type="button" variant="ghost" onClick={() => add(c.code)}>
                          <Plus data-icon="inline-start" />
                          {t("addChild")}
                        </Button>
                        <IconButton label={t("delete", { code: c.code })} icon={<X />} onClick={() => setCodes(removeAt(codes, i))} />
                      </span>
                    </TableCell>
                  </TableRow>
                  {showTexts && <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={5} className="px-3 pt-0.5 pb-2 whitespace-normal">
                      <div style={{ paddingLeft: depth * 18 }}>
                        <ItemTextBox
                          code={c.code}
                          value={c.description}
                          onCommit={(v) => setCodes(replaceAt(codes, i, put(c, "description", v)))}
                          active={active === i}
                          onActivate={() => setActive(i)}
                          sample={line && { line, item: itemLabel(line.ruleId) }}
                        />
                      </div>
                    </TableCell>
                  </TableRow>}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
        {shown.length === 0 && <p className="px-3 py-2 text-muted-foreground">{!codes.length ? t("empty") : withoutText && !q ? t("allHaveText") : t("noMatch")}</p>}
      </Panel>
      {shown.length > PAGE_SIZE && (
        <div className="flex items-center gap-3" data-testid="code-pages">
          <NavLink onClick={() => setPage(current - 1)} aria-disabled={current === 0} data-testid="code-page-prev">
            {t("prev")}
          </NavLink>
          <span className="text-muted-foreground tabular-nums">{t("pageOf", { from, to: from + rows.length - 1, total: shown.length })}</span>
          <NavLink onClick={() => setPage(current + 1)} aria-disabled={current >= pages - 1} data-testid="code-page-next">
            {t("next")}
          </NavLink>
        </div>
      )}
    </div>
  );
}

const KINDS = ["official", "company", "client", "other"] as const satisfies readonly CodeList["kind"][];
const ORDERS = ["code", "list"] as const satisfies readonly NonNullable<CodeList["order"]>[];

/** Name, publisher, levels, licence: folded, as they are set once. */
function AboutList({ list: cl, onChange: setCl, onRenameId }: { list: CodeList; onChange: (cl: CodeList) => void; onRenameId: (id: string) => void }) {
  const t = useTranslations("classificationEditor.about");
  const lic = cl.licence;
  const summary = [
    t(`kinds.${cl.kind}`),
    cl.publisher,
    cl.version,
    cl.levels?.length ? t("summaryLevels", { levels: cl.levels.join(" › ") }) : "",
    lic ? t("summaryLicence", { name: lic.name }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <Fold summary={t("title")} extra={summary} data-testid="about-list">
        <Section title={t("theList")}>
          <Field label={t("name")}>
            <Text value={cl.name} onChange={(v) => setCl({ ...cl, name: v ?? "" })} optional={false} />
          </Field>
          <Field label={t("kind")}>
            <Select value={cl.kind} options={KINDS} labels={(k) => t(`kindOptions.${k}`)} onChange={(v) => setCl({ ...cl, kind: v ?? "company" })} />
          </Field>
          <Field label={t("publisher")}>
            <Text value={cl.publisher} onChange={(v) => setCl(put(cl, "publisher", v))} />
          </Field>
          <Field label={t("version")}>
            <Text value={cl.version} onChange={(v) => setCl(put(cl, "version", v))} />
          </Field>
          <Field label={t("language")}>
            <Text value={cl.locale} onChange={(v) => setCl(put(cl, "locale", v))} placeholder={t("languagePlaceholder")} />
          </Field>
          <Field label={t("order")} hint={t("orderHint")}>
            <Select value={cl.order ?? "code"} options={ORDERS} labels={(o) => t(`orderOptions.${o}`)} onChange={(v) => setCl(put(cl, "order", v === "list" ? "list" : undefined))} data-testid="code-list-order" />
          </Field>
          <Field label={t("separator")} hint={t("separatorHint")}>
            <Text mono value={cl.separator} onChange={(v) => setCl(put(cl, "separator", v))} placeholder={t("none")} />
          </Field>
          <Field label={t("levels")} group hint={t("levelsHint")}>
            <StringList values={cl.levels} onChange={(v) => setCl(put(cl, "levels", v))} placeholder={t("levelsPlaceholder")} />
          </Field>
          <Field label={t("id")} hint={t("idHint")}>
            <Text mono value={cl.id} onChange={(v) => onRenameId(v ?? "")} optional={false} />
          </Field>
        </Section>
        <Section title={t("licence")} hint={t("licenceHint")}>
          {lic ? (
            <>
              <Field label={t("licenceName")}>
                <Text value={lic.name} onChange={(v) => setCl({ ...cl, licence: { ...lic, name: v ?? "" } })} optional={false} />
              </Field>
              <Field label={t("url")}>
                <Text value={lic.url} onChange={(v) => setCl({ ...cl, licence: put(lic, "url", v) })} />
              </Field>
              <Field label={t("attribution")}>
                <Text value={lic.attribution} onChange={(v) => setCl({ ...cl, licence: put(lic, "attribution", v) })} />
              </Field>
              <Field label={t("passingOn")} group>
                <Check checked={lic.redistributable} onChange={(v) => setCl({ ...cl, licence: { ...lic, redistributable: v } })} label={t("redistributable")} />
              </Field>
            </>
          ) : (
            <Field label={t("licenceName")} group>
              <Button type="button" variant="outline" className="self-start" onClick={() => setCl({ ...cl, licence: { name: t("internal"), redistributable: false } })}>
                <Plus data-icon="inline-start" />
                {t("addLicence")}
              </Button>
            </Field>
          )}
        </Section>
    </Fold>
  );
}
