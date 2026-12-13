"use client";

/**
 * Small form controls shared by the three Library editors, ported from the PoC's `fields.tsx`
 * (ported from the proof of concept) and restyled with the design system. They hold no domain logic: formulas are
 * text here (shown with readable names) and only ever parsed by the engine (BR-01, CLAUDE.md rule 4).
 * Every string comes from `library.fields` (F15).
 */
import { Tooltip } from "@/components/ui/tooltip";
import { createContext, useContext, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { Param, ParamRef, Value } from "@ifc-boq/types";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { PanelHeading } from "@/components/ui/panel";
import { CHIP } from "@/components/ui/status-tag";
import { segmentClass } from "@/components/nav-styles";
import { fromReadable, sameFormula, toReadable, type Lexicon } from "../lib/readable";
import { NAME_GROUPS, type NameGroup } from "../lib/names";
import { BUILDING_FIELDS, NAME_UNITS } from "./vocab";
import { useVocab } from "./use-vocab";

/** The look of every input in the editors (the app's `Input`, for elements it doesn't cover). */
// P64: the dense 26 px control on the control colour with the soft strong border, like the app's `Input`.
export const inputClass =
  "h-control w-full min-w-0 rounded-[var(--radius)] border border-border-strong bg-control px-2 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";
export const textareaClass =
  "w-full min-w-0 rounded-[var(--radius)] border border-border-strong bg-control px-2 py-1 text-ui outline-none focus-visible:ring-2 focus-visible:ring-ring";
/** A text button that reads as a link (the PoC's `.link`). */
export const linkButton = "text-link hover:underline disabled:opacity-60";
const chipClass = "inline-flex min-h-6 items-center gap-1 rounded-[var(--radius)] border border-border-strong bg-control px-1.5 text-ui";

/* ---------------------------------------------------------------- layout */

export function Field({ label, hint, children, wide, group }: { label: ReactNode; hint?: ReactNode; children: ReactNode; wide?: boolean; group?: boolean }) {
  const Tag = group ? "div" : "label";
  return (
    <Tag className={cn("flex min-w-0 flex-col gap-1", wide && "col-span-full")}>
      <span className="label-caps text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="max-w-prose text-muted-foreground">{hint}</span>}
    </Tag>
  );
}

/** A section of an editor's detail as a panel (P64): its heading with the actions on the right, a muted hint, the fields in a grid. */
export function Section({ title, hint, children, actions, id }: { title: ReactNode; hint?: ReactNode; children: ReactNode; actions?: ReactNode; id?: string }) {
  return (
    <section className="border border-border bg-panel" id={id}>
      <PanelHeading as="h3" end={actions}>
        {title}
      </PanelHeading>
      {/*
        P69: two columns of fields only when the section itself is wide enough (a container query, 36rem), not the
        window: beside the outline and the preview the detail is narrow, and the nested grids split it to slivers.
      */}
      <div className="@container flex flex-col gap-4 p-4">
        {hint && <p className="max-w-prose text-muted-foreground">{hint}</p>}
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 @xl:grid-cols-2">{children}</div>
      </div>
    </section>
  );
}

/**
 * Ids and stored names, folded (DEC-417 "Technical names"): what the document and formulas use. Made from the label
 * by default, so most people never open it.
 */
export function TechnicalNames({ children, open }: { children: ReactNode; open?: boolean }) {
  const t = useTranslations("library.fields");
  return (
    <details className="group col-span-full" open={open || undefined} data-testid="technical-names">
      <summary className="cursor-pointer text-muted-foreground" data-testid="technical-names-toggle">
        {t("technicalNames")}
      </summary>
      <div className="mt-2 flex flex-col gap-3 border-l-2 border-border pl-3">
        <p className="max-w-prose text-muted-foreground">{t("technicalNamesHint")}</p>
        <div className="grid grid-cols-1 gap-x-6 gap-y-4 @xl:grid-cols-2">{children}</div>
      </div>
    </details>
  );
}

/* ---------------------------------------------------------------- inputs */

export function Text({ value, onChange, placeholder, mono, list, optional = true, ...rest }: {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  placeholder?: string;
  mono?: boolean;
  list?: string;
  optional?: boolean;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  return (
    <input
      type="text"
      className={cn(inputClass, mono && "font-mono")}
      value={value ?? ""}
      placeholder={placeholder}
      list={list}
      onChange={(e) => onChange(optional && e.target.value === "" ? undefined : e.target.value)}
      {...rest}
    />
  );
}

/** Text that is parsed on commit (blur / Enter), so partial input like "0." or "1," is not mangled. */
export function LazyText({ value, onCommit, placeholder, mono, list, ...rest }: {
  value: string;
  onCommit: (s: string) => void;
  placeholder?: string;
  mono?: boolean;
  list?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    setDraft(value);
  }
  return (
    <input
      type="text"
      className={cn(inputClass, mono && "font-mono")}
      value={draft}
      placeholder={placeholder}
      list={list}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => e.key === "Enter" && onCommit(draft)}
      {...rest}
    />
  );
}

export function Num({ value, onChange, step, placeholder, ...rest }: {
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  step?: number;
  placeholder?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  return (
    <input
      type="number"
      className={cn(inputClass, "tabular-nums")}
      value={value ?? ""}
      step={step ?? "any"}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
      {...rest}
    />
  );
}

export function Select<T extends string>({ value, options, onChange, labels, empty, ...rest }: {
  value: T | undefined;
  options: readonly T[];
  onChange: (v: T | undefined) => void;
  labels?: Partial<Record<T, string>> | ((o: T) => string);
  /** Label for an empty choice (value undefined); omit to require a value. */
  empty?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  const t = useTranslations("library.fields");
  const known = value === undefined || options.includes(value);
  const label = (o: T) => (typeof labels === "function" ? labels(o) : labels?.[o]) ?? o.replace(/_/g, " ");
  return (
    <select className={inputClass} value={value ?? ""} onChange={(e) => onChange((e.target.value || undefined) as T | undefined)} {...rest}>
      {empty !== undefined && <option value="">{empty}</option>}
      {!known && <option value={value}>{t("unknownOption", { value: String(value) })}</option>}
      {options.map((o) => (
        <option key={o} value={o}>
          {label(o)}
        </option>
      ))}
    </select>
  );
}

export function Check({ checked, onChange, label, ...rest }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; "data-testid"?: string }) {
  return (
    <label className="inline-flex items-center gap-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} {...rest} />
      <span>{label}</span>
    </label>
  );
}

export function TextArea({ value, onChange, rows = 3, placeholder, ...rest }: {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  rows?: number;
  placeholder?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  return <textarea className={textareaClass} rows={rows} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} {...rest} />;
}

/** Datalist helper: <Options id=... values=[...] /> next to an input with list=id. */
export function Options({ id, values, labels }: { id: string; values: readonly string[]; labels?: Record<string, string> }) {
  return (
    <datalist id={id}>
      {values.map((v) => (
        <option key={v} value={v}>
          {labels?.[v]}
        </option>
      ))}
    </datalist>
  );
}

/* ---------------------------------------------------------------- lists */

/** A list of strings as removable chips plus an input. Enter or comma adds. */
export function StringList({ values, onChange, suggestions, placeholder, mono, ...rest }: {
  values: string[] | undefined;
  onChange: (v: string[] | undefined) => void;
  suggestions?: readonly string[];
  placeholder?: string;
  mono?: boolean;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  const t = useTranslations("library.fields");
  const [draft, setDraft] = useState("");
  const listId = useId();
  const list = values ?? [];
  const add = () => {
    const parts = draft
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && !list.includes(s));
    if (parts.length) onChange([...list, ...parts]);
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      {list.map((v, i) => (
        <span key={`${v}-${i}`} className={cn(chipClass, mono && "font-mono")}>
          {v}
          <IconButton label={t("remove", { what: v })} icon={<X aria-hidden />} className="size-5" onClick={() => onChange(list.length > 1 ? list.filter((_, j) => j !== i) : undefined)} />
        </span>
      ))}
      <input
        type="text"
        className={cn(inputClass, "w-40 flex-1", mono && "font-mono")}
        value={draft}
        list={suggestions ? listId : undefined}
        placeholder={placeholder ?? t("add")}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          }
        }}
        onBlur={add}
        {...rest}
      />
      {suggestions && <Options id={listId} values={suggestions} />}
    </div>
  );
}

