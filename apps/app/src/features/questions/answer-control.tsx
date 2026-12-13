"use client";

import { useId, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Answer, AnswerType, Term } from "@/api/hooks/decisions";
import { NativeSelect } from "@/components/native-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { searchTerms, termLabel, termPath } from "./model";
import { SearchPicker, type PickItem } from "./search-picker";
import { useBoqFormat } from "@/i18n/boq-format";
import { useNumberProblem } from "@/i18n/use-number-problem";
import { LIMITS } from "@/lib/limits";

/** What the pickers choose from; a list that isn't known falls back to typing the id. */
export interface AnswerContext {
  terms: readonly Term[];
  /** The run's rule-set items (for `unmatched`). */
  rules?: readonly { id: string; label: string }[];
  /** Codes by system (for `unclassified`, `classification_conflict`). */
  codes?: ReadonlyMap<string, readonly { code: string; title: string }[]>;
}

/** A choice's option in words (plan F9): what it chooses, and what it does to the lines. */
export type DescribeOption = (option: { value: string; label: string }, index: number) => { label: string; result?: string };

/**
 * One answer control per `AnswerType` (F05 table): a term picker, a number with its unit or "flag
 * the line", a rule picker or "exclude", a code picker, a choice with the recommended option
 * marked. `onChange(value, commit)`: `commit` is true when the person finished choosing (a pick,
 * an option, Enter or "Use" on a number), so a row can save at once and a bulk bar can wait.
 */
export function AnswerControl({
  type,
  value,
  onChange,
  context,
  disabled,
  label,
  testId,
  describe,
}: {
  type: AnswerType;
  value: Answer | undefined;
  onChange: (value: Answer, commit: boolean) => void;
  context: AnswerContext;
  disabled?: boolean;
  /** Accessible name: what is being answered. */
  label: string;
  testId?: string;
  /** A choice's options in the question's words, each with its result; else the engine's labels. */
  describe?: DescribeOption;
}) {
  const t = useTranslations("questions.answer");
  switch (type.kind) {
    case "term":
      return <TermPicker category={type.category} terms={context.terms} value={typeof value === "string" ? value : undefined} onPick={(v) => onChange(v, true)} disabled={disabled} label={label} testId={testId} />;
    case "number":
      return <NumberAnswer unit={type.unit} value={value} onChange={onChange} disabled={disabled} label={label} testId={testId} />;
    case "choice":
      return <ChoiceAnswer options={type.options} value={typeof value === "string" ? value : undefined} onChange={onChange} disabled={disabled} label={label} testId={testId} describe={describe} />;
    case "rule": {
      const items: PickItem[] = [{ value: "exclude", label: t("exclude") }, ...(context.rules ?? []).map((r) => ({ value: r.id, label: r.label, hint: r.id }))];
      return <ListAnswer items={items} known={!!context.rules} value={value} onChange={onChange} disabled={disabled} label={label} placeholder={t("pickRule")} testId={testId} />;
    }
    case "code": {
      const codes = context.codes?.get(type.system);
      const items: PickItem[] = (codes ?? []).map((c) => ({ value: c.code, label: c.code, hint: c.title }));
      return <ListAnswer items={items} known={!!codes} value={value} onChange={onChange} disabled={disabled} label={label} placeholder={t("pickCode")} testId={testId} />;
    }
  }
}

function TermPicker({ category, terms, value, onPick, disabled, label, testId }: { category?: string; terms: readonly Term[]; value: string | undefined; onPick: (v: string) => void; disabled?: boolean; label: string; testId?: string }) {
  const t = useTranslations("questions.answer");
  const locale = useLocale();
  const byId = useMemo(() => new Map(terms.map((x) => [x.id, x])), [terms]);
  const toItem = (term: Term): PickItem => {
    const path = termPath(term.id, byId, locale);
    return { value: term.id, label: termLabel(term, locale), ...(path.length > 1 ? { hint: path.slice(0, -1).join(" › ") } : {}) };
  };
  const inCategory = useMemo(() => terms.filter((x) => !category || x.category === category), [terms, category]);
  const items = useMemo(() => {
    const list = inCategory.map(toItem);
    // A decision whose term no longer exists still shows its id; one outside the category ("Not relevant") its label.
    const known = byId.get(value ?? "");
    if (value && !inCategory.some((x) => x.id === value)) list.unshift(known ? toItem(known) : { value, label: value });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCategory, value, byId, locale]);
  return (
    <SearchPicker
      items={items}
      value={value}
      onPick={onPick}
      search={(q) => searchTerms(inCategory, q, undefined, 50).map(toItem)}
      label={label}
      placeholder={t("pickTerm")}
      empty={t("noTerms")}
      disabled={disabled}
      data-testid={testId}
    />
  );
}

