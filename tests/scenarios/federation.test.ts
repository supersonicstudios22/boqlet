import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { client } from "../support/env";
import { uploadVersion, waitForVersion } from "../support/models";
import { signUp, uniqueEmail, type TestUser } from "../support/users";

/**
 * v1 criterion 2 (TS-004) through the full stack: an architecture and a structure model of the
 * buildingSMART certification building in one project give one BoQ in which nothing is measured
 * twice, as the engine's own test_federation shows for the engine alone. The chimney is in both
 * models under one GlobalId and is counted once, from the model with its body.
 */

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "ifc", "buildingsmart", "IFC4X3");
const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let owner: TestUser;
let run: Schemas["Run"];
let lines: Schemas["RunLine"][];
let questions: Schemas["QuestionWithDecision"][];
let projectId: string;

beforeAll(async () => {
  owner = await signUp("Federation Owner", uniqueEmail("federation"));
  const api = client(owner.token);
  const { data: org } = await api.POST("/orgs", { body: { name: "Federation Firm", slug: slug("fed") } });
  const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org!.id } }, body: { name: "Certification building" } });
  projectId = project!.id;
  for (const [name, discipline] of [["Architecture", "architecture"], ["Structural", "structure"]] as const) {
    const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name, discipline } });
    const bytes = new Uint8Array(await readFile(path.join(SAMPLES, `Building-${name}.ifc`)));
    const version = await uploadVersion(owner, model!.id, bytes, `Building-${name}.ifc`);
    expect((await waitForVersion(owner, version.id)).status).toBe("ready");
  }
  const { data: boq } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name: "Federated", inputs: {} } });
  expect(boq!.currentRevision.inputs.models).toHaveLength(2);
  run = await generate(api, boq!.currentRevision.id);
  lines = (await api.GET("/runs/{runId}/lines", { params: { path: { runId: run.id }, query: { include: "trace" } } })).data!.items;
  questions = (await api.GET("/runs/{runId}/questions", { params: { path: { runId: run.id } } })).data!;
}, 600_000);

async function generate(api: ReturnType<typeof client>, revisionId: string): Promise<Schemas["Run"]> {
  const { data: started } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId } } });
  const deadline = Date.now() + 180_000;
  for (;;) {
    const { data } = await api.GET("/runs/{runId}", { params: { path: { runId: started!.run.id } } });
    if (data && data.status !== "queued" && data.status !== "running") return data;
    if (Date.now() > deadline) throw new Error("federated run did not finish");
    await new Promise((r) => setTimeout(r, 300));
  }
}

