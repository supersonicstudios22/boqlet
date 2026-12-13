"use client";

import { useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { Boq } from "@/api/hooks/boqs";
import type { LineDetail } from "@/api/hooks/sheet";
import { libraryHref } from "@/features/library/links";
import { SearchPicker } from "@/features/questions/search-picker";
import { useOrg } from "@/features/orgs/org-context";
import { useUnit } from "@/i18n/units";
import type { CodeLists, SheetLine } from "./edits";
import type { LineActions } from "./line-edits";
import { templateFields, textOrigin } from "./line-origin";
import { ruleItem, ruleLabel, type RunPresets } from "./run-presets";
import { RenameLineDialog } from "./rename-line-dialog";
import { UnitCellPicker } from "./unit-picker";

/** The name fields a line text's description says it reads ("with the model's family and type name"). */
const SAID = ["family_name", "type_name", "material", "element_type", "space_type", "name", "space_name", "storey", "thickness"];

/**
 * "Where this line comes from" (ease-of-use plan §5.3, DEC-418): one row per part of the line (its text, item, unit and
 * quantity), each saying where it is decided, from data the line carries (its BoQ item, its code and that code's source,
 * its edits), with the existing ways to change it: an edit in this BoQ, or a link to the very field in the Library.
 */
export function WhereFrom({
  line,
  sheetLine,
  codeSystem,
  presets,
  systemNames,
  lists,
  boq,
  actions,
  editable,
  shownText,
}: {
  line: LineDetail;
  /** The sheet's line with its current edit (newer than the run's): absent on a line the sheet hasn't loaded. */
  sheetLine?: SheetLine;
  codeSystem: string | null;
  presets: RunPresets;
  systemNames: Map<string, string>;
  lists: CodeLists;
  boq?: Boq;
  actions?: LineActions;
  editable: boolean;
  shownText: string;
}) {
  const t = useTranslations("boqs.detail.origin");
  const tl = useTranslations("library");
  const format = useFormatter();
  const unitLabel = useUnit();
  const { org } = useOrg();
  const [renaming, setRenaming] = useState(false);
  const [moving, setMoving] = useState(false);
  const [unitOpen, setUnitOpen] = useState(false);
  const edited = sheetLine?.edit?.fields ?? (line.overridden?.fields as string[] | undefined) ?? [];
  const origin = textOrigin({ ruleKind: line.ruleKind, codes: line.codes, edit: { fields: edited } }, codeSystem);
  const item = ruleItem(presets, line.ruleId);
  const label = ruleLabel(presets, line.ruleId);
  const rs = presets.ruleSet;
  const rulesHref = (part: "text" | "how" | "what") => (rs && line.ruleKind !== "manual" ? libraryHref(org.slug, "rule_set", rs.presetId, { item: line.ruleId, part }) : null);
  const code = codeSystem ? line.codes[codeSystem] : undefined;
  const list = codeSystem ? presets.classifications.get(codeSystem) : undefined;
  const listName = codeSystem ? (systemNames.get(codeSystem) ?? list?.doc.codeList?.name ?? codeSystem) : "";
  const codeHref = code && list ? libraryHref(org.slug, "classification", list.presetId, { code: code.code }) : null;
  const fieldName = (f: string) => (tl.has(`names.${f}.label`) ? tl(`names.${f}.label`).toLowerCase() : f);
  const template = typeof item?.description === "string" ? item.description : "";
  const fields = templateFields(template).filter((f) => SAID.includes(f));
  const canCommit = editable && !!actions?.commitCell && !!sheetLine && !sheetLine.pending;
  const commit = (column: "description" | "item" | "unit", value: string) => (sheetLine && actions?.commitCell ? actions.commitCell(sheetLine, column, value) : undefined);

  // The rule that gave the code, by its words: its note, or the BoQ item it is for (never its id).
  const mapRule = code?.mapRuleId ? list?.doc.map?.rules?.find((r) => r.id === code.mapRuleId) : undefined;
  const forItem = (mapRule?.match as { ruleId?: string | string[] } | undefined)?.ruleId;
  const codeSource = edited.includes("codes")
    ? t("itemSource", { source: "edited", rule: "" })
    : code?.source === "map" && mapRule?.note
      ? t("itemSource", { source: "mapRule", rule: mapRule.note })
      : code?.source === "map" && typeof forItem === "string"
        ? t("itemSource", { source: "mapRow", rule: ruleLabel(presets, forItem) })
        : code?.source === "map" && code.mapRuleId
          ? t("itemSource", { source: "mapCondition", rule: "" })
          : t("itemSource", { source: code?.source ?? "other", rule: "" });
  const codeItems = codeSystem ? [...(lists.get(codeSystem)?.values() ?? [])].map((c) => ({ value: c.code, label: c.code, hint: c.title })) : [];

  const quantitySource = edited.includes("quantity") ? "edited" : line.source;

  return (
    <section className="flex flex-col gap-2 border-y border-border py-3" aria-labelledby="where-from-title" data-testid="where-from">
      <h4 id="where-from-title" className="label-caps text-muted-foreground">
        {t("title")}
      </h4>
      <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-2">
        <dt className="text-muted-foreground">{t("text")}</dt>
        <dd className="flex flex-col gap-1" data-testid="where-text" data-origin={origin}>
          <span>
            {origin === "edited"
              ? t("textEdited", { engine: sheetLine?.edit?.engine.description ?? line.overridden?.engineDescription ?? line.description })
              : origin === "itemText"
                ? t("textItem", { code: code?.code ?? "", list: listName })
                : origin === "manual"
                  ? t("textManual")
                  : t("textRule", { item: label, fields: fields.length ? format.list(fields.map(fieldName), { type: "conjunction" }) : "none" })}
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {origin !== "manual" && (
              <button type="button" className="text-link hover:underline" onClick={() => setRenaming(true)} data-testid="where-rename">
                {t("rename")}
              </button>
            )}
            {origin === "manual" && editable && sheetLine?.manual && actions && (
              <button type="button" className="text-link hover:underline" onClick={() => actions.editManual(sheetLine)} data-testid="where-edit-manual">
                {t("editManual")}
              </button>
            )}
            {origin === "itemText" && codeHref && (
              <Link href={codeHref} className="text-link hover:underline" data-testid="where-item-text">
                {t("changeItemText")}
              </Link>
            )}
            {origin === "rule" && rulesHref("text") && (
              <Link href={rulesHref("text")!} className="text-link hover:underline" data-testid="where-line-text">
                {t("changeLineText")}
              </Link>
            )}
          </span>
        </dd>

        {codeSystem && (
          <>
            <dt className="text-muted-foreground">{t("item")}</dt>
            <dd className="flex flex-col gap-1" data-testid="where-item">
              <span>{code ? t("itemLine", { code: code.code, title: code.title, source: codeSource }) : t("noItem", { list: listName })}</span>
              <span className="flex flex-wrap gap-x-3 gap-y-1">
                {canCommit && !moving && (
                  <button type="button" className="text-link hover:underline" onClick={() => setMoving(true)} data-testid="where-move">
                    {t("move")}
                  </button>
                )}
                {codeHref && (
                  <Link href={codeHref} className="text-link hover:underline" data-testid="where-item-every">
                    {t("changeEveryBoq")}
                  </Link>
                )}
              </span>
              {moving && (
                <SearchPicker
                  items={codeItems}
                  value={undefined}
                  autoFocus
                  onPick={(v) => {
                    commit("item", v);
                    setMoving(false);
                  }}
                  onDismiss={() => setMoving(false)}
                  label={t("moveLabel", { list: listName })}
                  empty="—"
                  data-testid="where-move-picker"
                />
              )}
            </dd>
          </>
        )}

        <dt className="text-muted-foreground">{t("unit")}</dt>
        <dd className="flex flex-col gap-1" data-testid="where-unit">
          <span>{edited.includes("unit") ? t("unitEdited", { unit: unitLabel(line.unit) }) : line.ruleKind === "manual" ? t("unitManual", { unit: unitLabel(line.unit) }) : t("unitFrom", { unit: unitLabel(line.unit), item: label })}</span>
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            {canCommit && !unitOpen && (
              <button type="button" className="text-link hover:underline" onClick={() => setUnitOpen(true)} data-testid="where-unit-here">
                {t("changeHere")}
              </button>
            )}
            {rulesHref("how") && (
              <Link href={rulesHref("how")!} className="text-link hover:underline" data-testid="where-unit-rules">
                {t("changeInRules")}
              </Link>
            )}
          </span>
          {unitOpen && (
            <UnitCellPicker
              unitLabel={unitLabel}
              label={t("unit")}
              onCommit={(v) => {
                const refused = commit("unit", v);
                if (!refused) setUnitOpen(false);
                return refused;
              }}
              onCancel={() => setUnitOpen(false)}
              data-testid="where-unit-picker"
            />
          )}
        </dd>

        <dt className="text-muted-foreground">{t("quantity")}</dt>
        <dd className="flex flex-col gap-1" data-testid="where-quantity">
          <span>{t("quantitySource", { source: quantitySource, count: line.trace.elements.length })}</span>
          {editable && sheetLine && actions?.editCell && !sheetLine.pending && (
            <span>
              <button type="button" className="text-link hover:underline" onClick={() => actions.editCell!(sheetLine, "quantity")} data-testid="where-edit-quantity">
                {t("editQuantity")}
              </button>
            </span>
          )}
        </dd>
      </dl>
      {renaming && (
        <RenameLineDialog
          line={line}
          shownText={shownText}
          origin={origin}
          codeSystem={codeSystem}
          presets={presets}
          boq={boq}
          onRenameHere={canCommit ? (text) => commit("description", text) : undefined}
          onClose={() => setRenaming(false)}
        />
      )}
    </section>
  );
}