function NumberAnswer({ unit, value, onChange, disabled, label, testId }: { unit?: string; value: Answer | undefined; onChange: (v: Answer, commit: boolean) => void; disabled?: boolean; label: string; testId?: string }) {
  const t = useTranslations("questions.answer");
  const units = useTranslations("units");
  // Typed and read in the firm's number format, as a quantity is (BUG-002): never a thousands mark as a decimal mark.
  const boqFormat = useBoqFormat();
  const numberProblem = useNumberProblem();
  const problemId = useId();
  const [text, setText] = useState(typeof value === "number" ? boqFormat.plain(value) : "");
  const read = text.trim() === "" ? undefined : boqFormat.parse(text);
  const parsed = read ?? NaN;
  const valid = read !== undefined && read >= 0;
  const problem = text.trim() === "" || valid ? undefined : numberProblem(read === undefined ? "format" : "negative", text);
  const unitLabel = unit ? (units.has(unit) ? units(unit) : unit) : "";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex items-center gap-1">
        <Input
          inputMode="decimal"
          aria-label={label}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? problemId : undefined}
          className="w-28 text-right tabular-nums"
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && valid) onChange(parsed, true);
          }}
          data-testid={testId}
        />
        {unitLabel && <span className="text-muted-foreground">{unitLabel}</span>}
        <Button variant="outline" disabled={disabled || !valid} onClick={() => onChange(parsed, true)}>
          {t("use")}
        </Button>
      </div>
      <Button variant="ghost" disabled={disabled} onClick={() => onChange("flag", true)} aria-pressed={value === "flag"}>
        {t("flag")}
      </Button>
      {problem && (
        <p id={problemId} role="alert" className="basis-full text-error" data-testid="number-answer-problem">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * A choice, with the suggested option preselected. A click on an option answers with it, also on the one already
 * checked (Q60, TF-173). From the keyboard (QA BUG-052): Space or Enter on the checked option accepts it, which the
 * browser alone doesn't do (no change, and in Chromium no click, on a radio that is already checked); an arrow key
 * moves the choice without answering (`commit` false), and the option moved to becomes the answer with Space or Enter,
 * or when focus leaves the group on another option than the one it started from.
 */
function ChoiceAnswer({ options, value, onChange, disabled, label, testId, describe }: { options: { value: string; label: string; recommended?: boolean }[]; value: string | undefined; onChange: (v: Answer, commit: boolean) => void; disabled?: boolean; label: string; testId?: string; describe?: DescribeOption }) {
  const t = useTranslations("questions.answer");
  const name = useId();
  /** An arrow key is down: the change that follows is a move, not an answer. */
  const arrow = useRef(false);
  /** The choice the arrow keys started from, while the move isn't answered yet. */
  const movedFrom = useRef<{ value: string | undefined } | null>(null);
  /** Space or Enter has answered: the click a browser makes of the same key press is not a second answer. */
  const keyed = useRef(false);
  const commit = (v: string) => {
    movedFrom.current = null;
    onChange(v, true);
  };
  const described = options.map((o, i) => describe?.(o, i) ?? { label: o.label });
  // options that say their result stand one under another
  const stacked = described.some((d) => d.result);
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex gap-x-4 gap-y-1", stacked ? "flex-col" : "flex-wrap")}
      data-testid={testId}
      onPointerDownCapture={() => {
        arrow.current = false;
        keyed.current = false;
      }}
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        const from = movedFrom.current;
        movedFrom.current = null;
        if (from && value !== undefined && value !== from.value) onChange(value, true);
      }}
    >
      {options.map((o, i) => (
        <label key={o.value} className={cn("flex min-h-6 gap-1.5", stacked ? "items-start" : "items-center", disabled ? "opacity-60" : "cursor-pointer")}>
          <input
            type="radio"
            name={name}
            value={o.value}
            checked={value === o.value}
            disabled={disabled}
            onChange={() => {
              if (!arrow.current) return commit(o.value);
              movedFrom.current ??= { value };
              onChange(o.value, false);
            }}
            // A click on the option already checked (the preselected suggestion) accepts it: no change event fires (Q60, TF-173).
            onClick={() => {
              if (keyed.current) keyed.current = false;
              else if (value === o.value) commit(o.value);
            }}
            onKeyDown={(e) => {
              keyed.current = false;
              arrow.current = e.key.startsWith("Arrow");
              if ((e.key === " " || e.key === "Enter") && value === o.value) {
                e.preventDefault();
                keyed.current = true;
                commit(o.value);
              }
            }}
            onKeyUp={() => {
              arrow.current = false;
            }}
            className={stacked ? "mt-1" : undefined}
          />
          <span className="flex min-w-0 flex-col">
            <span>
              {described[i]!.label}
              {o.recommended && <span className="label-caps ml-1.5 text-muted-foreground">{t("recommended")}</span>}
            </span>
            {described[i]!.result && (
              <span className="text-muted-foreground" data-testid="answer-option-result">
                {described[i]!.result}
              </span>
            )}
          </span>
        </label>
      ))}
    </div>
  );
}

/** A picker over a known list, or a plain text field when the list isn't available (e.g. outside a run). */
function ListAnswer({ items, known, value, onChange, disabled, label, placeholder, testId }: { items: PickItem[]; known: boolean; value: Answer | undefined; onChange: (v: Answer, commit: boolean) => void; disabled?: boolean; label: string; placeholder: string; testId?: string }) {
  const t = useTranslations("questions.answer");
  const [text, setText] = useState(typeof value === "string" ? value : "");
  if (known && items.length <= 12) {
    return (
      <NativeSelect aria-label={label} value={typeof value === "string" ? value : ""} disabled={disabled} onChange={(e) => e.target.value && onChange(e.target.value, true)} data-testid={testId}>
        <option value="">{placeholder}</option>
        {items.map((i) => (
          <option key={i.value} value={i.value}>
            {i.hint && i.hint !== i.value ? `${i.label} — ${i.hint}` : i.label}
          </option>
        ))}
      </NativeSelect>
    );
  }
  if (known) return <SearchPicker items={items} value={typeof value === "string" ? value : undefined} onPick={(v) => onChange(v, true)} label={label} placeholder={placeholder} empty={t("nothingFound")} disabled={disabled} data-testid={testId} />;
  return (
    <div className="flex items-center gap-1">
      <Input aria-label={label} className="w-48" maxLength={LIMITS.text} value={text} disabled={disabled} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && text.trim() && onChange(text.trim(), true)} data-testid={testId} />
      <Button variant="outline" disabled={disabled || !text.trim()} onClick={() => onChange(text.trim(), true)}>
        {t("use")}
      </Button>
    </div>
  );
}
