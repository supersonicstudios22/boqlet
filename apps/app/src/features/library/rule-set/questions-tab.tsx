"use client";

/**
 * The Settings tab, ported from the PoC's `QuestionsTab.tsx`: a rule set's slots asked as plain
 * questions, grouped by section.
 *
 * On a set that extends another (a company's standard on top of the master template), every
 * question shows the inherited default and "your answer"; only answers that differ are stored.
 * Follow-up questions sit under the question they depend on and are hidden while they don't
 * apply. The rules behind each question stay one click away ("Used by …"), so nothing is hidden.
 *
 * `focus` (the page's `?question=<slot>`, F10 / FE-013) scrolls one question into view and marks it.
 */
import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { OurRuleType, Param, RuleSection, RuleSet } from "@ifc-boq/types";
import { cn } from "@/lib/utils";
import { isPatch, put } from "../shared/doc";
import { ExprInput, Num, Select, Text, inputClass, linkButton, useFmtParam } from "../shared/fields";
import { sameFormula } from "../lib/readable";
import { useStoryWords } from "../shared/story";
import { useVocab } from "../shared/use-vocab";
import { answerParams, applies, bySection, effectiveSections, followUps, orderQuestions, sameValue, type OwnParams, type ScopeEntry, type Slots } from "./model";
import { NavLink, Tag } from "./nav";
import { PanelHeading } from "@/components/ui/panel";
import { navItemClass, segmentClass } from "@/components/nav-styles";

type Value = Param["value"];

interface Props {
  doc: OurRuleType;
  onChange: (d: OurRuleType) => void;
  parent: RuleSet | null;
  slots: Slots;
  usage: Record<string, string[]>;
  scope: ScopeEntry[];
  ruleLabel: (id: string) => string;
  onOpenRule: (id: string) => void;
  onOpenSetup: () => void;
  /** The question to show and mark (`?question=<slot>`). */
  focus?: string | null;
}

/** The id of a question's card, for jumps. */
export const questionDomId = (slot: string) => `slot-${slot}`;

