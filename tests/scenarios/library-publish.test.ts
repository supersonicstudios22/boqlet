import { beforeAll, describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { client } from "../support/env";
import { duplexBytes, uploadVersion, waitForVersion } from "../support/models";
import { invitationToken } from "../support/mail";
import { allowSeats } from "../support/plans";
import { STUDIO_SLUG, signUp, uniqueEmail, user, type TestUser } from "../support/users";

/**
 * F10 §4 publish and §6 preview (FE-025): publishing needs a clean draft and a change note and makes
 * version n+1; BoQs pinned to a version keep it (BR-07); a preview runs the draft on the Duplex and
 * lists what changed against the published version (the "Preview" fake until EN-005).
 */

type PreviewResult = Schemas["PreviewResult"];
const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let ivana: TestUser;
let marko: TestUser;
let olivia: TestUser;
let studioId: string;
let asModelled: string;

const api = (u: TestUser) => client(u.token);

async function newPatch(name: string) {
  const { data, error } = await api(ivana).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "rule_set", name, start: { mode: "patch", fromVersionId: asModelled } } });
  expect(error).toBeUndefined();
  return data!;
}

async function draftDoc(presetId: string) {
  const preset = (await api(ivana).GET("/presets/{presetId}", { params: { path: { presetId } } })).data!;
  // A new draft starts from the latest version.
  const id = (preset.draft ?? preset.latestPublishedVersion)!.id;
  return (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: id } } })).data!.doc as Record<string, unknown>;
}

const saveParams = (presetId: string, params: Record<string, unknown>) =>
  draftDoc(presetId).then((doc) => api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId } }, body: { doc: { ...doc, params } } }));

const publish = (u: TestUser, presetId: string, changeNote: string) => api(u).POST("/presets/{presetId}/publish", { params: { path: { presetId } }, body: { changeNote } });

beforeAll(async () => {
  [ivana, marko, olivia] = await Promise.all([user("ivana"), user("marko"), user("olivia")]);
  const me = (await api(olivia).GET("/me")).data!;
  studioId = me.memberships.find((m) => m.org.slug === STUDIO_SLUG)!.org.id;
  const presets = (await api(olivia).GET("/orgs/{orgId}/presets", { params: { path: { orgId: studioId }, query: { kind: "rule_set", layer: "system" } } })).data!;
  asModelled = presets.find((p) => p.slug === "as-modelled")!.latestPublishedVersion!.id;
});

