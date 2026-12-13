import { describe, expect, it } from "vitest";
import { checklistSteps, nextStep } from "./checklist";
import { nextSeen, RESET } from "./use-guide";
import { placeNote } from "./guide-tips";

const none = { hasReadyModel: false, hasRun: false, blocking: null, lineOpened: false, renamedOrItems: false, savedOrExported: false, standard: null };

describe("getting started checklist (DEC-419)", () => {
  it("starts at the model and leaves the firm's standard out for people who can't edit the Library", () => {
    const steps = checklistSteps(none);
    expect(steps.map((s) => s.id)).toEqual(["model", "generate", "answer", "openLine", "rename", "share"]);
    expect(nextStep(steps)).toBe("model");
  });

  it("answers are done only when a run exists and nothing blocks", () => {
    expect(checklistSteps({ ...none, hasReadyModel: true, blocking: 0 }).find((s) => s.id === "answer")!.done).toBe(false);
    const steps = checklistSteps({ ...none, hasReadyModel: true, hasRun: true, blocking: 2 });
    expect(nextStep(steps)).toBe("answer");
    expect(nextStep(checklistSteps({ ...none, hasReadyModel: true, hasRun: true, blocking: 0 }))).toBe("openLine");
  });

  it("adds the firm's standard for library editors and finishes when everything is done", () => {
    const all = { hasReadyModel: true, hasRun: true, blocking: 0, lineOpened: true, renamedOrItems: true, savedOrExported: true, standard: false };
    expect(nextStep(checklistSteps(all))).toBe("standard");
    expect(nextStep(checklistSteps({ ...all, standard: true }))).toBeNull();
  });
});

describe("guide tips", () => {
  it("adds a read tip once and drops the reset marker", () => {
    expect(nextSeen([RESET], "sheetLine")).toEqual(["sheetLine"]);
    expect(nextSeen(["sheetLine"], "sheetLine")).toEqual(["sheetLine"]);
  });

  it("puts the note below its control, above it when there is no room, and inside the window", () => {
    const view = { width: 1000, height: 800 };
    expect(placeNote({ top: 100, left: 50, width: 80, height: 30 }, { width: 300, height: 150 }, view)).toEqual({ top: 138, left: 50 });
    expect(placeNote({ top: 700, left: 900, width: 80, height: 30 }, { width: 300, height: 150 }, view)).toEqual({ top: 542, left: 692 });
  });
});
