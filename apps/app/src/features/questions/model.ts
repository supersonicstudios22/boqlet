import type { Answer, AnswerType, Decision, Question, Term } from "@/api/hooks/decisions";
import type { EngineMessage } from "@/i18n/engine-message";

/**
 * The questions tab's logic (F05 §1, §2, S12b), pure and tested: order, filters, which questions
 * can be answered together, and how an answer reads.
 */

export type AnswerState = "unanswered" | "answered" | "all";
export interface QuestionFilters {
  kind?: string;
  /** A model of a federated run (`ModelReport.id`, review C-19): questions naming its elements. */
  model?: string;
  state: AnswerState;
  /** A question opened by its id (`?question=`, review G-012): always shown, whatever the other filters say. */
  focus?: string | null;
}

/** F05 §1: unanswered first, blocking first, then by kind, then by occurrences (most first). */
export function sortQuestions<Q extends Pick<Question, "id" | "kind" | "blocking" | "occurrences" | "decision">>(list: readonly Q[]): Q[] {
  return [...list].sort(
    (a, b) =>
      Number(!!a.decision) - Number(!!b.decision) ||
      Number(b.blocking) - Number(a.blocking) ||
      a.kind.localeCompare(b.kind) ||
      (b.occurrences ?? 0) - (a.occurrences ?? 0) ||
      a.id.localeCompare(b.id),
  );
}

export function filterQuestions(list: readonly Question[], f: QuestionFilters): Question[] {
  return list.filter(
    (q) =>
      (!!f.focus && q.id === f.focus) ||
      ((!f.kind || q.kind === f.kind) && (!f.model || !!q.modelIds?.includes(f.model)) && (f.state === "all" || (f.state === "answered") === !!q.decision)),
  );
}

/**
 * Review C-15: questions whose answer changes nothing under the current rules (`noEffect`, a name in a field no
 * rule reads) go to a "For information" group; the rest stay in the main list. Order is kept.
 */
export function splitByEffect<Q extends Pick<Question, "noEffect" | "settingsAnswer">>(list: readonly Q[]): { main: Q[]; info: Q[]; settings: Q[] } {
  // review E-46: questions the firm's resolution settings answered get their own group, changeable per project
  return {
    main: list.filter((q) => !q.noEffect && !q.settingsAnswer),
    info: list.filter((q) => q.noEffect && !q.settingsAnswer),
    settings: list.filter((q) => !!q.settingsAnswer),
  };
}

/** One count per question (review C-15): its distinct elements when the engine names them, else its occurrences. */
export function elementCount(q: Pick<Question, "guids" | "occurrences">): number | undefined {
  return q.guids?.length ? new Set(q.guids).size : q.occurrences;
}

/**
 * Review C-15, G-035: what the "affects" line under a question says. `lines` lists the lines its elements feed, `none`
 * says they feed none yet; nothing (undefined) for a question that names no elements (a stale or orphaned edit,
 * keyed to a line by its own message): the API sends every question an `affectedLines`, empty when the engine gave none.
 */
export function affectsShown(q: Pick<Question, "guids" | "affectedLines">): "lines" | "none" | undefined {
  if (q.affectedLines?.length) return "lines";
  return q.affectedLines && q.guids?.length ? "none" : undefined;
}

/** Kinds present, in list order (for the kind filter). */
export function kindsOf(list: readonly Question[]): string[] {
  return [...new Set(list.map((q) => q.kind))];
}

/** Federation questions whose answer can move a number: overlaps, copies that disagree (A-19), models to align (D-52). */
const MODEL_KINDS: readonly string[] = ["overlap", "duplicate_conflict", "alignment"];

export function counts(list: readonly Question[]) {
  // a question the firm's settings answered is answered (review E-46), unless the project answers it itself
  const open = list.filter((q) => !q.decision && !q.settingsAnswer);
  return {
    unanswered: open.length,
    blocking: open.filter((q) => q.blocking).length,
    /** Open federation questions that don't block: the BoQ can be "complete" with them, so the header lists them. */
    modelsToCheck: open.filter((q) => !q.blocking && MODEL_KINDS.includes(q.kind)).length,
    /** Answers given, changed or cleared since the run (F05 §3: "N answers not applied yet"). */
    notApplied: list.filter((q) => q.answeredAfterRun).length,
  };
}

