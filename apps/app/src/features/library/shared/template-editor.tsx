"use client";

/**
 * The readable editor of a line text or an item text (ease-of-use plan §5.5, DEC-417): the stored template as
 * words and value pills ("Door · Family name (when filled in) · Storey (when “Lines per storey” is yes)"). Typing
 * edits the words; Insert adds a pill; a pill's menu sets "skip when empty" and the text glued before it, or
 * removes it. A blank the parser doesn't understand is a "formula" pill in its readable form. "Show as stored"
 * switches to the stored text in a plain box. Pieces come from `template.ts`; the engine fills the blanks.
 * Strings: `library.fields.template`.
 */
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Param } from "@ifc-boq/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useReadOnly } from "@/components/read-only";
import { linkButton, textareaClass } from "./fields";
import { useStoryWords } from "./story";
import { useVocab } from "./use-vocab";
import { MEASURED_FIELDS, NAME_UNITS } from "./vocab";
import { makePillWords, type PillWords } from "./template-words";
import { canSkipEmpty, insertPill, normalize, parseTemplate, setSkipEmpty, withRaw, writeTemplate, type FormulaPiece, type Piece, type Pill, type PillValue } from "./template";

const MEASURED = new Set<string>([...MEASURED_FIELDS, ...Object.keys(NAME_UNITS)]);

const NO_SLOTS: Record<string, Param> = {};

/** The words of a pill: its value and the conditions it prints under (template-words.ts). */
export function usePillWords(slots: Record<string, Param> = NO_SLOTS, own?: (path: string) => string | undefined): PillWords {
  const t = useTranslations("library.fields.template");
  const vocab = useVocab();
  const { prose } = useStoryWords();
  return useMemo(() => makePillWords({ t, nameLabel: vocab.nameLabel, prose, lex: vocab.lexicon(slots), slots, own }), [t, vocab, prose, slots, own]);
}

/** Text pieces at even places, so there is a place to type before, between and after the pills. */
function alternate(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of normalize(pieces)) {
    const wantText = out.length % 2 === 0;
    if (wantText && p.kind !== "text") out.push({ kind: "text", text: "" });
    out.push(p);
  }
  if (out.length % 2 === 0) out.push({ kind: "text", text: "" });
  return out;
}

export interface TemplateEditorProps {
  value: string;
  onChange: (v: string) => void;
  /** The values Insert offers. */
  inserts?: readonly PillValue[];
  /** Show the Insert row (an item text box shows it only while active). */
  showInserts?: boolean;
  /** Labels of names the caller words itself (an item text's unit and quantity). */
  nameLabel?: (path: string) => string | undefined;
  /** The rule set's questions, for `p.` values and "when … is yes". */
  slots?: Record<string, Param>;
  /** Save on leaving a text part instead of on every key (a long list of boxes). */
  lazy?: boolean;
  placeholder?: string;
  "aria-label": string;
  /** The stored-form box's test id; the words editor's is `${testId}-words`. */
  testId?: string;
  /** More attributes for both boxes (`data-code`). */
  data?: Record<`data-${string}`, string>;
  onFocus?: () => void;
  /** Under the stored-form box: its reading in words. */
  storedExtra?: ReactNode;
  /** Open in the stored form. */
  stored?: boolean;
  /** The text as typed, before a lazy editor saves it. */
  onDraft?: (v: string) => void;
}