describe("v1 criterion 2: federation through the API", () => {
  it("gives one BoQ from both models with no element measured twice by one rule", () => {
    expect(["complete", "needs_input"]).toContain(run.status);
    expect(lines.length).toBeGreaterThan(0);
    // a breakdown measures each part once (paint on each face of a wall, A-11): keyed by the part's name
    const pairs = lines.filter((l) => l.ruleKind === "item").flatMap((l) => l.trace.elements.map((e) => `${l.ruleId}|${e.guid}|${e.name}`));
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("counts the chimney that is in both models once, and measures the roof from the architecture model", () => {
    const chimney = lines.flatMap((l) => l.trace.elements).filter((e) => (e as { name?: string }).name === "house - chimney");
    expect(chimney).toHaveLength(1);
    const roofs = lines.filter((l) => l.ruleId === "roofs").reduce((sum, l) => sum + (l.quantity ?? 0), 0);
    expect(roofs).toBeCloseTo(53.61, 2);
  });

  it("asks no overlap or unmatched questions for these models", () => {
    expect(questions.filter((q) => q.kind === "overlap" || q.kind === "unmatched")).toEqual([]);
  });
});

/**
 * Review D-34: a model's scope is edited per BoQ (the Setup tab's "Edit scope" writes the revision's inputs). Leaving
 * the structural model's beams out changes that model's coverage; a scope the engine can't read is refused.
 */
describe("a model's scope edited in a BoQ (review D-34)", () => {
  it("leaving out a kind of element from one model changes the run's coverage", async () => {
    const api = client(owner.token);
    const { data: boq } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "Scoped", inputs: {} } });
    const revision = boq!.currentRevision;
    const models = revision.inputs.models.map(({ modelId, modelVersionId, discipline }) => ({ modelId, modelVersionId, discipline }));
    const refused = await api.PATCH("/revisions/{revisionId}", { params: { path: { revisionId: revision.id } }, body: { inputs: { models: models.map((m) => (m.discipline === "structure" ? { ...m, scope: { exclude: [{ ifcClas: "IfcBeam" }] } as never } : m)) } } });
    expect(refused.response.status).toBe(400);
    expect(refused.error).toMatchObject({ code: "invalid_scope" });
    const scoped = models.map((m) => (m.discipline === "structure" ? { ...m, scope: { exclude: [{ ifcClass: "IfcBeam" }] } } : m));
    expect((await api.PATCH("/revisions/{revisionId}", { params: { path: { revisionId: revision.id } }, body: { inputs: { models: scoped } } })).response.status).toBe(200);
    const after = await generate(api, revision.id);
    const report = (r: Schemas["Run"], discipline: string) => r.models!.find((m) => m.discipline === discipline)!;
    expect(report(run, "structure").excludedByScope).toBe(0);
    expect(report(after, "structure").excludedByScope).toBeGreaterThan(0);
    expect(report(after, "structure").taken).toBeLessThan(report(run, "structure").taken);
  }, 300_000);
});

/**
 * Review A-18: the same object in two models whose copies disagree is asked, not settled by model order. The
 * structural model is federated with a copy of itself (same GlobalIds) in which the inner wall's type has another
 * name: one non-blocking `duplicate_conflict` question; answering it with the other model's copy
 * measures that copy.
 */
describe("copies of one GlobalId that disagree (review A-18)", () => {
  const WALL = "37GxndZsXCwBzM0QrdRDLo";
  let api: ReturnType<typeof client>;
  let user: TestUser;
  let projectId: string;
  let revisionId: string;
  const wallModel = async (runId: string) => {
    const items = (await api.GET("/runs/{runId}/lines", { params: { path: { runId }, query: { include: "trace" } } })).data!.items;
    return [...new Set(items.filter((l) => l.ruleKind === "item").flatMap((l) => l.trace.elements)
      .filter((e) => e.guid === WALL).map((e) => (e as { model?: string }).model))];
  };

  beforeAll(async () => {
    // its own account and org: a plan's project limit applies per org
    user = await signUp("Federation copies", uniqueEmail("federation-copies"));
    api = client(user.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "Federation copies", slug: slug("fed-copies") } });
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org!.id } }, body: { name: "Two copies" } });
    expect(project, "project created").toBeDefined();
    projectId = project!.id;
    const text = await readFile(path.join(SAMPLES, "Building-Structural.ifc"), "utf8");
    // the inner wall's own type (IfcWallType 3sv$5PJEr5hP_mSgN$A$GJ, used by no other wall) gets another name
    const renamed = text.replace("IFCWALLTYPE('3sv$5PJEr5hP_mSgN$A$GJ',#1,'house - inner wall'", "IFCWALLTYPE('3sv$5PJEr5hP_mSgN$A$GJ',#1,'house - partition'");
    expect(renamed).not.toBe(text);
    for (const [name, discipline, body] of [["Structure", "structure", text], ["Architecture", "architecture", renamed]] as const) {
      const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name, discipline } });
      const version = await uploadVersion(user, model!.id, new TextEncoder().encode(body), `${name}.ifc`);
      expect((await waitForVersion(user, version.id)).status).toBe("ready");
    }
    const { data: boq } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "Copies", inputs: {} } });
    revisionId = boq!.currentRevision.id;
  }, 600_000);

  it("asks which copy to measure, and measures the copy the answer names", async () => {
    const first = await generate(api, revisionId);
    const asked = (await api.GET("/runs/{runId}/questions", { params: { path: { runId: first.id } } })).data!
      .filter((q) => q.kind === "duplicate_conflict");
    expect(asked.map((q) => q.id)).toEqual([`duplicate_conflict:${WALL}`]);
    const q = asked[0]!;
    expect(q.blocking).toBe(false);
    const options = (q.answer as { options: { value: string }[] }).options.map((o) => o.value);
    expect(options).toEqual(["architecture", "structure"]);
    const before = await wallModel(first.id);
    expect(before).toHaveLength(1);
    const other = options.find((o) => o !== q.suggestion)!;
    const res = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: { decisions: [{ questionId: q.id, kind: q.kind, answer: other }] } });
    expect(res.response.status).toBe(200);
    const second = await generate(api, revisionId);
    const after = await wallModel(second.id);
    expect(after).toHaveLength(1);
    expect(after[0]).not.toBe(before[0]);
    const again = (await api.GET("/runs/{runId}/questions", { params: { path: { runId: second.id } } })).data!.find((x) => x.id === q.id);
    expect(again?.decision?.answer).toBe(other);
  }, 600_000);
});