describe("F10 §4 publish", () => {
  it("needs a change note and a draft without problems; makes version n+1; older versions stay as they were", async () => {
    const preset = await newPatch(`Publish ${slug("p")}`);
    expect((await publish(ivana, preset.id, "  ")).response.status).toBe(400);
    expect((await publish(marko, preset.id, "Mine")).response.status).toBe(403);

    await saveParams(preset.id, { excavation_formula: { value: "1 +" } });
    const bad = await publish(ivana, preset.id, "Broken");
    expect(bad.response.status).toBe(409);
    expect(bad.error).toMatchObject({ code: "draft_has_problems" });

    await saveParams(preset.id, { window_measure: { value: "area" } });
    const v1 = await publish(ivana, preset.id, "Windows by area");
    expect(v1.response.status).toBe(200);
    expect(v1.data).toMatchObject({ number: 1, status: "published", changeNote: "Windows by area", publishedBy: { id: ivana.id } });
    const after = (await api(ivana).GET("/presets/{presetId}", { params: { path: { presetId: preset.id } } })).data!;
    expect(after.draft).toBeUndefined();
    expect(after.latestPublishedVersion).toMatchObject({ number: 1 });
    expect((await publish(ivana, preset.id, "Again")).error).toMatchObject({ code: "no_draft" });

    // A new draft starts from version 1; publishing it makes version 2 and leaves version 1 alone.
    const doc = (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: v1.data!.id } } })).data!.doc as Record<string, unknown>;
    await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: preset.id } }, body: { doc: { ...doc, params: { window_measure: { value: "area" }, lines_by_storey: { value: true } } } } });
    const v2 = await publish(ivana, preset.id, "Lines per storey");
    expect(v2.data).toMatchObject({ number: 2 });
    const old = (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: v1.data!.id } } })).data!;
    expect(old.doc).toEqual(doc);
    const versions = (await api(ivana).GET("/presets/{presetId}/versions", { params: { path: { presetId: preset.id } } })).data!;
    expect(versions.map((v) => v.number)).toEqual([2, 1]);
  });

  it("BR-07: a BoQ pinned to version 1 keeps it when version 2 is published; new projects' pickers see version 2", async () => {
    const preset = await newPatch(`Pinned ${slug("b")}`);
    await saveParams(preset.id, { window_measure: { value: "area" } });
    const published = await publish(ivana, preset.id, "First");
    expect(published.error).toBeUndefined();
    const v1 = published.data!;
    const created = await api(olivia).POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Pinned ${slug("p")}` } });
    expect(created.error).toBeUndefined();
    const project = created.data!;
    const boqRes = await api(olivia).POST("/projects/{projectId}/boqs", { params: { path: { projectId: project.id } }, body: { name: "Tender", inputs: { ruleSetVersionId: v1.id } } });
    expect(boqRes.error).toBeUndefined();
    const boq = boqRes.data!;
    await saveParams(preset.id, { window_measure: { value: "area" }, lines_by_storey: { value: true } });
    const v2 = (await publish(ivana, preset.id, "Second")).data!;
    const revision = (await api(olivia).GET("/revisions/{revisionId}", { params: { path: { revisionId: boq.currentRevision.id } } })).data!;
    expect(revision.inputs.ruleSetVersionId).toBe(v1.id);
    const listed = (await api(olivia).GET("/presets/{presetId}", { params: { path: { presetId: preset.id } } })).data!;
    expect(listed.latestPublishedVersion!.id).toBe(v2.id);
  });
});

describe("F10-AC7 clone", () => {
  it("'Based on it' stores only changes and follows the original's next version; an independent copy doesn't", async () => {
    const parent = await newPatch(`Original ${slug("o")}`);
    await saveParams(parent.id, { window_measure: { value: "area" } });
    const p1 = (await publish(ivana, parent.id, "First")).data!;
    const create = (mode: "patch" | "copy") => api(ivana).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "rule_set", name: `Clone ${mode} ${slug("c")}`, start: { mode, fromVersionId: p1.id } } });
    const based = (await create("patch")).data!;
    const copy = (await create("copy")).data!;
    const basedDraft = (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: based.draft!.id } } })).data!;
    expect((basedDraft.doc as { params: Record<string, unknown> }).params).toEqual({});
    expect(basedDraft.extendsVersionId).toBe(p1.id);
    const copyDraft = (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: copy.draft!.id } } })).data!;
    expect((copyDraft.doc as { params: Record<string, unknown> }).params).toMatchObject({ window_measure: { value: "area" } });

    // A second clone based on it is published as it is (it has no draft then).
    const followed = (await create("patch")).data!;
    expect((await publish(ivana, followed.id, "As the original")).response.status).toBe(200);

    // The original publishes version 2: its clones follow at once (P54 Q58, TF-140), a draft each that extends v2.
    await saveParams(parent.id, { window_measure: { value: "area" }, lines_by_storey: { value: true } });
    const p2 = (await publish(ivana, parent.id, "Second")).data!;
    const draftOf = async (presetId: string) => {
      const head = (await api(ivana).GET("/presets/{presetId}", { params: { path: { presetId } } })).data!;
      return (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: head.draft!.id } } })).data!;
    };
    expect((await draftOf(based.id)).extendsVersionId).toBe(p2.id);
    expect((await draftOf(followed.id)).extendsVersionId).toBe(p2.id);
    expect((await publish(ivana, followed.id, "Follows v2")).response.status).toBe(200);
    const saved = await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: based.id } }, body: { doc: basedDraft.doc } });
    expect(saved.data!.extendsVersionId).toBe(p2.id);
    expect(((saved.data!.flattened ?? (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: saved.data!.id } } })).data!.flattened) as { params: Record<string, { value: unknown }> }).params.lines_by_storey!.value).toBe(true);
    // The independent copy doesn't change.
    const copyAgain = (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: copy.draft!.id } } })).data!;
    expect((copyAgain.flattened as { params: Record<string, { value: unknown }> }).params.lines_by_storey!.value).toBe(false);
  });
});

describe("F10 §6 preview (fake until EN-005)", () => {
  let versionId: string;
  beforeAll(async () => {
    const project = (await api(olivia).POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Preview ${slug("p")}` } })).data!;
    const model = (await api(olivia).POST("/projects/{projectId}/models", { params: { path: { projectId: project.id } }, body: { name: "Architecture", discipline: "architecture" } })).data!;
    const version = await uploadVersion(olivia, model.id, await duplexBytes(), "Duplex_A.ifc");
    expect((await waitForVersion(olivia, version.id)).status).toBe("ready");
    versionId = version.id;
  }, 240_000);

  async function preview(presetId: string, otherInputs?: Schemas["RevisionInputsPartial"]): Promise<{ job: Schemas["Job"]; result: PreviewResult }> {
    const started = await api(olivia).POST("/presets/{presetId}/preview", { params: { path: { presetId } }, body: { modelVersionIds: [versionId], ...(otherInputs ? { otherInputs } : {}) } });
    expect(started.response.status, JSON.stringify(started.error)).toBe(202);
    expect(started.response.status).toBe(202);
    let job = started.data!;
    const deadline = Date.now() + 120_000;
    while (job.status === "queued" || job.status === "running") {
      if (Date.now() > deadline) throw new Error("preview still running");
      await new Promise((r) => setTimeout(r, 300));
      job = (await api(olivia).GET("/jobs/{jobId}", { params: { path: { jobId: job.id } } })).data!;
    }
    expect(job.status).toBe("succeeded");
    const res = await fetch((job.output as { previewResultUrl: string }).previewResultUrl);
    expect(res.ok).toBe(true);
    return { job, result: (await res.json()) as PreviewResult };
  }

  it("F10-AC1 / v1 criterion 7: three settings changed on As modelled show as changed lines against the published version", async () => {
    const preset = await newPatch(`Preview ${slug("r")}`);
    // Version 1 is As modelled unchanged; the draft changes three settings.
    await saveParams(preset.id, {});
    await publish(ivana, preset.id, "As modelled as it is");
    const doc = (await api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: (await api(ivana).GET("/presets/{presetId}", { params: { path: { presetId: preset.id } } })).data!.latestPublishedVersion!.id } } })).data!.doc as Record<string, unknown>;
    await api(ivana).PUT("/presets/{presetId}/draft", {
      params: { path: { presetId: preset.id } },
      body: { doc: { ...doc, params: { window_measure: { value: "area" }, wall_opening_mode: { value: "over_threshold" }, wall_opening_threshold: { value: 1 } } } },
    });
    const { job, result } = await preview(preset.id);
    expect(result.lines.length).toBeGreaterThan(10);
    expect(result.compare).toMatchObject({ versionNumber: 1 });
    expect(result.compare!.changed + result.compare!.added + result.compare!.removed).toBeGreaterThan(0);
    // Windows are measured in m² now.
    expect(result.changes.some((c) => c.after?.unit === "m2" && c.before?.unit !== "m2")).toBe(true);
    expect(job.output).toMatchObject({ lines: result.lines.length, compare: result.compare });
    // Nothing was stored as a run, and the preview counted as processing.
    const usage = (await api(olivia).GET("/orgs/{orgId}/usage", { params: { path: { orgId: studioId } } })).data!;
    expect(JSON.stringify(usage)).toContain("preview");
  }, 240_000);

  it("previews a patch with nothing published against the version it is based on, and refuses models it can't see", async () => {
    const preset = await newPatch(`Unpublished ${slug("u")}`);
    const { result } = await preview(preset.id);
    expect(result.compare).toMatchObject({ versionId: asModelled, presetName: "As modelled", added: 0, removed: 0, changed: 0 });
    expect(result.changes).toEqual([]);
    // Ivana edits the Library but isn't on this project.
    const outsider = await api(ivana).POST("/presets/{presetId}/preview", { params: { path: { presetId: preset.id } }, body: { modelVersionIds: [versionId] } });
    expect(outsider.response.status).toBe(404);
  }, 240_000);

  it("TF-133 (F16-AC2): a preview may use the caller's own drafts as the other inputs, as the setup wizard does", async () => {
    const rules = await newPatch(`Wizard rules ${slug("w")}`);
    const ruleDraft = (await api(olivia).GET("/presets/{presetId}", { params: { path: { presetId: rules.id } } })).data!.draft!.id;
    const codes = (await api(olivia).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "classification", name: `Wizard codes ${slug("c")}`, start: { mode: "empty" } } })).data!;
    const codesDraft = (await api(olivia).GET("/presets/{presetId}", { params: { path: { presetId: codes.id } } })).data!.draft!.id;
    expect((await preview(codes.id, { ruleSetVersionId: ruleDraft })).result.lines.length).toBeGreaterThan(10);
    const names = (await api(olivia).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "dictionary", name: `Wizard names ${slug("n")}`, start: { mode: "empty" } } })).data!;
    expect((await preview(names.id, { ruleSetVersionId: ruleDraft, classificationVersionIds: [codesDraft] })).result.lines.length).toBeGreaterThan(10);
  }, 240_000);
});