export function QuestionsTab({ doc, onChange, parent, slots, usage, scope, ruleLabel, onOpenRule, onOpenSetup, focus }: Props) {
  const t = useTranslations("ruleSetEditor.questions");
  const patch = isPatch(doc);
  const own = (doc.params ?? {}) as OwnParams;
  const sections: RuleSection[] = effectiveSections(doc, parent);
  const fmt = useFmtParam();
  const [onlyChanged, setOnlyChanged] = useState(false);

  const names = Object.keys(slots);
  const sectionOf = bySection(slots, sections);
  const groups: RuleSection[] = [...sections, { id: "_other", title: t("otherSettings"), intro: t("otherSettingsIntro") }].filter((s) => sectionOf.has(s.id));

  /** The value this set would use if it did not answer (patches: the parent's). */
  const defaultOf = (n: string): Value | undefined => (patch ? parent?.params[n]?.value : undefined);
  const answered = (n: string) => patch && n in own && defaultOf(n) !== undefined && !sameValue(slots[n]!.value, defaultOf(n));
  const changedCount = names.filter(answered).length;

  const setValue = (n: string, v: Value) => onChange({ ...doc, params: answerParams(own, slots, n, v, patch, defaultOf(n)) } as OurRuleType);
  const resetToDefault = (n: string) => onChange({ ...doc, params: put(own, n, undefined) } as OurRuleType);

  // The deep link: bring the question into view once it is on the page (scrolling is not state).
  const focusShown = !!focus && !!slots[focus];
  useEffect(() => {
    if (focus && focusShown) document.getElementById(questionDomId(focus))?.scrollIntoView?.({ block: "center" });
  }, [focus, focusShown]);

  // The outline's "you are here": the topmost section in the upper part of the view.
  const groupIds = groups.map((g) => g.id).join(",");
  const [inView, setInView] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const shown = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) shown.set((e.target as HTMLElement).dataset.section ?? "", e.isIntersecting);
        const first = groupIds.split(",").find((id) => shown.get(id));
        if (first) setInView(first);
      },
      { rootMargin: "0px 0px -60% 0px" },
    );
    for (const el of document.querySelectorAll<HTMLElement>("[data-testid=question-section][data-section]")) observer.observe(el);
    return () => observer.disconnect();
  }, [groupIds, onlyChanged]);

  if (!patch && sections.length === 0 && names.length === 0) return <p className="text-muted-foreground">{t("none")}</p>;

  // Plan §5.2: what is in the BoQ comes first, as the wizard's checklist (step 1a): one tick per yes/no question
  // that switches items on or off.
  const switches = [...new Map(scope.map((s) => [s.slot, scope.filter((x) => x.slot === s.slot).map((x) => x.label)])).entries()].filter(([slot]) => slots[slot]?.type === "boolean");

  return (
    // P64: the sections' outline on the left (where you are, answers changed per section), the questions in the middle.
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[var(--spacing-panel-outline)_minmax(0,1fr)]" data-testid="questions-tab">
      {/* P64: below 1024 px the section list would push the questions a screen down; only the "only mine" filter stays. */}
      <aside aria-label={t("outline")} className={cn("flex min-w-0 flex-col self-start border border-border bg-panel lg:sticky lg:top-0", !patch && "max-lg:hidden")}>
        <div className="max-lg:hidden">
          <PanelHeading>{t("outline")}</PanelHeading>
        </div>
        <nav aria-label={t("outline")} className="flex flex-col py-1 max-lg:hidden">
          {groups.map((g) => {
            const mine = (sectionOf.get(g.id) ?? []).filter(answered).length;
            return (
              <a
                key={g.id}
                href={`#q-${g.id}`}
                aria-current={inView === g.id ? "location" : undefined}
                className={navItemClass(inView === g.id, "justify-between gap-2")}
                data-testid="section-link"
              >
                <span className="min-w-0 truncate">{g.title}</span>
                {patch && mine > 0 && <span className="shrink-0 font-mono text-data text-link tabular-nums">{mine}</span>}
              </a>
            );
          })}
        </nav>
        {patch && (
          <label className="flex items-center gap-2 px-3 py-2 lg:border-t lg:border-border">
            <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} data-testid="only-mine" />
            <span>{t("onlyMine", { n: changedCount, total: names.length })}</span>
          </label>
        )}
      </aside>
      <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-2 border border-border bg-panel px-3 py-2">
        <p className="max-w-prose">
          {patch
            ? parent
              ? t.rich("introPatchNamed", { name: parent.name || t("parentUnnamed"), b: (c) => <b>{c}</b> })
              : t("introPatch")
            : t("introStandalone")}
        </p>
      </div>
      {switches.length > 0 && (
        <section className="border border-border bg-panel" data-testid="scope-summary">
          <PanelHeading>{t("inThisBoq")}</PanelHeading>
          <p className="max-w-prose border-b border-divider px-3 py-2 text-muted-foreground">{t("inThisBoqHint")}</p>
          <div className="grid grid-cols-1 gap-x-6 gap-y-2 px-3 py-3 md:grid-cols-2 xl:grid-cols-3">
            {switches.map(([slot, items]) => {
              const p = slots[slot]!;
              const label = p.label || p.question || slot;
              const others = items.filter((x) => x !== label);
              return (
                <label key={slot} className="flex items-start gap-2" data-testid="scope-switch" data-slot={slot}>
                  <input type="checkbox" className="mt-1" checked={p.value === true} onChange={(e) => setValue(slot, e.target.checked)} />
                  <span className="flex min-w-0 flex-col">
                    <span>{label}</span>
                    {others.length > 0 && <span className="text-muted-foreground">{others.join(t("listSeparator"))}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      )}

      {groups.map((g) => {
        const all = sectionOf.get(g.id) ?? [];
        const list = orderQuestions(slots, all).filter(({ n }) => n === focus || (onlyChanged ? answered(n) : applies(slots, n)));
        if (list.length === 0) return null;
        return (
          <section key={g.id} id={`q-${g.id}`} data-section={g.id} className="@container scroll-mt-2 border border-border bg-panel" data-testid="question-section">
            <PanelHeading>{g.title}</PanelHeading>
            {g.intro && <p className="max-w-prose border-b border-divider px-3 py-2 text-muted-foreground">{g.intro}</p>}
            {list.map(({ n, depth }) => {
              const p = slots[n]!;
              const dflt = defaultOf(n);
              const mine = answered(n);
              const hidden = followUps(slots, n, names).filter((m) => !applies(slots, m)).length;
              const focused = n === focus;
              return (
                <div
                  key={n}
                  id={questionDomId(n)}
                  data-testid="question"
                  data-slot={n}
                  data-mine={mine ? "true" : undefined}
                  data-focused={focused ? "true" : undefined}
                  className={cn(
                    "grid grid-cols-1 gap-3 border-b border-divider px-3 py-3 last:border-b-0 @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @2xl:gap-6",
                    (mine || focused) && "shadow-[inset_2px_0_0_var(--selection-bar)]",
                    focused && "bg-accent-tint",
                  )}
                  style={depth ? { paddingLeft: 12 + 24 * depth } : undefined}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="font-medium text-foreground-strong">{p.question ?? p.label}</div>
                    {p.help && <p className="max-w-prose text-muted-foreground">{p.help}</p>}
                    {p.example && (
                      <details>
                        <summary className="cursor-pointer text-muted-foreground">{t("example")}</summary>
                        <p className="max-w-prose text-muted-foreground">{p.example}</p>
                      </details>
                    )}
                    <div className="flex flex-wrap gap-x-4 text-muted-foreground">
                      {hidden > 0 && !onlyChanged && <span>{t("followUps", { n: hidden })}</span>}
                      {(usage[n] ?? []).length > 0 ? (
                        <span data-testid="used-by">
                          {t("usedBy")}{" "}
                          {usage[n]!.map((id, i) => (
                            <span key={id}>
                              {i > 0 && t("listSeparator")}
                              <NavLink onClick={() => onOpenRule(id)} hint={t("openItem")} data-testid="used-by-link">
                                {ruleLabel(id)}
                              </NavLink>
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span>{t("notUsed")}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-col gap-1" data-testid="answer">
                    <Answer p={p} slots={slots} onChange={(v) => setValue(n, v)} />
                    {patch && dflt !== undefined && (
                      <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                        {mine ? (
                          <>
                            <Tag tone="changed">{t("yourAnswer")}</Tag>
                            <span>{t("defaultIs", { value: fmtAnswer(fmt, p, dflt) })}</span>
                            <button type="button" className={linkButton} onClick={() => resetToDefault(n)} data-testid="use-default">
                              {t("useDefault")}
                            </button>
                          </>
                        ) : (
                          <span>{t("default")}</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      <p className="text-muted-foreground">
        {t.rich("missing", {
          add: (c) => <NavLink onClick={onOpenSetup}>{c}</NavLink>,
        })}
      </p>
      </div>
    </div>
  );
}

export function fmtAnswer(fmt: (p: Param | undefined) => string, p: Param, v: Value): string {
  if (p.type === "choice" && typeof v === "string") return p.optionLabels?.[v] ?? v.replace(/_/g, " ");
  return fmt({ ...p, value: v } as Param);
}

/** An allowance factor as the percentage over 1 people say (1.05 → 5), without float noise (1.1 → 10, not 10.000000000000009). */
export const factorToPercent = (factor: number) => Math.round((factor - 1) * 1e6) / 1e4;
/** A percentage back to the factor the rules use (5 → 1.05). */
export const percentToFactor = (percent: number) => Math.round((1 + percent / 100) * 1e6) / 1e6;

/** The control for one slot's value, by slot type. Also used by the questions setup. */
export function Answer({ p, slots, onChange }: { p: Param; slots?: Slots; onChange: (v: Value) => void }) {
  const t = useTranslations("ruleSetEditor.questions");
  const label = p.question ?? p.label;
  switch (p.type) {
    case "number":
      // Review N-64: an allowance factor is typed as a percentage (1.05 ↔ 5 %); the slot keeps the factor.
      if (p.asPercent)
        return (
          <span className="flex items-center gap-2">
            <Num value={factorToPercent(p.value)} onChange={(v) => onChange(percentToFactor(v ?? 0))} aria-label={label} />
            <span className="text-muted-foreground">%</span>
          </span>
        );
      return (
        <span className="flex items-center gap-2">
          <Num value={p.value} onChange={(v) => onChange(v ?? 0)} aria-label={label} />
          {p.unit && <span className="text-muted-foreground">{p.unit}</span>}
        </span>
      );
    case "choice":
      return <Select value={p.value} options={p.options} labels={p.optionLabels} onChange={(v) => onChange(v ?? p.options[0]!)} aria-label={label} />;
    case "boolean":
      return (
        <div className="flex gap-1" role="radiogroup" aria-label={label}>
          {[true, false].map((b) => (
            <label key={String(b)} className={segmentClass(p.value === b, "inline-flex h-control cursor-pointer items-center gap-2 px-3")}>
              <input type="radio" checked={p.value === b} onChange={() => onChange(b)} />
              <span>{b ? t("yes") : t("no")}</span>
            </label>
          ))}
        </div>
      );
    case "text":
      return <Text value={p.value} onChange={(v) => onChange(v ?? "")} optional={false} aria-label={label} />;
    case "formula":
      return <FormulaAnswer p={p} slots={slots} onChange={onChange} />;
  }
}

/**
 * A formula question (plan §5.5, DEC-417): the ready-made answers as a choice, the chosen formula as a muted sentence
 * under it; the formula box opens with "Custom formula" or "Show the formula". With no ready-made answers, the box.
 */
function FormulaAnswer({ p, slots, onChange }: { p: Extract<Param, { type: "formula" }>; slots?: Slots; onChange: (v: Value) => void }) {
  const t = useTranslations("ruleSetEditor.questions");
  const vocab = useVocab();
  const { prose } = useStoryWords();
  const lex = useMemo(() => vocab.lexicon(slots ?? {}), [vocab, slots]);
  const label = p.question ?? p.label;
  const choices = p.choices ?? [];
  const picked = choices.findIndex((c) => sameFormula(c.value, p.value));
  /** "show": the formula of the chosen answer shown; "custom": "Custom formula" picked, the box to write one. */
  const [mode, setMode] = useState<"closed" | "show" | "custom">("closed");
  const custom = picked < 0 || mode === "custom";
  const open = mode === "show";
  const showBox = choices.length === 0 || custom || open;
  return (
    <div className="flex flex-col gap-1">
      {choices.length > 0 && (
        <select
          className={inputClass}
          value={custom ? "custom" : String(picked)}
          aria-label={label}
          onChange={(e) => {
            if (e.target.value === "custom") return setMode("custom");
            setMode("closed");
            onChange(choices[Number(e.target.value)]!.value);
          }}
        >
          {choices.map((c, i) => (
            <option key={i} value={i}>
              {c.label}
            </option>
          ))}
          <option value="custom">{t("customFormula")}</option>
        </select>
      )}
      {!showBox && p.value && (
        <p className="text-muted-foreground" data-testid="formula-words">
          {prose(p.value, lex)}
        </p>
      )}
      {showBox && <ExprInput value={p.value} onChange={(v) => onChange(v ?? "")} rows={2} slots={slots} aria-label={label} />}
      <span className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
        <span>{p.variables ? t("resultInUses", { unit: p.unit ?? t("itemUnit"), uses: p.variables }) : t("resultIn", { unit: p.unit ?? t("itemUnit") })}</span>
        {choices.length > 0 && !custom && (
          <button type="button" className={linkButton} aria-expanded={open} onClick={() => setMode(open ? "closed" : "show")} data-testid="show-formula">
            {open ? t("hideFormula") : t("showFormula")}
          </button>
        )}
      </span>
    </div>
  );
}