/** Multi-select as toggle chips. */
export function ToggleChips<T extends string>({ options, selected, onChange, labels }: {
  options: readonly T[];
  selected: readonly T[];
  onChange: (v: T[]) => void;
  labels?: Partial<Record<T, string>> | ((o: T) => string);
}) {
  const label = (o: T) => (typeof labels === "function" ? labels(o) : labels?.[o]) ?? o.replace(/_/g, " ");
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = selected.includes(o);
        return (
          <button
            key={o}
            type="button"
            className={segmentClass(on, "inline-flex h-6 items-center px-1.5 text-ui")}
            aria-pressed={on}
            onClick={() => onChange(on ? selected.filter((x) => x !== o) : [...selected, o])}
          >
            {label(o)}
          </button>
        );
      })}
    </div>
  );
}

/** Rows of key -> value (strings; numbers and booleans are parsed back). */
export function KeyValue({ value, onChange, keyLabel, valueLabel, parse = false, keyList }: {
  value: Record<string, string | number | boolean> | undefined;
  onChange: (v: Record<string, string | number | boolean> | undefined) => void;
  keyLabel?: string;
  valueLabel?: string;
  parse?: boolean;
  keyList?: string;
}) {
  const t = useTranslations("library.fields");
  const rows = Object.entries(value ?? {});
  const commit = (next: [string, string | number | boolean][]) => onChange(next.length ? Object.fromEntries(next) : undefined);
  return (
    <div className="flex flex-col gap-1">
      {rows.length > 0 && (
        <div className="grid grid-cols-[1fr_1fr_var(--control-height)] gap-2 text-muted-foreground">
          <span>{keyLabel ?? t("key")}</span>
          <span>{valueLabel ?? t("value")}</span>
          <span />
        </div>
      )}
      {rows.map(([k, v], i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_var(--control-height)] gap-2">
          <LazyText value={k} list={keyList} aria-label={keyLabel ?? t("key")} onCommit={(nk) => commit(rows.map((r, j) => (j === i ? [nk, r[1]] : r)))} />
          <LazyText value={String(v)} aria-label={valueLabel ?? t("value")} onCommit={(nv) => commit(rows.map((r, j) => (j === i ? [r[0], parse ? (parseLiteral(nv) as string | number | boolean) : nv] : r)))} />
          <IconButton label={t("removeRow")} icon={<X aria-hidden />} onClick={() => commit(rows.filter((_, j) => j !== i))} />
        </div>
      ))}
      <Button type="button" variant="outline" className="self-start" onClick={() => commit([...rows, [`key${rows.length + 1}`, ""]])}>
        <Plus aria-hidden data-icon="inline-start" />
        {t("addRow")}
      </Button>
    </div>
  );
}

