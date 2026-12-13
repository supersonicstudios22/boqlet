"use client";

/**
 * A meaning picked and shown by its label (plan §5.6, DEC-417): "Door T2 · kind of element", never the id.
 * The list is a datalist of the known meanings' texts (one per tab); a choice from it applies at once, typed
 * text with Enter or the Apply button (when there is one). The stored value stays the meaning's id
 * (`resolveMeaning`); text that is no meaning goes back to the current one.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { inputClass } from "../shared/fields";
import { resolveMeaning, type KnownTerm, type MeaningChoice } from "./names";

/** The one datalist of meanings a tab's pickers share. */
export function MeaningOptions({ id, choices }: { id: string; choices: MeaningChoice[] }) {
  return (
    <datalist id={id}>
      {choices.map((c) => (
        <option key={c.id} value={c.text} />
      ))}
    </datalist>
  );
}

/** What a picker shows for a stored id: its text, or the id itself when no dictionary defines it any more. */
export const meaningText = (id: string | null | undefined, choices: MeaningChoice[]) => (id ? (choices.find((c) => c.id === id)?.text ?? id) : "");

export function MeaningPicker({ value, terms, choices, listId, onPick, placeholder, label, apply, clearable, inputTestId, buttonTestId }: {
  value?: string | null;
  terms: KnownTerm[];
  choices: MeaningChoice[];
  listId: string;
  /** The meaning's id; undefined when a clearable picker is emptied. */
  onPick: (id: string | undefined) => void;
  placeholder?: string;
  label: string;
  /** Show an Apply button beside the box. */
  apply?: boolean;
  /** An emptied box clears the value (e.g. "a kind of": nothing). */
  clearable?: boolean;
  inputTestId?: string;
  buttonTestId?: string;
}) {
  const t = useTranslations("dictionaryEditor.names");
  const shown = meaningText(value, choices);
  const [draft, setDraft] = useState(shown);
  const [seen, setSeen] = useState(shown);
  if (seen !== shown) {
    setSeen(shown);
    setDraft(shown);
  }
  const resolve = (s: string) => resolveMeaning(s, choices, terms);
  const target = resolve(draft);
  const commit = (s: string) => {
    const id = resolve(s);
    if (id && id !== value) onPick(id);
    else if (!id && clearable && !s.trim() && value) onPick(undefined);
    else if (!id) setDraft(shown);
  };
  return (
    <div className="flex min-w-0 items-center gap-1">
      <input
        type="text"
        className={cn(inputClass)}
        list={listId}
        value={draft}
        placeholder={placeholder ?? t("pickTerm")}
        aria-label={label}
        data-testid={inputTestId}
        onChange={(e) => {
          setDraft(e.target.value);
          // A choice from the datalist arrives without typing: apply it right away (as the PoC did).
          const native = e.nativeEvent;
          const picked = typeof InputEvent === "undefined" || !(native instanceof InputEvent) || native.inputType === "insertReplacementText";
          if (picked && resolve(e.target.value)) commit(e.target.value);
        }}
        onBlur={() => !apply && commit(draft)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(draft);
          }
        }}
      />
      {apply && (
        <Button type="button" variant="outline" disabled={!target || target === value} reason={t("assignNeeded")} onClick={() => commit(draft)} data-testid={buttonTestId}>
          {t("assign")}
        </Button>
      )}
    </div>
  );
}