/** Questions answered together must share the kind and the answer control (F05 edge cases). */
export function answerTypeKey(t: AnswerType): string {
  switch (t.kind) {
    case "term":
      return `term:${t.category ?? ""}`;
    case "number":
      return `number:${t.unit ?? ""}`;
    case "code":
      return `code:${t.system}`;
    case "choice":
      return `choice:${t.options.map((o) => o.value).join("|")}`;
    default:
      return t.kind;
  }
}

export const bulkKey = (q: Pick<Question, "kind" | "answer">) => `${q.kind}/${answerTypeKey(q.answer)}`;

/** The selection keeps one kind and one answer control: rows of another key can't join it. */
export function selectable(selection: readonly Question[], q: Question): boolean {
  return selection.length === 0 || bulkKey(selection[0]!) === bulkKey(q);
}

/**
 * Review E-08 (N-15): what makes open questions "alike": the same kind and answer control, about the same class and
 * type (or name), and differing in the same fields (a `duplicate_conflict`'s copies). Question ids stay per element
 * (rule 9); alike questions are shown as one group and answered at once. Name questions are never grouped: each is
 * about its own raw value.
 */
export function alikeKey(q: Pick<Question, "kind" | "answer" | "params" | "decision">): string | undefined {
  const p = (q.params ?? {}) as Record<string, unknown>;
  if (q.decision || q.kind === "unknown_name" || typeof p.ifcClass !== "string") return undefined;
  const subject = typeof p.typeName === "string" ? p.typeName : typeof p.name === "string" ? p.name : "";
  // what differs: a copy conflict's fields, a contradiction's quantity (thickness and volume of one type are two
  // questions, never one group)
  const fields = Array.isArray(p.fields) ? p.fields.join(",") : typeof p.quantity === "string" ? p.quantity : "";
  return [bulkKey(q), p.ifcClass, subject, fields].join("|");
}

/** Alike open questions together, in the order of the first of each; every other question on its own. */
export function groupAlike<Q extends Pick<Question, "id" | "kind" | "answer" | "params" | "decision">>(list: readonly Q[]): Q[][] {
  const groups: Q[][] = [];
  const byKey = new Map<string, Q[]>();
  for (const q of list) {
    const key = alikeKey(q);
    const group = key === undefined ? undefined : byKey.get(key);
    if (group) group.push(q);
    else {
      const next = [q];
      groups.push(next);
      if (key !== undefined) byKey.set(key, next);
    }
  }
  return groups;
}

/** Whether a value fits an answer control (a suggestion that doesn't is not preselected). */
export function fits(type: AnswerType, value: Answer | undefined): boolean {
  if (value === undefined || value === null) return false;
  switch (type.kind) {
    case "number":
      return (typeof value === "number" && Number.isFinite(value) && value >= 0) || value === "flag";
    case "choice":
      return typeof value === "string" && type.options.some((o) => o.value === value);
    default:
      return typeof value === "string" && value.trim() !== "";
  }
}

/** What a control starts with: the decision, else the engine's suggestion (F05 §4). */
export function initialValue(q: Pick<Question, "answer" | "decision" | "suggestion">): { value: Answer | undefined; suggested: boolean } {
  if (q.decision) return { value: q.decision.answer, suggested: false };
  if (fits(q.answer, q.suggestion)) return { value: q.suggestion as Answer, suggested: true };
  return { value: undefined, suggested: false };
}

/** A term's label in the user's language when the dictionary has it, else its label (review C-16). */
export function termLabel(term: Pick<Term, "label" | "labels">, locale?: string): string {
  if (!locale || !term.labels) return term.label;
  return term.labels[locale] ?? term.labels[locale.split("-")[0]!] ?? term.label;
}