/**
 * Review A-19: an overlap between models blocks by default, so "complete" can't hide a double count. The
 * structural model is federated with a copy of itself under new GlobalIds whose scope takes the beams: both
 * models provide the beams, and the overlap question blocks until it is answered.
 */
describe("an overlap between models blocks (review A-19)", () => {
  const QUESTION = "overlap:architecture|structure:IfcBeam";
  let api: ReturnType<typeof client>;
  let user: TestUser;
  let projectId: string;
  let revisionId: string;

  beforeAll(async () => {
    // its own account and org: a plan's project limit applies per org
    user = await signUp("Federation overlap", uniqueEmail("federation-overlap"));
    api = client(user.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "Federation overlap", slug: slug("fed-overlap") } });
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org!.id } }, body: { name: "Overlap" } });
    expect(project, "project created").toBeDefined();
    projectId = project!.id;
    const text = await readFile(path.join(SAMPLES, "Building-Structural.ifc"), "utf8");
    // every rooted entity under a new GlobalId (as if another discipline modelled the same objects)
    const retagged = text.replace(/(=IFC[A-Z0-9]+\(')[0-9A-Za-z_$]{2}([0-9A-Za-z_$]{20}')/g, "$1ZZ$2");
    expect(retagged).not.toBe(text);
    const models: { name: string; discipline: string; body: string; scope?: Schemas["ModelCreate"]["scope"] }[] = [
      { name: "Frame", discipline: "structure", body: text },
      { name: "Frame copy", discipline: "architecture", body: retagged, scope: { include: [{ ifcClass: "IfcBeam" }] } },
    ];
    for (const { name, discipline, body, scope } of models) {
      const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name, discipline, ...(scope ? { scope } : {}) } });
      const version = await uploadVersion(user, model!.id, new TextEncoder().encode(body), `${name}.ifc`);
      expect((await waitForVersion(user, version.id)).status).toBe("ready");
    }
    const { data: boq } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "Overlap", inputs: {} } });
    revisionId = boq!.currentRevision.id;
  }, 600_000);

  it("keeps the run needing input until the overlap is answered", async () => {
    const first = await generate(api, revisionId);
    expect(first.status).toBe("needs_input");
    const overlap = (await api.GET("/runs/{runId}/questions", { params: { path: { runId: first.id } } })).data!.find((q) => q.id === QUESTION);
    expect(overlap?.blocking).toBe(true);
    const res = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: { decisions: [{ questionId: QUESTION, kind: "overlap", answer: "structure" }] } });
    expect(res.response.status).toBe(200);
    const second = await generate(api, revisionId);
    expect(second.stats?.blockingQuestions).toBe((first.stats?.blockingQuestions ?? 0) - 1);
  }, 600_000);
});