/**
 * Review A-43 (LEAD-001): a draft records the version it started from. A version published past it (a promoted
 * name answer) is merged into a dictionary draft when it is published; a rule-set draft is refused
 * `draft_stale` until it is rebased on the latest version.
 */
describe("A-43 stale drafts", () => {
  const head = (presetId: string) => api(ivana).GET("/presets/{presetId}", { params: { path: { presetId } } }).then((r) => r.data!);
  const versionDoc = (presetVersionId: string) => api(ivana).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId } } }).then((r) => r.data!);
  const entryIds = (doc: unknown) => (((doc as { entries?: { id: string }[] }).entries) ?? []).map((e) => e.id);

  it("publishing a dictionary draft opened before a promotion keeps the promoted entry and says what it merged", async () => {
    const created = await api(ivana).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "dictionary", name: `Firm names ${slug("d")}`, start: { mode: "empty" } } });
    expect(created.error).toBeUndefined();
    const dict = created.data!;
    expect((await publish(ivana, dict.id, "Start")).error).toBeUndefined();
    const v1 = (await head(dict.id)).latestPublishedVersion!;
    const v1doc = (await versionDoc(v1.id)).doc as Record<string, unknown>;
    const own = { id: "lib-entry-1", term: "space.kitchen", field: "space_name", match: { exact: "Kueche" }, source: "user", caseSensitive: true };
    const saved = await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: [own] } } });
    expect(saved.data).toMatchObject({ status: "draft", baseVersionId: v1.id, baseNumber: 1 });

    // An answer in a project, promoted by the owner: version 2, published past the open draft.
    const project = (await api(olivia).POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Stale ${slug("p")}` } })).data!;
    const answered = await api(olivia).POST("/projects/{projectId}/decisions", { params: { path: { projectId: project.id } }, body: { decisions: [{ questionId: "name:space_name:Roof", kind: "unknown_name", answer: "space.bedroom" }], addToProjectDictionary: false } });
    expect(answered.error).toBeUndefined();
    const decision = answered.data!.decisions.find((d) => d.questionId === "name:space_name:Roof")!;
    const promoted = await api(olivia).POST("/decisions/{decisionId}/promote", { params: { path: { decisionId: decision.id } }, body: { dictionaryPresetId: dict.id } });
    expect(promoted.error).toBeUndefined();
    expect(promoted.data!.number).toBe(2);
    const promotedIds = entryIds(promoted.data!.doc);
    expect(promotedIds).toHaveLength(1);

    // The open draft got the entry too (its ETag moved), and it still starts from version 1.
    const behind = await head(dict.id);
    expect(behind.draft).toMatchObject({ baseNumber: 1 });
    expect(behind.draft!.etag).not.toBe(saved.data!.etag);
    expect(entryIds((await versionDoc(behind.draft!.id)).doc).sort()).toEqual(["lib-entry-1", promotedIds[0]].sort());

    const v3 = await publish(ivana, dict.id, "Add Kueche");
    expect(v3.error).toBeUndefined();
    expect(v3.data!.number).toBe(3);
    expect(entryIds(v3.data!.doc).sort()).toEqual(["lib-entry-1", promotedIds[0]].sort());
    expect(v3.data!.merged).toContain("field:version");
  });

  it("an entry the draft and a promotion changed differently is refused draft_stale until rebased; keep mine or take theirs", async () => {
    const dict = (await api(ivana).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "dictionary", name: `Firm names ${slug("d")}`, start: { mode: "empty" } } })).data!;
    expect((await publish(ivana, dict.id, "Start")).error).toBeUndefined();
    const v1doc = (await versionDoc((await head(dict.id)).latestPublishedVersion!.id)).doc as Record<string, unknown>;
    const id = "answer:space_name:Attic";
    const mine = { id, term: "space.kitchen", field: "space_name", match: { exact: "Attic" }, source: "user", caseSensitive: true };
    const project = (await api(olivia).POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Stale ${slug("p")}` } })).data!;
    const promoteAttic = async () => {
      const answered = await api(olivia).POST("/projects/{projectId}/decisions", { params: { path: { projectId: project.id } }, body: { decisions: [{ questionId: "name:space_name:Attic", kind: "unknown_name", answer: "space.bedroom" }], addToProjectDictionary: false } });
      const decision = answered.data!.decisions.find((d) => d.questionId === "name:space_name:Attic")!;
      return api(olivia).POST("/decisions/{decisionId}/promote", { params: { path: { decisionId: decision.id } }, body: { dictionaryPresetId: dict.id } });
    };
    await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: [mine] } } });
    expect((await promoteAttic()).data!.number).toBe(2);
    // Ivana's tab saves over the draft (overwrite after draft_conflict) with her own value for the same entry.
    await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: [mine] } } });
    const refused = await publish(ivana, dict.id, "Kitchen");
    expect(refused.response.status).toBe(409);
    expect(refused.error).toMatchObject({ code: "draft_stale", details: { baseNumber: 1, latestNumber: 2, conflicts: [`entries:${id}`] } });

    const theirs = await api(ivana).POST("/presets/{presetId}/draft/rebase", { params: { path: { presetId: dict.id } }, body: { keep: "theirs" } });
    expect(theirs.error).toBeUndefined();
    expect(theirs.data).toMatchObject({ baseNumber: 2 });
    expect(((theirs.data!.doc as { entries: { id: string; term: string }[] }).entries).find((e) => e.id === id)!.term).toBe("space.bedroom");

    // Again behind (a second promotion is the same entry: nothing new), then rebase keeping mine by choice.
    await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: [mine] } } });
    expect((await head(dict.id)).draft!.baseNumber).toBe(2);
    const v3 = await publish(ivana, dict.id, "Kitchen after all");
    expect(v3.error).toBeUndefined();
    expect(((v3.data!.doc as { entries: { id: string; term: string }[] }).entries).find((e) => e.id === id)!.term).toBe("space.kitchen");
    expect(v3.data!.merged ?? []).toEqual([]);
  });

  it("rebase choices settle each conflict; a draft that is not behind comes back unchanged", async () => {
    const dict = (await api(ivana).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "dictionary", name: `Firm names ${slug("d")}`, start: { mode: "empty" } } })).data!;
    expect((await publish(ivana, dict.id, "Start")).error).toBeUndefined();
    const v1doc = (await versionDoc((await head(dict.id)).latestPublishedVersion!.id)).doc as Record<string, unknown>;
    const id = "answer:space_name:Loft";
    const mine = { id, term: "space.kitchen", field: "space_name", match: { exact: "Loft" }, source: "user", caseSensitive: true };
    const fresh = await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: [mine] } } });
    const same = await api(ivana).POST("/presets/{presetId}/draft/rebase", { params: { path: { presetId: dict.id } }, body: { keep: "theirs" } });
    expect(same.data).toMatchObject({ etag: fresh.data!.etag, baseNumber: 1 });
    const project = (await api(olivia).POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Stale ${slug("p")}` } })).data!;
    const answered = await api(olivia).POST("/projects/{projectId}/decisions", { params: { path: { projectId: project.id } }, body: { decisions: [{ questionId: "name:space_name:Loft", kind: "unknown_name", answer: "space.bedroom" }], addToProjectDictionary: false } });
    const decision = answered.data!.decisions.find((d) => d.questionId === "name:space_name:Loft")!;
    expect((await api(olivia).POST("/decisions/{decisionId}/promote", { params: { path: { decisionId: decision.id } }, body: { dictionaryPresetId: dict.id } })).error).toBeUndefined();
    await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: [mine] } } });
    const kept = await api(ivana).POST("/presets/{presetId}/draft/rebase", { params: { path: { presetId: dict.id } }, body: { keep: "theirs", choices: { [`entries:${id}`]: "mine" } } });
    expect(((kept.data!.doc as { entries: { id: string; term: string }[] }).entries).find((e) => e.id === id)!.term).toBe("space.kitchen");
    expect((await publish(ivana, dict.id, "Mine")).error).toBeUndefined();
    // Only library editors rebase an org preset.
    expect((await api(marko).POST("/presets/{presetId}/draft/rebase", { params: { path: { presetId: dict.id } }, body: { keep: "mine" } })).response.status).toBe(403);
  });

  it("E-36: the rebase's conflicts are listed with both values; one entry keeps the draft's, another takes the latest's", async () => {
    const dict = (await api(ivana).POST("/orgs/{orgId}/presets", { params: { path: { orgId: studioId } }, body: { kind: "dictionary", name: `Firm names ${slug("d")}`, start: { mode: "empty" } } })).data!;
    expect((await publish(ivana, dict.id, "Start")).error).toBeUndefined();
    const v1doc = (await versionDoc((await head(dict.id)).latestPublishedVersion!.id)).doc as Record<string, unknown>;
    const names = ["Garret", "Scullery"];
    const own = names.map((name) => ({ id: `answer:space_name:${name}`, term: "space.kitchen", field: "space_name", match: { exact: name }, source: "user", caseSensitive: true }));
    const rebaseOf = async () => (await api(ivana).GET("/presets/{presetId}/draft/rebase", { params: { path: { presetId: dict.id } } })).data!;
    await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: own } } });
    expect(await rebaseOf()).toMatchObject({ behind: false, conflicts: [] });

    const project = (await api(olivia).POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Rebase ${slug("p")}` } })).data!;
    const answered = await api(olivia).POST("/projects/{projectId}/decisions", {
      params: { path: { projectId: project.id } },
      body: { decisions: names.map((name) => ({ questionId: `name:space_name:${name}`, kind: "unknown_name" as const, answer: "space.bedroom" })), addToProjectDictionary: false },
    });
    const ids = answered.data!.decisions.filter((d) => d.questionId.startsWith("name:space_name:")).map((d) => d.id);
    for (const decisionId of ids) expect((await api(olivia).POST("/decisions/{decisionId}/promote", { params: { path: { decisionId } }, body: { dictionaryPresetId: dict.id } })).error).toBeUndefined();
    // The draft's own values again for both entries (a tab that saved over the promotions).
    await api(ivana).PUT("/presets/{presetId}/draft", { params: { path: { presetId: dict.id } }, body: { doc: { ...v1doc, entries: own } } });

    const info = await rebaseOf();
    expect(info).toMatchObject({ behind: true, baseNumber: 1 });
    expect(info.conflicts.map((c) => c.key).sort()).toEqual(own.map((e) => `entries:${e.id}`).sort());
    const garret = info.conflicts.find((c) => c.key === `entries:${own[0]!.id}`)!;
    expect(garret.mine).toMatchObject({ term: "space.kitchen" });
    expect(garret.theirs).toMatchObject({ term: "space.bedroom" });
    // Viewers of the preset may read this; only library editors rebase.
    expect((await api(marko).GET("/presets/{presetId}/draft/rebase", { params: { path: { presetId: dict.id } } })).response.status).toBe(200);

    const rebased = await api(ivana).POST("/presets/{presetId}/draft/rebase", {
      params: { path: { presetId: dict.id } },
      body: { keep: "mine", choices: { [`entries:${own[0]!.id}`]: "mine", [`entries:${own[1]!.id}`]: "theirs" } },
    });
    const terms = Object.fromEntries((rebased.data!.doc as { entries: { id: string; term: string }[] }).entries.map((e) => [e.id, e.term]));
    expect(terms[own[0]!.id]).toBe("space.kitchen");
    expect(terms[own[1]!.id]).toBe("space.bedroom");
    expect(await rebaseOf()).toMatchObject({ behind: false, conflicts: [] });
  });
});