/** A term's place in the hierarchy, root first: "Concrete › In-situ concrete". */
export function termPath(id: string, byId: ReadonlyMap<string, Term>, locale?: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let t = byId.get(id); t && !seen.has(t.id); t = t.parent ? byId.get(t.parent) : undefined) {
    seen.add(t.id);
    out.unshift(termLabel(t, locale));
  }
  return out.length ? out : [id];
}

export interface AnswerLookups {
  terms?: ReadonlyMap<string, Term>;
  /** The UI language, for terms' translated labels. */
  locale?: string;
  rules?: ReadonlyMap<string, string>;
  codes?: ReadonlyMap<string, string>;
}

/**
 * How an answer reads in a row or the decisions table. `null` (dismissed), "flag" and "exclude"
 * are the caller's to translate; this returns them as `{special}`.
 */
export function describeAnswer(answer: Answer, type: AnswerType | undefined, lookups: AnswerLookups = {}): { text: string } | { special: "dismissed" | "flag" | "exclude" } {
  if (answer === null) return { special: "dismissed" };
  const value = String(answer);
  if (type?.kind === "number" && answer === "flag") return { special: "flag" };
  if (type?.kind === "rule" && answer === "exclude") return { special: "exclude" };
  switch (type?.kind) {
    case "term":
      return { text: lookups.terms?.has(value) ? termPath(value, lookups.terms, lookups.locale).join(" › ") : value };
    case "choice":
      return { text: type.options.find((o) => o.value === value)?.label ?? value };
    case "rule":
      return { text: lookups.rules?.get(value) ?? value };
    case "code": {
      const title = lookups.codes?.get(value);
      return { text: title ? `${value} ${title}` : value };
    }
    default:
      return { text: value };
  }
}

/** The term the "Not relevant" answer picks (review C-16): the seed's `unspecified`, logged like any answer. */
export const NOT_RELEVANT = "unspecified";

const folded = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/**
 * Searches terms by id, label, translations, aliases (synonyms, abbreviations, other languages) and the broader
 * terms' labels (review C-16); every word must appear, accents ignored. The category narrows when given.
 */
export function searchTerms(terms: readonly Term[], q: string, category?: string, limit = 50): Term[] {
  const byId = new Map(terms.map((t) => [t.id, t]));
  const words = folded(q.trim()).split(/\s+/).filter(Boolean);
  return terms
    .filter((t) => !category || t.category === category)
    .filter((t) => {
      if (!words.length) return true;
      const own = [t.id, ...termPath(t.id, byId), ...Object.values(t.labels ?? {}), ...(t.aliases ?? [])];
      const hay = folded(own.join(" "));
      return words.every((w) => hay.includes(w));
    })
    .slice(0, limit);
}

/**
 * A decision's question as the Questions tab writes it (review C-18): the stored question's code and params, with
 * its English (the summary) as the fallback, and the id for a decision whose question was never stored.
 */
export function decisionMessage(d: Pick<Decision, "questionId" | "summary" | "questionCode" | "questionParams">): EngineMessage {
  return { code: d.questionCode ?? null, params: (d.questionParams as Record<string, unknown> | undefined) ?? null, message: d.summary ?? d.questionId };
}

/** A group of the Questions tab by model (review C-19): one model's, several models' (`"several"`) or none (`"none"`). */
export interface ModelGroup<Q> {
  model: string;
  questions: Q[];
}

/**
 * Questions grouped by the model their elements are in, in the run's model order; a question in several models
 * (an overlap, copies that disagree) under "several", one naming no element under "none", both last.
 */
export function groupByModel<Q extends Pick<Question, "modelIds">>(list: readonly Q[], order: readonly string[]): ModelGroup<Q>[] {
  const groups = new Map<string, Q[]>([...order, "several", "none"].map((m) => [m, []]));
  for (const q of list) {
    const ids = q.modelIds ?? [];
    const key = ids.length === 0 ? "none" : ids.length > 1 ? "several" : ids[0]!;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(q);
  }
  return [...groups].filter(([, qs]) => qs.length).map(([model, questions]) => ({ model, questions }));
}