export function parseLiteral(s: string): unknown {
  const t = s.trim();
  if (t === "true") return true;
  if (t === "false") return false;
  if (t !== "" && !Number.isNaN(Number(t))) return Number(t);
  return t;
}

/* ---------------------------------------------------------------- expressions */

function ExprHelp() {
  const t = useTranslations("library.fields.exprHelp");
  return (
    <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1">
      {(["operators", "functions", "lists", "names"] as const).map((k) => (
        <div key={k} className="contents">
          <dt className="label-caps text-muted-foreground">{t(`${k}.term`)}</dt>
          <dd className="font-mono">{t(`${k}.text`)}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A formula, shown and edited with readable names (`[Length] * [Height]`, see readable.ts). "code"
 * shows the stored text exactly. The engine is the only thing that parses or evaluates it.
 */
export function ExprInput({ value, onChange, placeholder, rows = 1, slots, ...rest }: {
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  placeholder?: string;
  rows?: number;
  /** The rule set's slots, so `p.<slot>` reads as the slot's label. */
  slots?: Record<string, Param>;
  "aria-label"?: string;
  "data-testid"?: string;
}) {
  const t = useTranslations("library");
  const vocab = useVocab();
  const lex = useMemo(() => vocab.lexicon(slots ?? {}), [vocab, slots]);
  const errors = useMemo(() => ({ unclosed: (text: string) => t("formula.unclosed", { text }), unknown: (label: string) => t("formula.unknown", { label }) }), [t]);
  const [panel, setPanel] = useState<"names" | "help" | null>(null);
  const [code, setCode] = useState(false);
  const [draft, setDraft] = useState(() => toReadable(value ?? "", lex));
  const [error, setError] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  // Follow changes made elsewhere (a picked choice, the JSON tab), but keep the user's own wording.
  const [seen, setSeen] = useState({ value, lex });
  if (seen.value !== value || seen.lex !== lex) {
    setSeen({ value, lex });
    const r = fromReadable(draft, lex, errors);
    if (!("raw" in r) || r.raw !== (value ?? "")) {
      setDraft(toReadable(value ?? "", lex));
      setError(null);
    }
  }

  const edit = (text: string) => {
    setDraft(text);
    const r = fromReadable(text, lex, errors);
    if ("error" in r) return setError(r.error);
    setError(null);
    onChange(r.raw || undefined);
  };
  const insert = (readable: string, raw: string) => {
    const el = area.current;
    const cur = code ? (value ?? "") : draft;
    const [a, b] = el ? [el.selectionStart, el.selectionEnd] : [cur.length, cur.length];
    const piece = code ? raw : readable;
    const next = cur.slice(0, a) + piece + cur.slice(b);
    if (code) onChange(next || undefined);
    else edit(next);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(a + piece.length, a + piece.length);
    });
  };
  const toggle = (p: "names" | "help") => setPanel(panel === p ? null : p);
  const ph = placeholder ? t("fields.example", { text: code ? placeholder : toReadable(placeholder, lex) }) : t("fields.formula");

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {/*
        P69: the formula takes the field's whole width, its tools in a small row under it: beside it, the three
        buttons squeezed the formula to a few letters in a narrow column (the rule editor's two-column fields).
      */}
      {code ? (
        <textarea ref={area} className={cn(textareaClass, "font-mono")} rows={rows} value={value ?? ""} placeholder={ph} spellCheck={false} onChange={(e) => onChange(e.target.value || undefined)} {...rest} />
      ) : (
        <textarea ref={area} className={cn(textareaClass, error && "border-error")} rows={rows} value={draft} placeholder={ph} spellCheck={false} onChange={(e) => edit(e.target.value)} aria-invalid={!!error} {...rest} />
      )}
      <div className="flex flex-wrap items-center gap-1">
        <Tooltip content={t("fields.namesTitle")}><Button type="button" variant="ghost" size="sm" aria-expanded={panel === "names"} onClick={() => toggle("names")} className="text-muted-foreground aria-expanded:bg-hover aria-expanded:text-foreground">
          {t("fields.names")}
        </Button></Tooltip>
        <Tooltip content={t("fields.syntaxTitle")}><Button type="button" variant="ghost" size="sm" aria-expanded={panel === "help"} onClick={() => toggle("help")} className="text-muted-foreground aria-expanded:bg-hover aria-expanded:text-foreground">
          {t("fields.fx")}
        </Button></Tooltip>
        <Tooltip content={t("fields.codeTitle")}><Button type="button" variant="ghost" size="sm" aria-pressed={code} onClick={() => setCode(!code)} className="text-muted-foreground aria-pressed:bg-hover aria-pressed:text-foreground">
          {t("fields.code")}
        </Button></Tooltip>
      </div>
      {error && !code && (
        <span className="text-error" role="alert">
          {error}
        </span>
      )}
      {panel === "help" && (
        <div className="border border-border bg-panel p-2">
          <ExprHelp />
        </div>
      )}
      {panel === "names" && <NamesList lex={lex} slots={slots ?? {}} onPick={insert} />}
    </div>
  );
}

/** The Names list's groups shown open, and those folded under "Advanced names" (lists and the fields a WHERE reads). */
const EVERYDAY_GROUPS: NameGroup[] = ["measured", "describes", "line"];
const ADVANCED_GROUPS: NameGroup[] = ["lists", "items"];

/** Everything a formula can read, grouped, with what it means. A click inserts it at the cursor. */
function NamesList({ lex, slots, onPick }: { lex: Lexicon; slots: Record<string, Param>; onPick: (readable: string, raw: string) => void }) {
  const t = useTranslations("library.fields");
  const vocab = useVocab();
  const fmt = useFmtParam();
  const [q, setQ] = useState("");
  const settings = [...lex.slotLabels].filter(([k, l]) => matches(q, k, l));
  const groupOf = (list: NameGroup[]) => list.map((g) => [g, NAME_GROUPS[g].filter((n) => matches(q, n, vocab.nameLabel(n), vocab.nameHelp(n)))] as const);
  // Plan §5.5: answers and measured values first; lists and the fields a WHERE reads fold under "Advanced names".
  const groups = groupOf(EVERYDAY_GROUPS);
  const advanced = groupOf(ADVANCED_GROUPS);
  const building = BUILDING_FIELDS.map((f) => ({ raw: `building.${f}`, text: `${vocab.nameLabel("building")} › ${vocab.nameLabel(f)}`, name: f })).filter((b) => matches(q, b.raw, b.text));
  const item = (key: string, text: string, raw: string, meta: ReactNode) => (
    <li key={key}>
      <Tooltip content={raw}><button type="button" className={linkButton} onClick={() => onPick(`[${text}]`, raw)}>
        {text}
      </button></Tooltip>
      {meta}
    </li>
  );
  const nameSection = (g: NameGroup, list: readonly string[]) =>
    list.length === 0 ? null : (
      <section key={g}>
        <h4 className="label-caps text-muted-foreground">{vocab.words("nameGroups", g)}</h4>
        <ul>
          {list.map((n) =>
            item(
              n,
              vocab.nameLabel(n),
              n,
              <>
                {NAME_UNITS[n] && <span className="text-muted-foreground"> {NAME_UNITS[n]}</span>}
                {vocab.nameHelp(n) && <span className="text-muted-foreground"> · {vocab.nameHelp(n)}</span>}
              </>,
            ),
          )}
        </ul>
      </section>
    );
  return (
    <div className="flex max-h-80 flex-col gap-2 overflow-auto border border-border bg-panel p-2" data-testid="names-list">
      <input type="search" className={inputClass} placeholder={t("findName")} value={q} onChange={(e) => setQ(e.target.value)} />
      {settings.length > 0 && (
        <section>
          <h4 className="label-caps text-muted-foreground">{t("answersHere")}</h4>
          <ul>{settings.map(([k, label]) => item(k, label, `p.${k}`, <span className="text-muted-foreground"> {t("now", { value: fmt(slots[k]) })}</span>))}</ul>
        </section>
      )}
      {groups.map(([g, list]) => nameSection(g, list))}
      {building.length > 0 && (
        <section>
          <h4 className="label-caps text-muted-foreground">{vocab.words("nameGroups", "building")}</h4>
          <ul>{building.map((b) => item(b.raw, b.text, b.raw, NAME_UNITS[b.name] ? <span className="text-muted-foreground"> {NAME_UNITS[b.name]}</span> : null))}</ul>
        </section>
      )}
      {advanced.some(([, list]) => list.length > 0) && (
        <details open={!!q || undefined} data-testid="advanced-names">
          <summary className="cursor-pointer label-caps text-muted-foreground">{t("advancedNames")}</summary>
          <p className="text-muted-foreground">{t("advancedNamesHint")}</p>
          {advanced.map(([g, list]) => nameSection(g, list))}
        </details>
      )}
      <p className="text-muted-foreground">{t("propertySets")}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- slot binding */

export const isRef = (v: unknown): v is ParamRef => !!v && typeof v === "object" && !Array.isArray(v) && "param" in v;

/** A slot's current answer in words ("yes", "0.5 m2", the choice's label). */
export function useFmtParam() {
  const t = useTranslations("library.fields");
  return (p: Param | undefined): string => {
    if (!p) return t("notDefined");
    if (p.type === "boolean") return p.value ? t("yes") : t("no");
    if (p.type === "choice") return p.optionLabels?.[p.value] ?? p.value.replace(/_/g, " ");
    if (p.type === "formula") return p.choices?.find((c) => sameFormula(c.value, p.value))?.label ?? (p.value ? t("customFormula") : t("emptyFormula"));
    // Review N-64: an allowance factor reads as its percentage ("5 %", "none" for 1).
    if (p.type === "number" && p.asPercent) return p.value === 1 ? t("noAllowance") : t("percent", { n: Math.round((p.value - 1) * 1e6) / 1e4 });
    const v = String(p.value);
    return "unit" in p && p.unit ? `${v} ${p.unit}` : v;
  };
}

/**
 * A `Value<T>` field: either a literal (rendered by `children`) or a reference to a slot.
 * This is how a rule says "use whatever the standard fills in here".
 */
export function ValueField<T>({ value, onChange, slots, slotType, children }: {
  value: Value<T> | undefined;
  onChange: (v: Value<T> | undefined) => void;
  slots: Record<string, Param>;
  slotType?: Param["type"];
  children: (literal: T | undefined, set: (v: T | undefined) => void) => ReactNode;
}) {
  const t = useTranslations("library.fields");
  const fmt = useFmtParam();
  const candidates = Object.entries(slots).filter(([, p]) => !slotType || p.type === slotType);
  const ref = isRef(value) ? value : null;
  const toggle = () => {
    if (ref) onChange(slots[ref.param]?.value as T | undefined);
    else if (candidates.length) onChange({ param: candidates[0]![0] });
  };
  const open = useContext(QuestionLinkContext);
  const slot = ref ? slots[ref.param] : undefined;
  const question = slot ? slot.label || slot.question || ref!.param : ref?.param;
  // Plan §5.5: "From a question" shows on hover or focus of the field, and always while the field follows one.
  return (
    <div className="group/vf flex min-w-0 flex-col gap-1">
      <div className="flex min-w-0 items-center gap-1">
        {ref ? (
          <select className={inputClass} value={ref.param} onChange={(e) => onChange({ param: e.target.value })} aria-label={t("slot")}>
            {!slots[ref.param] && <option value={ref.param}>{t("slotNotDefined", { name: ref.param })}</option>}
            {candidates.map(([k, p]) => (
              <option key={k} value={k}>
                {p.label || p.question || k}
              </option>
            ))}
          </select>
        ) : (
          <div className="min-w-0 flex-1">{children(value as T | undefined, onChange as (v: T | undefined) => void)}</div>
        )}
        {(ref || candidates.length > 0) && (
          <Tooltip content={ref ? t("useFixed") : t("useSlot")}>
            <button
              type="button"
              className={segmentClass(!!ref, cn("h-control shrink-0 px-2 text-ui whitespace-nowrap", !ref && "opacity-0 group-hover/vf:opacity-100 group-focus-within/vf:opacity-100 focus-visible:opacity-100"))}
              aria-pressed={!!ref}
              onClick={toggle}
              data-testid="from-question"
            >
              {t("slotToggle")}
            </button>
          </Tooltip>
        )}
      </div>
      {ref && (
        <span className="text-muted-foreground" data-testid="follows-question">
          {t.rich("follows", {
            value: fmt(slot),
            question: question ?? "",
            q: (c) =>
              open && slot ? (
                <a
                  href={`?question=${encodeURIComponent(ref.param)}`}
                  className="text-link hover:underline"
                  onClick={(e) => {
                    e.preventDefault();
                    open(ref.param);
                  }}
                >
                  {c}
                </a>
              ) : (
                <b className="font-medium text-foreground">{c}</b>
              ),
          })}
        </span>
      )}
    </div>
  );
}

/** Opens a rule-set question (the Settings tab, marked): the rule-set editor provides it for "Follows …" links. */
export const QuestionLinkContext = createContext<((slot: string) => void) | null>(null);

/* ---------------------------------------------------------------- and / or / not trees */

type Group<N> = { all: N[] } | { any: N[] } | { not: N };
const groupOp = (n: object): "all" | "any" | "not" | null => ("all" in n ? "all" : "any" in n ? "any" : "not" in n ? "not" : null);

/**
 * Editor for the boolean trees used by rule selectors and classification map matches:
 * groups (all / any / not) of leaves. The leaf editor is supplied by the caller.
 */
export function LogicTree<N extends object>({ value, onChange, onRemove, renderLeaf, newLeaf }: {
  value: N;
  onChange: (v: N) => void;
  onRemove?: () => void;
  renderLeaf: (leaf: N, set: (v: N) => void) => ReactNode;
  newLeaf: () => N;
}) {
  const t = useTranslations("library.fields");
  const op = groupOp(value);
  const asNode = (g: Group<N>) => g as unknown as N;
  if (!op) {
    return (
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">{renderLeaf(value, onChange)}</div>
        <div className="flex items-center gap-2">
          {!onRemove && (
            <button type="button" className={linkButton} onClick={() => onChange(asNode({ all: [value, newLeaf()] }))}>
              {t("andMore")}
            </button>
          )}
          {onRemove && (
            <IconButton label={t("removeCondition")} icon={<X aria-hidden />} onClick={onRemove} />
          )}
        </div>
      </div>
    );
  }
  const g = value as unknown as Group<N>;
  const kids: N[] = "not" in g ? [g.not] : "all" in g ? g.all : g.any;
  const setOp = (next: "all" | "any" | "not") => onChange(asNode(next === "not" ? { not: kids[0] ?? newLeaf() } : next === "all" ? { all: kids } : { any: kids }));
  const setKids = (k: N[]) => onChange(asNode(op === "not" ? { not: k[0] ?? newLeaf() } : op === "all" ? { all: k } : { any: k }));
  return (
    <div className="flex flex-col gap-2 border-l-2 border-border-strong pl-3">
      <div className="flex items-center gap-2">
        <select className={cn(inputClass, "w-auto")} value={op} onChange={(e) => setOp(e.target.value as "all" | "any" | "not")} aria-label={t("groupType")}>
          <option value="all">{t("allOf")}</option>
          <option value="any">{t("anyOf")}</option>
          <option value="not">{t("noneOf")}</option>
        </select>
        {onRemove ? (
          <IconButton label={t("removeGroup")} icon={<X aria-hidden />} onClick={onRemove} />
        ) : (
          kids.length === 1 &&
          op !== "not" && (
            <button type="button" className={linkButton} onClick={() => onChange(kids[0]!)}>
              {t("ungroup")}
            </button>
          )
        )}
      </div>
      <div className="flex flex-col gap-2">
        {kids.map((k, i) => (
          <LogicTree
            key={i}
            value={k}
            onChange={(v) => setKids(kids.map((x, j) => (j === i ? v : x)))}
            onRemove={op === "not" ? undefined : () => setKids(kids.filter((_, j) => j !== i))}
            renderLeaf={renderLeaf}
            newLeaf={newLeaf}
          />
        ))}
      </div>
      {op !== "not" && (
        <div className="flex gap-3">
          <button type="button" className={linkButton} onClick={() => setKids([...kids, newLeaf()])}>
            {t("addCondition")}
          </button>
          <button type="button" className={linkButton} onClick={() => setKids([...kids, asNode({ any: [newLeaf()] })])}>
            {t("addGroup")}
          </button>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- list + detail */

export interface RowInfo {
  key: string;
  title: string;
  sub?: string;
  badge?: { text: string; tone?: "new" | "changed" | "removed" | "inherited" };
  /** Heading shown above the first row of each section (rows arrive grouped). */
  section?: string;
}

const BADGE_TONE: Record<NonNullable<NonNullable<RowInfo["badge"]>["tone"]>, string> = {
  new: "border-change text-change",
  changed: "border-change text-change",
  removed: "border-error text-error",
  inherited: "text-muted-foreground",
};

/** The left-hand list of a list/detail editor. */
export function RowList({ rows, selected, onSelect, onAdd, addLabel, filter, onFilter, empty, tools }: {
  rows: RowInfo[];
  selected: string | null;
  onSelect: (key: string) => void;
  onAdd?: () => void;
  addLabel?: string;
  filter?: string;
  onFilter?: (q: string) => void;
  empty?: string;
  /** More controls next to the filter, e.g. several add buttons. */
  tools?: ReactNode;
}) {
  const t = useTranslations("library.fields");
  // P64: the outline of a list/detail editor, drawn like the BoQ sheet's outline panel: the filter and the add
  // buttons on top, 28 px rows, the selected one on the accent tint, group names as panel headings.
  return (
    <div className="flex min-w-0 flex-col self-start border border-border bg-panel lg:sticky lg:top-0" data-testid="row-list">
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        {onFilter && <input type="search" className={cn(inputClass, "flex-1")} placeholder={t("filter")} aria-label={t("filter")} value={filter ?? ""} onChange={(e) => onFilter(e.target.value)} />}
        {onAdd && (
          <Button type="button" variant="outline" onClick={onAdd}>
            <Plus aria-hidden data-icon="inline-start" />
            {addLabel ?? t("addItem")}
          </Button>
        )}
        {tools}
      </div>
      <ul className="flex min-h-0 flex-col overflow-y-auto py-1 lg:max-h-[calc(100dvh-14rem)]">
        {rows.length === 0 && <li className="px-3 py-1.5 text-muted-foreground">{empty ?? t("nothingYet")}</li>}
        {rows.map((r, i) => [
          r.section !== undefined && r.section !== rows[i - 1]?.section && (
            <li key={`section-${r.section}`} className="panel-heading mt-1 border-t first:mt-0 first:border-t-0">
              {r.section}
            </li>
          ),
          <li key={r.key}>
            {/* Not a <button>: a read-only editor's buttons are disabled, and choosing a row to
                look at it must keep working there. */}
            <div
              role="button"
              tabIndex={0}
              aria-pressed={selected === r.key}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(r.key);
                }
              }}
              data-testid="row"
              data-key={r.key}
              className={cn(
                "flex min-h-7 w-full cursor-pointer flex-col items-start justify-center px-3 py-1 text-left text-ui outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                selected === r.key ? "bg-accent-tint text-foreground-strong" : "text-foreground",
                r.badge?.tone === "removed" && "text-muted-foreground line-through",
              )}
              onClick={() => onSelect(r.key)}
            >
              <span className="flex min-w-0 max-w-full items-center gap-2">
                <span className="min-w-0 truncate">{r.title}</span>
                {r.badge && <span className={cn(CHIP, "shrink-0 border border-border", BADGE_TONE[r.badge.tone ?? "inherited"])}>{r.badge.text}</span>}
              </span>
              {r.sub && <span className="max-w-full truncate text-muted-foreground">{r.sub}</span>}
            </div>
          </li>,
        ])}
      </ul>
    </div>
  );
}

export const matches = (q: string, ...texts: (string | undefined)[]) => !q || texts.some((t) => t?.toLowerCase().includes(q.toLowerCase()));