describe("library changes need approval (review D-27, LEAD-008)", () => {
  it("with the setting on, a company preset is published only when a second person approves it; a promotion becomes a proposal", async () => {
    const owner = await signUp("Approval Owner", uniqueEmail("lead008"));
    const api = client(owner.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "Approval Firm", slug: slug("lead008") } });
    const firm = org!.id;
    await allowSeats(firm);
    const join = async (name: string) => {
      const email = uniqueEmail("lead008-lib");
      await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: firm } }, body: { email, role: "library_editor" } });
      const person = await signUp(name, email);
      await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
      return person;
    };
    const lena = await join("Lena Library");
    const luka = await join("Luka Library");
    const setting = await api.PATCH("/orgs/{orgId}", { params: { path: { orgId: firm } }, body: { settings: { libraryApproval: true } } });
    expect(setting.response.status, JSON.stringify(setting.error)).toBe(200);
    expect(setting.data!.settings.libraryApproval).toBe(true);

    // Lena's draft can't be published by her alone.
    const { data: preset } = await client(lena.token).POST("/orgs/{orgId}/presets", { params: { path: { orgId: firm } }, body: { kind: "dictionary", name: "Firm names", start: { mode: "empty" } } });
    const presetId = preset!.id;
    expect(preset!.permissions).toMatchObject({ publish: false, submit: true, approve: false });
    expect((await client(lena.token).POST("/presets/{presetId}/publish", { params: { path: { presetId } }, body: { changeNote: "Alone" } })).error).toMatchObject({ code: "library_approval_required" });
    const submitted = await client(lena.token).POST("/presets/{presetId}/submit", { params: { path: { presetId } }, body: { changeNote: "First names" } });
    expect(submitted.response.status, JSON.stringify(submitted.error)).toBe(200);
    expect(submitted.data).toMatchObject({ status: "draft", changeNote: "First names", submittedBy: { name: "Lena Library" } });
    // Submitted: read-only until approved or sent back; she can't approve it herself.
    const doc = submitted.data!.doc as Record<string, unknown>;
    expect((await client(lena.token).PUT("/presets/{presetId}/draft", { params: { path: { presetId } }, body: { doc } })).error).toMatchObject({ code: "draft_submitted" });
    expect((await client(lena.token).POST("/presets/{presetId}/approve", { params: { path: { presetId } } })).error).toMatchObject({ code: "four_eyes" });
    const notices = async (u: TestUser, kind: string) => (await client(u.token).GET("/notifications", {})).data!.items.filter((n) => n.kind === kind);
    expect((await notices(luka, "preset.submitted")).length).toBe(1);

    // Luka sends it back; Lena is told and can edit again.
    expect((await client(luka.token).GET("/presets/{presetId}", { params: { path: { presetId } } })).data!.permissions).toMatchObject({ approve: true });
    const back = await client(luka.token).POST("/presets/{presetId}/return", { params: { path: { presetId } }, body: { comment: "Add the window names" } });
    expect(back.response.status).toBe(200);
    expect(back.data!.submittedBy).toBeUndefined();
    expect((await notices(lena, "preset.changes_requested"))[0]!.params).toMatchObject({ by: "Luka Library", comment: "Add the window names" });
    expect((await client(lena.token).PUT("/presets/{presetId}/draft", { params: { path: { presetId } }, body: { doc } })).response.status).toBe(200);

    // Submitted again and approved by Luka: version 1 is published, by him, with her note.
    expect((await client(lena.token).POST("/presets/{presetId}/submit", { params: { path: { presetId } }, body: { changeNote: "First names, windows too" } })).response.status).toBe(200);
    const approved = await client(luka.token).POST("/presets/{presetId}/approve", { params: { path: { presetId } } });
    expect(approved.response.status, JSON.stringify(approved.error)).toBe(200);
    expect(approved.data).toMatchObject({ status: "published", number: 1, changeNote: "First names, windows too", publishedBy: { name: "Luka Library" } });
    expect((await notices(lena, "preset.approved")).length).toBe(1);
    const audit = (await api.GET("/orgs/{orgId}/audit", { params: { path: { orgId: firm }, query: { entityType: "preset" } } })).data!.items.map((e) => e.action);
    expect(audit).toEqual(expect.arrayContaining(["preset.submitted", "preset.changes_requested", "preset.approved", "preset.published"]));

    // A promotion becomes a proposal, accepted by someone other than its proposer.
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: firm } }, body: { name: "House" } });
    await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId: project!.id } }, body: { decisions: [{ questionId: "name:material:Window Frame", kind: "unknown_name", answer: "timber" }], addToProjectDictionary: false } });
    const decision = (await api.GET("/projects/{projectId}/decisions", { params: { path: { projectId: project!.id } } })).data![0]!;
    expect((await api.POST("/decisions/{decisionId}/promote", { params: { path: { decisionId: decision.id } }, body: { dictionaryPresetId: presetId } })).error).toMatchObject({ code: "library_approval_required" });
    const proposal = (await api.POST("/decisions/{decisionId}/propose", { params: { path: { decisionId: decision.id } }, body: {} })).data!;
    expect((await api.POST("/decision-proposals/{proposalId}/accept", { params: { path: { proposalId: proposal.id } }, body: { dictionaryPresetId: presetId } })).error).toMatchObject({ code: "four_eyes" });
    const accepted = await client(lena.token).POST("/decision-proposals/{proposalId}/accept", { params: { path: { proposalId: proposal.id } }, body: { dictionaryPresetId: presetId } });
    expect(accepted.response.status, JSON.stringify(accepted.error)).toBe(200);

    // With the setting off, publishing is direct again.
    await api.PATCH("/orgs/{orgId}", { params: { path: { orgId: firm } }, body: { settings: { libraryApproval: false } } });
    expect((await client(lena.token).GET("/presets/{presetId}", { params: { path: { presetId } } })).data!.permissions).toMatchObject({ publish: true, submit: false });
    expect((await client(lena.token).POST("/presets/{presetId}/submit", { params: { path: { presetId } }, body: { changeNote: "x" } })).error).toMatchObject({ code: "library_approval_off" });
  }, 120_000);
});
