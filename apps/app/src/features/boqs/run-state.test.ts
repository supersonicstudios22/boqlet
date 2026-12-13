import { describe, expect, it } from "vitest";
import type { Boq, Run } from "@/api/hooks/boqs";
import { createTranslator } from "use-intl/core";
import boqs from "../../../messages/en/boqs.json";
import { headerState, nextStep, runFailure, saveBlockedReason, type HeaderState } from "./run-state";

const run = (id: string, status: Run["status"], createdAt: string): Run => ({ id, revisionId: "r", status, createdAt });
const boq = (current?: Run, pendingChanges: string[] = []) =>
  ({ currentRevision: { currentRun: current, pendingChanges } }) as unknown as Pick<Boq, "currentRevision">;

describe("headerState (F04 header states)", () => {
  it("none before the first run", () => {
    expect(headerState(boq(), [])).toEqual({ kind: "none" });
  });

  it("active while a run is queued or running, keeping the current run underneath", () => {
    const current = run("a", "complete", "2026-01-01T10:00:00Z");
    const queued = run("b", "queued", "2026-01-01T11:00:00Z");
    expect(headerState(boq(current), [queued, current])).toMatchObject({ kind: "active", run: { id: "b" }, current: { id: "a" } });
  });

  it("prefers the running run over a newer queued one", () => {
    const running = run("b", "running", "2026-01-01T11:00:00Z");
    const queued = run("c", "queued", "2026-01-01T12:00:00Z");
    expect(headerState(boq(), [queued, running])).toMatchObject({ kind: "active", run: { id: "b" } });
  });

  it("failed when the newest run failed after the current one; the current run stays", () => {
    const current = run("a", "needs_input", "2026-01-01T10:00:00Z");
    const failed = run("b", "failed", "2026-01-01T11:00:00Z");
    expect(headerState(boq(current), [failed, current])).toMatchObject({ kind: "failed", run: { id: "b" }, current: { id: "a" } });
  });

  it("the current run's state otherwise (a cancelled newer run is ignored)", () => {
    const current = run("a", "needs_input", "2026-01-01T10:00:00Z");
    expect(headerState(boq(current), [run("b", "cancelled", "2026-01-01T11:00:00Z"), current])).toEqual({ kind: "needs_input", current });
  });
});

describe("saveBlockedReason (BR-22)", () => {
  it("blocks without a run and with pending changes", () => {
    expect(saveBlockedReason(boq())).toBe("noRun");
    const current = run("a", "complete", "2026-01-01T10:00:00Z");
    expect(saveBlockedReason(boq(current, ["inputs.ruleSet"]))).toBe("pending");
    expect(saveBlockedReason(boq(current))).toBeNull();
  });
});

describe("nextStep (P55: one primary, on the next step)", () => {
  const done = run("a", "complete", "2026-01-01T10:00:00Z");
  const complete: HeaderState = { kind: "complete", current: done };
  const lead = (...keys: string[]) => (key: string) => keys.includes(key);
  const all = lead("editBoqs", "answerQuestions", "saveVersion", "confirm", "share");
  const bill = (o: { pending?: string[]; basedOnRunId?: string; status?: string; archived?: boolean } = {}) =>
    ({
      status: o.status ?? "working",
      archived: o.archived ?? false,
      currentRevision: { currentRun: done, pendingChanges: o.pending ?? [], basedOnRunId: o.basedOnRunId ?? null },
    }) as unknown as Parameters<typeof nextStep>[0];

  it("generate first, and again when inputs changed; retry after a failure; nothing while a run works", () => {
    expect(nextStep(bill(), { kind: "none" }, all, 0)).toBe("generate");
    expect(nextStep(bill({ pending: ["inputs.ruleSet"] }), complete, all, 3)).toBe("generate");
    expect(nextStep(bill(), { kind: "failed", run: run("b", "failed", "2026-01-01T11:00:00Z"), current: done }, all, 0)).toBe("retry");
    expect(nextStep(bill(), { kind: "active", run: run("b", "running", "2026-01-01T11:00:00Z"), current: done }, all, 0)).toBeNull();
  });

  it("answer the questions that block the BoQ before saving", () => {
    expect(nextStep(bill(), { kind: "needs_input", current: done }, all, 3)).toBe("answer");
    expect(nextStep(bill(), complete, lead("editBoqs", "saveVersion"), 3)).toBe("save");
    // Optional questions alone (none blocking) do not hold up the save.
    expect(nextStep(bill(), complete, all, 0)).toBe("save");
  });

  it("save, then confirm once the working version is the saved one unchanged", () => {
    expect(nextStep(bill(), complete, all, 0)).toBe("save");
    expect(nextStep(bill({ basedOnRunId: "a" }), complete, all, 0)).toBe("confirm");
    expect(nextStep(bill({ basedOnRunId: "old" }), complete, all, 0)).toBe("save");
  });

  it("with approval: submit, then save the approved version", () => {
    expect(nextStep(bill(), complete, lead("editBoqs", "submit", "confirm"), 0)).toBe("submit");
    expect(nextStep(bill(), complete, lead("saveApproved", "confirm"), 0)).toBe("saveApproved");
  });

  it("share a confirmed BoQ; nothing on an archived one", () => {
    expect(nextStep(bill({ status: "confirmed" }), complete, all, 0)).toBe("share");
    expect(nextStep(bill({ archived: true }), complete, all, 0)).toBeNull();
  });
});

