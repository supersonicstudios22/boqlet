import { describe, expect, it } from "vitest";
import { beingRead, readyToGenerate } from "./ready-to-generate";

const model = (id: string, latest?: string, attempt?: string) => ({
  id,
  name: id,
  latestVersion: latest ? { id: `${id}-v`, status: latest } : undefined,
  latestAttempt: attempt ? { status: attempt } : undefined,
});
const boq = (modelIds: string[], archived = false) => ({ archived, currentRevision: { inputs: { models: modelIds.map((modelId) => ({ modelId })) } } });

/** Plan §6 (Models): a ready model no BoQ takes yet offers "Generate a BoQ"; a model still being read says so. */
describe("readyToGenerate", () => {
  it("offers the ready models no active BoQ uses", () => {
    const models = [model("a", "ready"), model("b", "ready"), model("c", undefined, "processing")];
    expect(readyToGenerate(models, []).map((m) => m.id)).toEqual(["a", "b"]);
    expect(readyToGenerate(models, [boq(["a"])]).map((m) => m.id)).toEqual(["b"]);
    // An archived BoQ doesn't count.
    expect(readyToGenerate(models, [boq(["a"], true)]).map((m) => m.id)).toEqual(["a", "b"]);
  });
});

describe("beingRead", () => {
  it("lists the models whose first file is queued or processing", () => {
    const models = [model("a", "ready", "processing"), model("b", undefined, "queued"), model("c", undefined, "failed"), model("d", undefined, "processing")];
    expect(beingRead(models).map((m) => m.id)).toEqual(["b", "d"]);
  });
});
