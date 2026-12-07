import { beforeAll, describe, expect, it } from "vitest";
import { client } from "../support/env";
import { duplexBytes, uploadVersion, waitForVersion } from "../support/models";
import { STUDIO_SLUG, signUp, uniqueEmail, user, type TestUser } from "../support/users";

/** F03 models and versions, and the ModelVersion and Job state machines, through the API only. */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let owner: TestUser;
let projectId: string;
let readyVersion: { id: string; modelId: string };

async function newModel(name = "Architecture") {
  const { data, response } = await client(owner.token).POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name, discipline: "detect" } });
  expect(response.status).toBe(201);
  return data!;
}

beforeAll(async () => {
  owner = await signUp("Model Owner", uniqueEmail("models"));
  const { data: org } = await client(owner.token).POST("/orgs", { body: { name: "Models Firm", slug: slug("models") } });
  const { data: project } = await client(owner.token).POST("/orgs/{orgId}/projects", { params: { path: { orgId: org!.id } }, body: { name: "Duplex" } });
  projectId = project!.id;
});

describe("ModelVersion: upload, parse, ready (F03)", () => {
  it("F03-AC1 awaiting_upload → queued → processing → ready, with the input-check summary and a succeeded parse job", async () => {
    const model = await newModel();
    const bytes = await duplexBytes();
    const completed = await uploadVersion(owner, model.id, bytes, "Ifc2x3_Duplex_Architecture.ifc");
    expect(["queued", "processing", "ready"]).toContain(completed.status);
    expect(completed.parseJobId).toBeTruthy();
    const ready = await waitForVersion(owner, completed.id);
    expect(ready.status).toBe("ready");
    expect(ready.summary!.ifcSchema).toBe("IFC2X3");
    expect(ready.summary!.elementCount).toBeGreaterThan(100);
    expect(ready.summary!.byClass.IfcWall ?? ready.summary!.byClass.IfcWallStandardCase).toBeGreaterThan(0);
    expect(Array.isArray(ready.summary!.checkDetails)).toBe(true);
    const job = await client(owner.token).GET("/jobs/{jobId}", { params: { path: { jobId: completed.parseJobId! } } });
    expect(job.data).toMatchObject({ type: "parse", status: "succeeded" });
    // "detect" takes the first version's discipline guess (F03 §1).
    const { data: after } = await client(owner.token).GET("/models/{modelId}", { params: { path: { modelId: model.id } } });
    expect(after!.discipline).not.toBe("detect");
    expect(after!.latestVersion!.id).toBe(ready.id);
    readyVersion = { id: ready.id, modelId: model.id };
  });

  it("F03-AC3 a non-IFC file fails with not_ifc, nothing is queued, and it can't be retried", async () => {
    const model = await newModel("Notes");
    const version = await uploadVersion(owner, model.id, new TextEncoder().encode("hello, not a model"), "notes.ifc");
    expect(version.status).toBe("failed");
    expect(version.error).toMatchObject({ code: "not_ifc", details: { retryable: false } }); // TF-020
    // QA BUG-063: the refusal is a failed parse job that never ran (for "Needs you"), not a queued one.
    const refusal = await client(owner.token).GET("/jobs/{jobId}", { params: { path: { jobId: version.parseJobId! } } });
    expect(refusal.data).toMatchObject({ type: "parse", status: "failed", error: { code: "not_ifc" } });
    const retry = await client(owner.token).POST("/model-versions/{versionId}/retry", { params: { path: { versionId: version.id } } });
    expect(retry.response.status).toBe(409);
  });

  it("F03-AC4 identical content in the org is parsed once (two versions, one job)", async () => {
    expect(readyVersion).toBeDefined();
    const bytes = await duplexBytes();
    const again = await uploadVersion(owner, readyVersion.modelId, bytes, "Ifc2x3_Duplex_Architecture.ifc");
    expect(again.status).toBe("ready");
    expect(again.parseJobId).toBeNull();
    expect(again.number).toBe(2);
    expect(again.identicalToVersion).toBe(1);
    const other = await newModel("Copy elsewhere");
    const elsewhere = await uploadVersion(owner, other.id, bytes, "copy.ifc");
    expect(elsewhere).toMatchObject({ status: "ready", parseJobId: null });
  });

  it("F03-AC6 a file over the plan's maxModelVersionMb is refused when the version is created", async () => {
    const model = await newModel("Huge");
    const res = await client(owner.token).POST("/models/{modelId}/versions", { params: { path: { modelId: model.id } }, body: { fileName: "huge.ifc", sizeBytes: 60 * 1024 * 1024 } });
    expect(res.response.status).toBe(402);
    expect(res.error).toMatchObject({ code: "limit_reached", details: { limit: "maxModelVersionMb", max: 50 } });
  });

  it("the names preview lists the model's names and how the dictionaries resolve them", async () => {
    expect(readyVersion).toBeDefined();
    const { data, response, error } = await client(owner.token).POST("/model-versions/{versionId}/names", { params: { path: { versionId: readyVersion.id } }, body: {} });
    expect(response.status, JSON.stringify(error)).toBe(200);
    expect(data!.names.length).toBeGreaterThan(0);
    expect(data!.names[0]).toHaveProperty("raw");
  });

  it("the scope dialog's preview counts what each rule selects, by class; a rule that selects nothing says 0 (review E-32)", async () => {
    expect(readyVersion).toBeDefined();
    const preview = (scope: object, token = owner.token) =>
      client(token).POST("/model-versions/{versionId}/scope-preview", { params: { path: { versionId: readyVersion.id } }, body: { scope: scope as never } });
    const { data, response, error } = await preview({
      exclude: [{ ifcClass: "IfcWindow" }, { field: "material", op: "under", value: "no.such.term" }, { field: "material", op: "sounds_like", value: "x" }],
      include: [{ any: [{ ifcClass: "IfcDoor" }, { ifcClass: "IfcWindow" }] }],
    });
    expect(response.status, JSON.stringify(error)).toBe(200);
    expect(data!.elements).toBeGreaterThan(100);
    const [windows, nothing, refused] = data!.exclude;
    expect(windows!.count).toBeGreaterThan(0);
    expect(windows!.classes).toEqual([{ ifcClass: "IfcWindow", count: windows!.count }]);
    expect(nothing).toEqual({ count: 0, classes: [] });
    expect(refused!.problem).toBeTruthy();
    expect(data!.include[0]!.count).toBeGreaterThan(windows!.count!);
    expect(data!.include[0]!.classes!.map((c) => c.ifcClass).sort()).toEqual(["IfcDoor", "IfcWindow"]);
    // Someone outside the org: the version doesn't exist for them.
    const stranger = await signUp("Scope Stranger", uniqueEmail("scope-stranger"));
    expect((await preview({ exclude: [{ ifcClass: "IfcWindow" }] }, stranger.token)).response.status).toBe(404);
  });

  it("an unsaved dictionary's patterns run on RE2: a catastrophic one answers at once, a look-ahead is refused (review A-35)", async () => {
    const draft = (regex: string) => ({
      schemaVersion: "1.0", id: "draft-a35", name: "Draft", version: "0.1.0", layer: "project" as const,
      entries: [{ id: "evil", field: "material" as const, match: { regex }, term: "concrete", source: "user" as const }],
    });
    const names = (regex: string) => client(owner.token).POST("/model-versions/{versionId}/names", {
      params: { path: { versionId: readyVersion.id } }, body: { draftDictionaries: [draft(regex) as never] } });
    const started = Date.now();
    const evil = await names("(.|.)*X");
    expect(evil.response.status, JSON.stringify(evil.error)).toBe(200);
    expect(Date.now() - started).toBeLessThan(10_000);       // Python `re` took minutes per 40-character name
    const refused = await names("(?=beton)b");
    expect(refused.response.status).toBe(400);
    expect(refused.error).toMatchObject({ code: "engine_input" });
    expect(JSON.stringify(refused.error)).toContain("look-arounds");
  });
});

describe("models: permissions", () => {
  it("a viewer sees models but can't add one", async () => {
    const olivia = await user("olivia");
    const victor = await user("victor");
    const { data: me } = await client(olivia.token).GET("/me");
    const studio = me!.memberships.find((m) => m.org.slug === STUDIO_SLUG)!.org;
    const { data: projects } = await client(olivia.token).GET("/orgs/{orgId}/projects", { params: { path: { orgId: studio.id } } });
    const duplex = projects!.find((p) => p.name === "Duplex")!;
    expect((await client(victor.token).GET("/projects/{projectId}/models", { params: { path: { projectId: duplex.id } } })).response.status).toBe(200);
    const denied = await client(victor.token).POST("/projects/{projectId}/models", { params: { path: { projectId: duplex.id } }, body: { name: "Nope" } });
    expect(denied.response.status).toBe(403);
  });
});