// QA BUG-024 (contract C121): the header words a run's unreadable formula from `error.details`, not the parser's text.
describe("runFailure (a failed run's error in the header)", () => {
  const t = createTranslator({ locale: "en", messages: { boqs } as never, namespace: "boqs" as never }) as unknown as { (key: string, values?: Record<string, unknown>): string; has(key: string): boolean };
  const has = (code: string) => code !== "invalid_formula" && t.has(`run.errors.${code}`);
  const failed = (error: unknown) => runFailure(error as Run["error"], has);

  it("a rule set's formula names the entry that holds it and what to do", () => {
    const failure = failed({ code: "invalid_formula", message: "The rule set's manual item 'bad' has a formula…", details: { where: "ruleSet", ruleSetId: "r", collection: "manual", id: "bad", path: "manual[0].formula", expr: "1 +* 2", problem: "Unexpected '*' at 3 in '1 +* 2'" } });
    expect(failure).toEqual({ kind: "formula", where: "ruleSet", values: { collection: "manual", id: "bad", expr: "1 +* 2" } });
    const text = t(`run.formula.${(failure as { where: string }).where}`, (failure as { values: Record<string, unknown> }).values);
    expect(text).toBe("the hand-entered BoQ item “bad” in the measuring rules has a formula that can't be read: 1 +* 2. Correct it in the measuring rules, then generate again.");
    expect(text).not.toMatch(/Unexpected/);
  });
  it("a scope's rule names the model, the side and the rule's number", () => {
    const failure = failed({ code: "invalid_formula", message: "x", details: { where: "scope", modelId: "m", model: "Duplex", side: "exclude", rule: 2, path: "exclude[1].where", expr: "a ==" } });
    expect(failure).toEqual({ kind: "formula", where: "scope", values: { model: "Duplex", side: "exclude", rule: 2, expr: "a ==" } });
    expect(t("run.formula.scope", (failure as { values: Record<string, unknown> }).values)).toBe("the scope of model Duplex has a rule that can't be read (leave out, rule 2): a ==. Correct the model's scope, then generate again.");
  });
  it("without details it still says what to do; a collection it doesn't know reads by its path", () => {
    expect(failed({ code: "invalid_formula", message: "x", details: { where: "unknown", problem: "p" } })).toEqual({ kind: "formula", where: "unknown", values: {} });
    expect(failed({ code: "invalid_formula", message: "x" })).toEqual({ kind: "formula", where: "unknown", values: {} });
    expect(failed({ code: "invalid_formula", message: "x", details: { where: "ruleSet", collection: "sections", path: "sections[1].when", expr: "(" } })).toEqual({ kind: "formula", where: "ruleSet", values: { collection: "other", id: "sections[1].when", expr: "(" } });
  });
  it("any other code keeps its own text, or the server's sentence", () => {
    expect(failed({ code: "result_invalid", message: "x" })).toEqual({ kind: "code", code: "result_invalid" });
    expect(failed({ code: "invalid_input", message: "At least one model is required" })).toEqual({ kind: "message", message: "At least one model is required" });
  });
});