export function TemplateEditor(props: TemplateEditorProps) {
  const { value, onChange, inserts = [], showInserts = true, slots, nameLabel, lazy, placeholder, testId, data, onFocus, storedExtra, onDraft } = props;
  const t = useTranslations("library.fields.template");
  const readOnly = useReadOnly();
  const words = usePillWords(slots, nameLabel);
  const [stored, setStored] = useState(!!props.stored);
  const [pieces, setPieces] = useState(() => alternate(parseTemplate(value)));
  const [seen, setSeen] = useState(value);
  const [rawDraft, setRawDraft] = useState(value);
  // A change from elsewhere (the JSON tab, undo, another field) replaces the local pieces.
  if (value !== seen) {
    setSeen(value);
    setRawDraft(value);
    if (writeTemplate(pieces) !== value) setPieces(alternate(parseTemplate(value)));
  }
  const caret = useRef<{ index: number; caret: number } | null>(null);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);

  const commit = (next: Piece[]) => {
    const text = writeTemplate(next);
    setSeen(text);
    setRawDraft(text);
    if (text !== value) onChange(text);
  };
  const update = (next: Piece[], save = true) => {
    const shaped = alternate(next);
    setPieces(shaped);
    onDraft?.(writeTemplate(shaped));
    if (save) commit(shaped);
  };
  const setText = (i: number, text: string) => update(pieces.map((p, j) => (j === i ? { kind: "text", text } : p)), !lazy);
  const insert = (v: PillValue) => {
    const at = caret.current;
    update(insertPill(pieces, v, at ?? undefined));
    caret.current = null;
  };
  const setPill = (i: number, p: Pill) => update(pieces.map((x, j) => (j === i ? p : x)));
  const remove = (i: number) => update(pieces.filter((_, j) => j !== i));

  const shown = alternate(pieces);
  const lastText = shown.length - 1;
  const isEmpty = !writeTemplate(shown);

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {stored ? (
        <>
          <textarea
            className={cn(textareaClass, "font-mono")}
            rows={rawDraft.includes("\n") || rawDraft.length > 90 ? 3 : 1}
            value={rawDraft}
            placeholder={placeholder}
            aria-label={props["aria-label"]}
            spellCheck={false}
            onFocus={onFocus}
            onChange={(e) => {
              setRawDraft(e.target.value);
              onDraft?.(e.target.value);
              if (!lazy) onChange(e.target.value);
            }}
            onBlur={() => lazy && rawDraft !== value && onChange(rawDraft)}
            data-testid={testId}
            {...data}
          />
          {storedExtra}
        </>
      ) : (
        <div
          className={cn(textareaClass, "flex min-h-control flex-wrap items-center gap-x-0.5 gap-y-1 py-0.5 focus-within:ring-2 focus-within:ring-ring")}
          role="group"
          aria-label={props["aria-label"]}
          data-testid={testId ? `${testId}-words` : undefined}
          {...data}
          onFocus={onFocus}
          onClick={(e) => e.target === e.currentTarget && inputs.current[lastText]?.focus()}
        >
          {shown.map((p, i) =>
            p.kind === "text" ? (
              <input
                key={`t${i}`}
                ref={(el) => {
                  inputs.current[i] = el;
                }}
                type="text"
                className={cn("h-6 min-w-[1ch] bg-transparent px-0 text-ui outline-none", i === lastText && "flex-1")}
                style={i === lastText ? undefined : { width: `${Math.max(1, p.text.length + 0.5)}ch` }}
                value={p.text}
                placeholder={isEmpty && i === lastText ? placeholder : undefined}
                aria-label={t("textPart")}
                spellCheck
                onChange={(e) => setText(i, e.target.value)}
                onSelect={(e) => (caret.current = { index: i, caret: e.currentTarget.selectionStart ?? p.text.length })}
                onBlur={(e) => {
                  caret.current = { index: i, caret: e.currentTarget.selectionStart ?? p.text.length };
                  if (lazy) commit(pieces);
                }}
              />
            ) : (
              <PillChip
                key={`p${i}`}
                piece={p}
                words={words}
                readOnly={readOnly}
                onChange={(next) => setPill(i, next)}
                onSkipEmpty={(on) => update(setSkipEmpty(shown, i, on))}
                onRemove={() => remove(i)}
                onShowStored={() => setStored(true)}
              />
            ),
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1">
        {!stored && showInserts && inserts.length > 0 && (
          <>
            <span className="label-caps text-muted-foreground">{t("insert")}</span>
            {inserts.map((v) => (
              <Button
                key={JSON.stringify(v)}
                type="button"
                variant="outline"
                size="sm"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insert(v)}
                data-testid="template-insert"
                data-name={v.kind === "field" ? v.path : undefined}
              >
                {t("insertValue", { what: words.valueLabel(v) })}
              </Button>
            ))}
          </>
        )}
        <button type="button" className={cn(linkButton, "ml-auto text-muted-foreground")} aria-pressed={stored} onClick={() => setStored(!stored)} data-testid="template-show-stored">
          {stored ? t("showWords") : t("showStored")}
        </button>
      </div>
    </div>
  );
}

function PillChip({ piece, words, readOnly, onChange, onSkipEmpty, onRemove, onShowStored }: {
  piece: Pill | FormulaPiece;
  words: PillWords;
  readOnly: boolean;
  onChange: (p: Pill) => void;
  onSkipEmpty: (on: boolean) => void;
  onRemove: () => void;
  onShowStored: () => void;
}) {
  const t = useTranslations("library.fields.template");
  const isPill = piece.kind === "pill";
  const text = isPill ? words.pillText(piece) : words.formulaText(piece.expr);
  const label = isPill ? words.valueLabel(piece.value) : t("formulaTitle");
  const sepInside = isPill && !!(piece.skipEmpty || piece.when || piece.noOwnName);
  const skippable = isPill && (piece.skipEmpty || canSkipEmpty(piece, (path) => MEASURED.has(path)));
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={cn(
              "inline-flex h-6 max-w-full items-center gap-1 rounded-[var(--radius)] border border-border-strong bg-muted px-1.5 text-ui text-foreground hover:bg-hover",
              !isPill && "italic",
            )}
            aria-label={t("pillMenu", { what: text })}
            data-testid="template-pill"
            data-kind={piece.kind}
          />
        }
      >
        {isPill && piece.sep.trim() && <span className="text-muted-foreground">{piece.sep.trim()}</span>}
        <span className="min-w-0 truncate">{text}</span>
      </PopoverTrigger>
      <PopoverContent className="flex w-72 flex-col gap-2">
        <p className="font-medium text-foreground-strong">{label}</p>
        {isPill ? (
          <>
            {words.conditions(piece).length > 0 && <p className="text-muted-foreground">{t("printedOnly", { conds: words.conditions(piece).join(t("condSep")) })}</p>}
            {!readOnly && skippable && (
              <label className="inline-flex items-center gap-2">
                <input type="checkbox" checked={!!piece.skipEmpty} onChange={(e) => onSkipEmpty(e.target.checked)} data-testid="pill-skip-empty" />
                <span>{t("skipEmpty")}</span>
              </label>
            )}
            {!readOnly && !skippable && piece.value.kind === "field" && <p className="text-muted-foreground">{t("skipEmptyNumber")}</p>}
            {!readOnly && sepInside && (
              <label className="flex flex-col gap-1">
                <span className="label-caps text-muted-foreground">{t("sep")}</span>
                <input
                  type="text"
                  className={cn(textareaClass, "h-control py-0")}
                  value={piece.sep}
                  onChange={(e) => onChange(withRaw({ ...piece, sep: e.target.value }))}
                  data-testid="pill-sep"
                />
                <span className="text-muted-foreground">{t("sepHint")}</span>
              </label>
            )}
          </>
        ) : (
          <>
            <p className="text-muted-foreground">{t("formulaNote")}</p>
            <button type="button" className={cn(linkButton, "self-start")} onClick={onShowStored}>
              {t("showStored")}
            </button>
          </>
        )}
        {!readOnly && (
          <Button type="button" variant="outline" size="sm" className="self-start text-error" onClick={onRemove} data-testid="pill-remove">
            {t("remove")}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}
