/**
 * The "Getting started" checklist's steps (DEC-419), ticked from existing data, never from clicks alone. Pure, so
 * the rules are tested without a server. Links are built by the caller from `target`.
 */
export type StepId = "model" | "generate" | "answer" | "openLine" | "rename" | "share" | "standard";

export type ChecklistInput = {
  /** A project with a ready model version (or the person's sample). */
  hasReadyModel: boolean;
  /** A BoQ whose current run finished (complete or needing answers). */
  hasRun: boolean;
  /** Blocking questions of that run; null while there is no run. */
  blocking: number | null;
  lineOpened: boolean;
  /** A line edit made (a tip flag) or the firm's item list published. */
  renamedOrItems: boolean;
  /** A saved version or an export. */
  savedOrExported: boolean;
  /** Only for people who may edit the Library: the firm has its own measuring rules, item list and names published. */
  standard: boolean | null;
};

export type Step = { id: StepId; done: boolean };

export function checklistSteps(input: ChecklistInput): Step[] {
  const steps: Step[] = [
    { id: "model", done: input.hasReadyModel },
    { id: "generate", done: input.hasRun },
    { id: "answer", done: input.hasRun && input.blocking === 0 },
    { id: "openLine", done: input.lineOpened },
    { id: "rename", done: input.renamedOrItems },
    { id: "share", done: input.savedOrExported },
  ];
  if (input.standard !== null) steps.push({ id: "standard", done: input.standard });
  return steps;
}

/** The step to do next: the first one not done, in order. */
export function nextStep(steps: readonly Step[]): StepId | null {
  return steps.find((s) => !s.done)?.id ?? null;
}
