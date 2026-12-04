import { beforeAll, describe, expect, it } from "vitest";
import type { Schemas } from "@ifc-boq/api";
import { client, ROOT_URL, authentication } from "../support/env";
import { allowProjects, allowSeats } from "../support/plans";
import { invitationToken } from "../support/mail";
import { duplexBytes, uploadVersion, waitForVersion } from "../support/models";
import { signUp, uniqueEmail, type TestUser } from "../support/users";

/**
 * F05 questions and decisions (FE-010) on the Duplex. A BoQ without dictionaries leaves the
 * materials and wall types unnamed, so the run needs input: 33 blocking name questions.
 */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let owner: TestUser;
let orgId: string;
let projectId: string;
let boq: Schemas["Boq"];
let first: Schemas["Run"];
/** The answers that also went to the project dictionary. */
let inDictionary: string[] = [];

type Api = ReturnType<typeof client>;

async function finished(api: Api, runId: string) {
  const deadline = Date.now() + 120_000;
  for (;;) {
    const { data } = await api.GET("/runs/{runId}", { params: { path: { runId } } });
    if (data && data.status !== "queued" && data.status !== "running") return data;
    if (Date.now() > deadline) throw new Error("run did not finish");
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function generate(api: Api) {
  const { data } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: boq.currentRevision.id } } });
  return finished(api, data!.run.id);
}

const questionsOf = async (api: Api, runId: string) => (await api.GET("/runs/{runId}/questions", { params: { path: { runId } } })).data!;
const cardBlocking = async (api: Api) => (await api.GET("/orgs/{orgId}/projects", { params: { path: { orgId } } })).data!.find((p) => p.id === projectId)!.counts!.blockingQuestions;
const pendingChanges = async (api: Api) => (await api.GET("/boqs/{boqId}", { params: { path: { boqId: boq.id } } })).data!.currentRevision.pendingChanges;

/** The first term of each category (any term answers a name question). */
async function firstTerms(api: Api) {
  const { data } = await api.GET("/orgs/{orgId}/terms", { params: { path: { orgId } } });
  const out = new Map<string, string>();
  for (const t of data!) if (!out.has(t.category)) out.set(t.category, t.id);
  return out;
}

beforeAll(async () => {
  owner = await signUp("Questions Owner", uniqueEmail("questions"));
  const api = client(owner.token);
  const { data: org } = await api.POST("/orgs", { body: { name: "Questions Firm", slug: slug("questions") } });
  orgId = org!.id;
  const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name: "Duplex" } });
  projectId = project!.id;
  const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId } }, body: { name: "Architecture", discipline: "architecture" } });
  const version = await uploadVersion(owner, model!.id, await duplexBytes(), "Ifc2x3_Duplex_Architecture.ifc");
  expect((await waitForVersion(owner, version.id)).status).toBe("ready");
  const { data } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "Unnamed", inputs: { dictionaryVersionIds: [] } } });
  boq = data!;
  first = await generate(api);
}, 240_000);

describe("questions of a run (F05 §1)", () => {
  it("lists every open question, unanswered and blocking first, none answered yet", async () => {
    expect(first.status).toBe("needs_input");
    const questions = await questionsOf(client(owner.token), first.id);
    expect(questions.length).toBe(first.stats!.questions);
    const blocking = questions.filter((q) => q.blocking);
    expect(blocking.length).toBe(first.stats!.blockingQuestions);
    expect(blocking.length).toBeGreaterThanOrEqual(10);
    expect(questions.slice(0, blocking.length).every((q) => q.blocking)).toBe(true);
    expect(questions.every((q) => !q.decision && q.answeredAfterRun === false)).toBe(true);
    expect(blocking.every((q) => q.kind === "unknown_name" && q.answer.kind === "term")).toBe(true);
    // The project card counts them (F02).
    expect(await cardBlocking(client(owner.token))).toBe(blocking.length);
  });
});

describe("answering (F05 §2, §3)", () => {
  it("bulk-answers 10 names in one request; the run doesn't change until regenerated", async () => {
    const api = client(owner.token);
    const terms = await firstTerms(api);
    const questions = await questionsOf(api, first.id);
    const ten = questions.filter((q) => q.blocking && q.answer.kind === "term" && q.answer.category === "material").slice(0, 10);
    expect(ten).toHaveLength(10);
    inDictionary = ten.map((q) => q.id);
    const { data, response } = await api.POST("/projects/{projectId}/decisions", {
      params: { path: { projectId } },
      body: { decisions: ten.map((q) => ({ questionId: q.id, kind: q.kind, answer: terms.get("material")! })) },
    });
    expect(response.status).toBe(200);
    expect(data!.decisions).toHaveLength(10);
    expect(data!.reopenedRevisions).toEqual([]);

    const after = await questionsOf(api, first.id);
    const answered = after.filter((q) => q.decision);
    expect(answered.map((q) => q.id).sort()).toEqual(ten.map((q) => q.id).sort());
    expect(answered.every((q) => q.answeredAfterRun && q.decision!.answer === terms.get("material"))).toBe(true);
    expect(await cardBlocking(api)).toBe(first.stats!.blockingQuestions! - 10);
    // Answered rows sort after the open ones.
    expect(after.slice(-10).every((q) => q.decision)).toBe(true);
    // The answers wait for a regenerate; the project dictionary moved too (F05 §5).
    expect(await pendingChanges(api)).toEqual(expect.arrayContaining(["decisions", "inputs.dictionaries"]));
    const decisions = (await api.GET("/projects/{projectId}/decisions", { params: { path: { projectId } } })).data!;
    expect(decisions).toHaveLength(10);
    expect(decisions.every((d) => d.usedByLatestRuns === false && d.answerType?.kind === "term")).toBe(true);
  });

  it("answering every blocking question and regenerating gives a complete run (F05 AC1)", async () => {
    const api = client(owner.token);
    const terms = await firstTerms(api);
    const open = (await questionsOf(api, first.id)).filter((q) => q.blocking && !q.decision);
    const { response } = await api.POST("/projects/{projectId}/decisions", {
      params: { path: { projectId } },
      body: {
        decisions: open.map((q) => ({ questionId: q.id, kind: q.kind, answer: terms.get(q.answer.kind === "term" ? (q.answer.category ?? "material") : "material")! })),
        addToProjectDictionary: false,
      },
    });
    expect(response.status).toBe(200);
    const second = await generate(api);
    expect(second.status).toBe("complete");
    expect(second.stats!.blockingQuestions).toBe(0);
    // Every decision the run used is counted (review A-06), not only answers to questions it raised.
    expect(second.stats!.decisionsApplied).toBeGreaterThanOrEqual(open.length);
    expect(await pendingChanges(api)).toEqual([]);

    // The new run lists the answered questions with their answers, not as changed after the run.
    const questions = await questionsOf(api, second.id);
    const answered = questions.filter((q) => q.decision);
    expect(answered.length).toBe(first.stats!.blockingQuestions);
    expect(answered.every((q) => !q.answeredAfterRun)).toBe(true);
    const decisions = (await api.GET("/projects/{projectId}/decisions", { params: { path: { projectId } } })).data!;
    expect(decisions.every((d) => d.usedByLatestRuns)).toBe(true);
  }, 180_000);

  it("dismisses an informative question with null (leave it), and the next run doesn't ask it", async () => {
    const api = client(owner.token);
    const run = (await api.GET("/boqs/{boqId}", { params: { path: { boqId: boq.id } } })).data!.currentRevision.currentRun!;
    const info = (await questionsOf(api, run.id)).find((q) => !q.blocking && !q.decision)!;
    expect(info).toBeTruthy();
    const bad = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: { decisions: [{ questionId: info.id, kind: info.kind, answer: 42 }] } });
    expect(bad.response.status).toBe(400);
    const dismissed = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: { decisions: [{ questionId: info.id, kind: info.kind, answer: null }] } });
    expect(dismissed.response.status, JSON.stringify(dismissed.error)).toBe(200);
    expect(await pendingChanges(api)).toContain("decisions");
    const next = await generate(api);
    const row = (await questionsOf(api, next.id)).find((q) => q.id === info.id)!;
    expect(row.decision?.answer).toBeNull();
    expect(next.stats!.questions).toBe(run.stats!.questions! - 1);
  }, 180_000);

  it("clearing an answer is pending until the next run, which asks again", async () => {
    const api = client(owner.token);
    const decisions = (await api.GET("/projects/{projectId}/decisions", { params: { path: { projectId }, query: { kind: "unknown_name" } } })).data!;
    // One of the answers given without the project dictionary, so clearing it asks again.
    const one = decisions.find((d) => d.answerType?.kind === "term" && !inDictionary.includes(d.questionId))!;
    const { response } = await api.DELETE("/decisions/{decisionId}", { params: { path: { decisionId: one.id } } });
    expect(response.status).toBe(204);
    expect(await pendingChanges(api)).toContain("decisions");
    const run = (await api.GET("/boqs/{boqId}", { params: { path: { boqId: boq.id } } })).data!.currentRevision.currentRun!;
    const row = (await questionsOf(api, run.id)).find((q) => q.id === one.questionId)!;
    expect(row.decision).toBeUndefined();
    expect(row.answeredAfterRun).toBe(true);
    const next = await generate(api);
    expect(next.status).toBe("needs_input");
    expect((await questionsOf(api, next.id)).find((q) => q.id === one.questionId)).toMatchObject({ blocking: true, answeredAfterRun: false });
  }, 180_000);
});

describe("decisions page (F05 §7)", () => {
  it("exports the decisions as CSV", async () => {
    const res = await fetch(`${ROOT_URL}/api/v1/projects/${projectId}/decisions.csv`, { headers: await authentication(owner.token) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const lines = (await res.text()).trim().split(/\r?\n/);
    const decisions = (await client(owner.token).GET("/projects/{projectId}/decisions", { params: { path: { projectId } } })).data!;
    // review D-25: the current answers first, then those replaced or cleared (`status`, `replaced_at`, `replaced_by`)
    expect(lines.slice(1, decisions.length + 1).every((l) => l.endsWith(",current,,"))).toBe(true);
    expect(lines.slice(decisions.length + 1).every((l) => /,(replaced|cleared),[^,]+,[^,]*$/.test(l))).toBe(true);
    // review C-18: ids and stored values for tools, the answer in words beside them; decisions carry their question's code
    expect(lines[0]).toBe("kind,question,question_id,answer,answer_text,note,decided_by,decided_at,used_by_latest_runs,promoted,status,replaced_at,replaced_by");
    const named = decisions.find((d) => d.kind === "unknown_name" && typeof d.answer === "string")!;
    expect(named.questionCode).toBe("question.unknown_name");
    expect(named.questionParams).toMatchObject({ raw: expect.any(String) });
    const terms = (await client(owner.token).GET("/orgs/{orgId}/terms", { params: { path: { orgId } } })).data!;
    const label = terms.find((t) => t.id === named.answer)!.label;
    expect(lines.some((l) => l.includes(`,${named.answer},`) && l.includes(label))).toBe(true);
  });
});

describe("a decision the run doesn't use is not a pending change (BR-23, TF-029)", () => {
  it("answers about other questions leave the revision ready to save, also when they go to the project dictionary", async () => {
    const api = client(owner.token);
    // A second project in the same org (a person owns one Free org, P57).
    await allowProjects(orgId);
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name: "Duplex pending" } });
    const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name: "Architecture", discipline: "architecture" } });
    const version = await uploadVersion(owner, model!.id, await duplexBytes(), "Ifc2x3_Duplex_Architecture.ifc");
    expect((await waitForVersion(owner, version.id)).status).toBe("ready");
    const bill = (await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name: "X" } })).data!;
    const { data: started } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: bill.currentRevision.id } } });
    await finished(api, started!.run.id);
    const pending = async () => (await api.GET("/boqs/{boqId}", { params: { path: { boqId: bill.id } } })).data!.currentRevision.pendingChanges;
    expect(await pending()).toEqual([]);
    const { data: terms } = await api.GET("/orgs/{orgId}/terms", { params: { path: { orgId } } });
    const material = terms!.find((t) => t.category === "material")!.id;
    // A question of another BoQ (or of a model this BoQ doesn't use), and a name answer that publishes the project dictionary.
    const { data, response } = await api.POST("/projects/{projectId}/decisions", {
      params: { path: { projectId: project!.id } },
      body: { decisions: [
        { questionId: "unmatched:IfcSlab:TF-029 another BoQ", kind: "unmatched", answer: "skip" },
        { questionId: "name:material:TF-029 not in this model", kind: "unknown_name", answer: material },
      ] },
    });
    expect(response.status).toBe(200);
    expect(data!.reopenedRevisions).toEqual([]);
    expect(await pending()).toEqual([]);
    const saved = await api.POST("/revisions/{revisionId}/issue", { params: { path: { revisionId: bill.currentRevision.id } }, body: { notModelledConfirmed: true } });
    expect(saved.response.status, JSON.stringify(saved.error)).toBe(200);
  }, 300_000);
});

describe("contradiction thresholds are resolution settings (review WP-A1, A-04)", () => {
  it("a resolution preset's block threshold makes the Duplex party wall's contradiction block, and a bad one is refused", async () => {
    // Its own org: Free allows one org preset (P57).
    const lead = await signUp("Thresholds Lead", uniqueEmail("thresholds"));
    const api = client(lead.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "Thresholds Firm", slug: slug("thresholds") } });
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org!.id } }, body: { name: "Duplex" } });
    const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name: "Architecture", discipline: "architecture" } });
    const version = await uploadVersion(lead, model!.id, await duplexBytes(), "Ifc2x3_Duplex_Architecture.ifc");
    expect((await waitForVersion(lead, version.id)).status).toBe("ready");

    const { data: preset, error } = await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org!.id } }, body: { kind: "resolution", name: `Strict ${slug("r")}`, start: { mode: "empty" } } });
    expect(error).toBeUndefined();
    const draftOf = async () => {
      const p = (await api.GET("/presets/{presetId}", { params: { path: { presetId: preset!.id } } })).data!;
      return (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: (p.draft ?? p.latestPublishedVersion)!.id } } })).data!.doc as Record<string, unknown>;
    };
    const save = async (values: Record<string, unknown>) =>
      api.PUT("/presets/{presetId}/draft", { params: { path: { presetId: preset!.id } }, body: { doc: { ...(await draftOf()), ...values } } });
    const publish = () => api.POST("/presets/{presetId}/publish", { params: { path: { presetId: preset!.id } }, body: { changeNote: "Block above 20 %" } });

    // Blocking below the asking threshold is refused by the engine's check.
    await save({ contradictionWarnPct: 10, contradictionBlockPct: 5 });
    const bad = await publish();
    expect(bad.response.status).toBe(409);
    expect(bad.error).toMatchObject({ code: "draft_has_problems" });

    await save({ contradictionWarnPct: 10, contradictionBlockPct: 20 });
    const published = await publish();
    expect(published.response.status, JSON.stringify(published.error)).toBe(200);

    // The same model under the default settings: the party wall's contradictions (+42 % volume) are optional.
    const make = async (name: string, resolutionVersionId?: string) => {
      const created = (await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name, inputs: resolutionVersionId ? { resolutionVersionId } : {} } })).data!;
      const { data: started } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: created.currentRevision.id } } });
      const run = await finished(api, started!.run.id);
      return (await questionsOf(api, run.id)).filter((q) => q.kind === "contradiction");
    };
    const lenient = await make("Default thresholds");
    expect(lenient.length).toBeGreaterThan(0);
    expect(lenient.every((q) => !q.blocking)).toBe(true);
    const strict = await make("Strict thresholds", published.data!.id);
    const volume = strict.find((q) => q.id === "contradiction:volume:IfcWall:Party Wall - CMU Residential Unit Dimising Wall");
    expect(volume?.blocking).toBe(true);

    // Answering it moves the party wall: the run counts the decision and the line names who answered (A-06).
    const answer = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId: project!.id } }, body: { decisions: [{ questionId: volume!.id, kind: "contradiction", answer: "geometry" }] } });
    expect(answer.response.status).toBe(200);
    const bill = (await api.GET("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } } })).data!.find((b) => b.name === "Strict thresholds")!;
    const { data: again } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: bill.currentRevision.id } } });
    const run = await finished(api, again!.run.id);
    expect(run.stats!.decisionsApplied).toBeGreaterThanOrEqual(1);
    const lines = (await api.GET("/runs/{runId}/lines", { params: { path: { runId: run.id }, query: { include: "trace" } } })).data!.items;
    const party = lines.find((l) => l.ruleId === "walls" && l.description.includes("Party Wall"))!;
    const named = party.trace.elements.flatMap((e) => e.decisions ?? []).find((d) => d.questionId === volume!.id);
    expect(named).toMatchObject({ answer: "geometry", by: "Thresholds Lead" });
    expect(Date.parse(named!.at!)).not.toBeNaN();
  }, 360_000);
});

describe("questions the firm's settings answered (review E-46, G-012)", () => {
  it("a firm's contradiction preference is listed as answered and not counted open; a project decision replaces it on the next run", async () => {
    // Its own org: Free allows one org preset (P57).
    const lead = await signUp("Settings Lead", uniqueEmail("settings-answered"));
    const api = client(lead.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "Settings Firm", slug: slug("settings") } });
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org!.id } }, body: { name: "Duplex" } });
    const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name: "Architecture", discipline: "architecture" } });
    const version = await uploadVersion(lead, model!.id, await duplexBytes(), "Ifc2x3_Duplex_Architecture.ifc");
    expect((await waitForVersion(lead, version.id)).status).toBe("ready");

    // The firm's standing answer: a wall's volume is the one measured from the geometry.
    const { data: preset } = await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org!.id } }, body: { kind: "resolution", name: `Geometry ${slug("r")}`, start: { mode: "empty" } } });
    const p = (await api.GET("/presets/{presetId}", { params: { path: { presetId: preset!.id } } })).data!;
    const doc = (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: (p.draft ?? p.latestPublishedVersion)!.id } } })).data!.doc as Record<string, unknown>;
    const saved = await api.PUT("/presets/{presetId}/draft", { params: { path: { presetId: preset!.id } }, body: { doc: { ...doc, contradictionPreferences: [{ quantity: "volume", ifcClass: "IfcWall", answer: "geometry" }] } } });
    expect(saved.response.status, JSON.stringify(saved.error)).toBe(200);
    const published = await api.POST("/presets/{presetId}/publish", { params: { path: { presetId: preset!.id } }, body: { changeNote: "Wall volumes from the geometry" } });
    expect(published.response.status, JSON.stringify(published.error)).toBe(200);

    const bill = (await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name: "Firm answers", inputs: { resolutionVersionId: published.data!.id } } })).data!;
    const run = async () => {
      const { data: started } = await api.POST("/revisions/{revisionId}/runs", { params: { path: { revisionId: bill.currentRevision.id } } });
      return finished(api, started!.run.id);
    };
    const partyWall = async (runId: string) => {
      const lines = (await api.GET("/runs/{runId}/lines", { params: { path: { runId }, query: { include: "trace" } } })).data!.items;
      return lines.filter((l) => l.ruleId === "walls" && l.description.includes("Party Wall"));
    };
    const decisionsOn = (lines: Schemas["RunLine"][], questionId: string) =>
      lines.flatMap((l) => l.trace.elements.flatMap((e) => e.decisions ?? [])).filter((d) => d.questionId === questionId);
    const id = "contradiction:volume:IfcWall:Party Wall - CMU Residential Unit Dimising Wall";

    // Listed, answered by the settings, never blocking, and not counted open (Java's `stats.questions`, RunJob).
    const first = await run();
    const listed = await questionsOf(api, first.id);
    const question = listed.find((q) => q.id === id)!;
    expect(question, JSON.stringify(listed.map((q) => q.id))).toBeDefined();
    expect(question).toMatchObject({ kind: "contradiction", blocking: false, code: "question.settings_answered", settingsAnswer: "geometry", suggestion: "geometry" });
    expect(question.decision).toBeUndefined();
    expect((question.answer as { options: { value: string }[] }).options.map((o) => o.value).sort()).toEqual(["geometry", "reported"]);
    expect(first.stats!.questions).toBe(listed.filter((q) => !q.settingsAnswer).length);
    expect(listed.some((q) => q.settingsAnswer)).toBe(true);
    const bySettings = decisionsOn(await partyWall(first.id), id);
    expect(bySettings.length).toBeGreaterThan(0);
    expect(bySettings.every((d) => d.source === "settings" && d.answer === "geometry" && !d.by)).toBe(true);

    // "Change" posts a project decision on the same id; the next run uses the project's answer.
    const answer = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId: project!.id } }, body: { decisions: [{ questionId: id, kind: "contradiction", answer: "reported" }] } });
    expect(answer.response.status, JSON.stringify(answer.error)).toBe(200);
    const second = await run();
    expect(second.stats!.decisionsApplied).toBeGreaterThanOrEqual(1);
    const after = await questionsOf(api, second.id);
    // Listed as answered by the project's decision (TF-137), not asked again.
    expect(after.filter((q) => q.id === id).map((q) => [q.decision?.answer, q.answeredAfterRun])).toEqual([["reported", false]]);
    // ... as the project's question, no longer the firm's (G-105): no `settingsAnswer`, its own sentence, the same params
    const projects = after.find((q) => q.id === id)!;
    expect(projects.settingsAnswer).toBeUndefined();
    expect(projects).toMatchObject({ kind: "contradiction", blocking: false, code: "question.settings_for_project", params: question.params, suggestion: "geometry" });
    expect(projects.message).toContain("your firm's resolution settings use the volume measured from the geometry");
    expect(second.stats!.questions).toBe(after.filter((q) => !q.settingsAnswer && !q.decision).length);
    const byProject = decisionsOn(await partyWall(second.id), id);
    expect(byProject.length).toBe(bySettings.length);
    expect(byProject.every((d) => d.source === undefined && d.answer === "reported" && d.by === "Settings Lead")).toBe(true);
  }, 360_000);
});

describe("names that can always be answered (review WP-C4, C-16)", () => {
  it("finds terms by their aliases and translations, and returns both", async () => {
    const api = client(owner.token);
    const search = async (q: string) => (await api.GET("/orgs/{orgId}/terms", { params: { path: { orgId }, query: { q } } })).data!;
    const byAlias = await search("dpc");
    const damp = byAlias.find((t) => t.id === "membrane.damp_proof");
    expect(damp, JSON.stringify(byAlias)).toBeDefined();
    expect(damp!.aliases).toContain("dpc");
    expect(damp!.labels).toMatchObject({ de: "Feuchtigkeitssperre" });
    expect((await search("feuchtigkeit")).map((t) => t.id)).toContain("membrane.damp_proof");
    expect((await search("bitumen")).map((t) => t.id)).toContain("bituminous");
    // the term "Not relevant" answers any name question
    expect((await search("not relevant")).map((t) => t.id)).toContain("unspecified");
  });
});

describe("replacing a colleague's answer (review WP-C4, C-17)", () => {
  it("the dry run names whose answer is replaced and the BoQs it applies to; saving notifies that person", async () => {
    const api = client(owner.token);
    await allowSeats(orgId);
    const email = uniqueEmail("questions-erin");
    await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId } }, body: { email, role: "member" } });
    const erin = await signUp("Erin Estimator", email);
    await client(erin.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
    await api.POST("/projects/{projectId}/members", { params: { path: { projectId } }, body: { userId: erin.id, role: "estimator" } });

    const terms = [...(await firstTerms(api)).values()];
    const name = (await questionsOf(api, first.id)).find((q) => q.kind === "unknown_name" && q.answer.kind === "term")!;
    const material = (await api.GET("/orgs/{orgId}/terms", { params: { path: { orgId }, query: { category: (name.answer as { category?: string }).category } } })).data!;
    // two answers, neither the one already given (an unchanged answer keeps its author)
    const [a, b] = [...material.map((t) => t.id), ...terms].filter((id) => id !== name.decision?.answer);
    const body = (answer: string) => ({ decisions: [{ questionId: name.id, kind: "unknown_name", answer }], addToProjectDictionary: false });
    const erinSaved = await client(erin.token).POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: body(a) });
    expect(erinSaved.response.status, JSON.stringify(erinSaved.error)).toBe(200);

    // The owner looks first: Erin's answer is named, and the BoQ whose run asks the question is listed.
    const look = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId }, query: { dryRun: true } }, body: body(b) });
    expect(look.response.status).toBe(200);
    expect(look.data!.replacedDecisions!.map((d) => [d.questionId, d.answer, d.decidedBy?.name])).toEqual([[name.id, a, "Erin Estimator"]]);
    expect(look.data!.appliesTo!.map((r) => r.boqId)).toContain(boq.id);
    // A dry run changes nothing and tells nobody.
    const before = (await client(erin.token).GET("/notifications", {})).data!.items.filter((n) => n.kind === "decision.replaced");

    // Her own answer again replaces nobody's.
    const own = await client(erin.token).POST("/projects/{projectId}/decisions", { params: { path: { projectId }, query: { dryRun: true } }, body: body(b) });
    expect(own.data!.replacedDecisions).toEqual([]);

    const saved = await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: body(b) });
    expect(saved.response.status).toBe(200);
    const after = (await client(erin.token).GET("/notifications", {})).data!.items.filter((n) => n.kind === "decision.replaced");
    expect(after.length).toBe(before.length + 1);
    expect(after[0]!.params).toMatchObject({ by: "Questions Owner", count: 1, subject: name.raw, previous: a, answer: b });
    expect(after[0]!.url).toMatch(new RegExp(`/projects/${projectId}/decisions$`));
  }, 120_000);
});

describe("answers across projects (review D-24, LEAD-003)", () => {
  it("House A and House B answer the same names differently: both projects and the org report show it; proposals become the firm's", async () => {
    // LEAD-003's repro: two estimators, one model's names, two projects of one firm; nothing compared them.
    const lead = await signUp("Lea Lead", uniqueEmail("lead003"));
    const api = client(lead.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "Consistency Firm", slug: slug("lead003") } });
    const firm = org!.id;
    await allowSeats(firm);
    await allowProjects(firm);
    const join = async (name: string, role: "member" | "library_editor") => {
      const email = uniqueEmail("lead003-member");
      await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: firm } }, body: { email, role } });
      const person = await signUp(name, email);
      await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
      return person;
    };
    const one = await join("Estimator One", "member");
    const two = await join("Estimator Two", "member");
    const lib = await join("Lena Library", "library_editor");
    const house = async (name: string, estimator: TestUser) => {
      const { data } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: firm } }, body: { name } });
      await api.POST("/projects/{projectId}/members", { params: { path: { projectId: data!.id } }, body: { userId: estimator.id, role: "estimator" } });
      return data!.id;
    };
    const houseA = await house("House A", one);
    const houseB = await house("House B", two);
    const frame = "name:material:Window Frame";
    const air = "name:layer_material:Air";
    const slab = "contradiction:volume:IfcSlab:Floor-Grnd-Susp";
    const answer = (u: TestUser, projectId: string, answers: [string, string, string][]) =>
      client(u.token).POST("/projects/{projectId}/decisions", {
        params: { path: { projectId } },
        body: { decisions: answers.map(([questionId, kind, value]) => ({ questionId, kind, answer: value })), addToProjectDictionary: false },
      });
    expect((await answer(one, houseA, [[frame, "unknown_name", "metal.aluminium"], [air, "unknown_name", "air_gap"], [slab, "contradiction", "geometry"]])).response.status).toBe(200);
    expect((await answer(two, houseB, [[frame, "unknown_name", "timber"], [air, "unknown_name", "insulation"], [slab, "contradiction", "reported"]])).response.status).toBe(200);

    // Each project shows the other's answer; a project the reader isn't on is not named.
    const decisionsOf = async (u: TestUser, projectId: string) => (await client(u.token).GET("/projects/{projectId}/decisions", { params: { path: { projectId } } })).data!;
    const inA = await decisionsOf(one, houseA);
    expect(inA.find((d) => d.questionId === frame)!.otherAnswers).toEqual([expect.objectContaining({ answer: "timber" })]);
    expect(inA.find((d) => d.questionId === frame)!.otherAnswers![0]!.projectName).toBeUndefined();
    const inB = await decisionsOf(two, houseB);
    expect(inB.find((d) => d.questionId === air)!.otherAnswers!.map((o) => o.answer)).toEqual(["air_gap"]);
    // The owner sees every project: named, with who answered.
    const byOwner = await decisionsOf(lead, houseA);
    expect(byOwner.find((d) => d.questionId === air)!.otherAnswers).toEqual([expect.objectContaining({ answer: "insulation", projectName: "House B", decidedBy: expect.objectContaining({ name: "Estimator Two" }) })]);

    // The org report lists the conflicts with both projects; only owners, admins and library editors read it.
    const report = (await client(lib.token).GET("/orgs/{orgId}/answers", { params: { path: { orgId: firm }, query: { conflicts: true } } })).data!;
    const conflict = (id: string) => report.items.find((g) => g.questionId === id)!;
    for (const id of [frame, air, slab]) {
      expect(conflict(id).conflict).toBe(true);
      expect(conflict(id).answers.flatMap((a) => a.decisions.map((d) => d.projectName)).sort()).toEqual(["House A", "House B"]);
    }
    expect(conflict(air).answers.map((a) => a.answer).sort()).toEqual(["air_gap", "insulation"]);
    expect((await client(one.token).GET("/orgs/{orgId}/answers", { params: { path: { orgId: firm } } })).response.status).toBe(403);

    // An estimator proposes House A's contradiction answer; a library editor makes it the firm's answer.
    const slabA = inA.find((d) => d.questionId === slab)!;
    const proposed = await client(one.token).POST("/decisions/{decisionId}/propose", { params: { path: { decisionId: slabA.id } }, body: { note: "Use the geometry for slabs" } });
    expect(proposed.response.status, JSON.stringify(proposed.error)).toBe(201);
    expect(proposed.data).toMatchObject({ status: "open", questionId: slab, answer: "geometry", projectName: "House A", proposedBy: { name: "Estimator One" } });
    expect((await client(one.token).POST("/decisions/{decisionId}/propose", { params: { path: { decisionId: slabA.id } }, body: {} })).error).toMatchObject({ code: "already_proposed" });
    // Someone not on the project can't propose its answers.
    expect((await client(two.token).POST("/decisions/{decisionId}/propose", { params: { path: { decisionId: slabA.id } }, body: {} })).response.status).toBe(404);
    const open = (await client(lib.token).GET("/orgs/{orgId}/decision-proposals", { params: { path: { orgId: firm }, query: { status: "open" } } })).data!;
    expect(open.map((p) => p.id)).toEqual([proposed.data!.id]);
    const notices = async (u: TestUser, kind: string) => (await client(u.token).GET("/notifications", {})).data!.items.filter((n) => n.kind === kind);
    expect((await notices(lib, "decision.proposed")).length).toBe(1);
    const accepted = await client(lib.token).POST("/decision-proposals/{proposalId}/accept", { params: { path: { proposalId: proposed.data!.id } }, body: {} });
    expect(accepted.data).toMatchObject({ status: "accepted", decidedBy: { name: "Lena Library" } });
    expect((await client(lib.token).POST("/decision-proposals/{proposalId}/decline", { params: { path: { proposalId: proposed.data!.id } }, body: {} })).error).toMatchObject({ code: "proposal_closed" });
    expect((await notices(one, "decision.proposal_accepted")).length).toBe(1);
    // House B is offered the firm's answer; its own still differs, so the report keeps the conflict.
    const slabB = (await decisionsOf(two, houseB)).find((d) => d.questionId === slab)!;
    expect(slabB.firmAnswer).toMatchObject({ answer: "geometry", acceptedBy: { name: "Lena Library" } });
    const after = (await client(lib.token).GET("/orgs/{orgId}/answers", { params: { path: { orgId: firm } } })).data!;
    expect(after.items.find((g) => g.questionId === slab)).toMatchObject({ conflict: true, firmAnswer: { answer: "geometry" } });

    // A name answer proposed goes into a company dictionary when accepted.
    const frameB = (await decisionsOf(two, houseB)).find((d) => d.questionId === frame)!;
    const nameProposal = (await client(two.token).POST("/decisions/{decisionId}/propose", { params: { path: { decisionId: frameB.id } }, body: {} })).data!;
    expect((await client(lib.token).POST("/decision-proposals/{proposalId}/accept", { params: { path: { proposalId: nameProposal.id } }, body: {} })).error).toMatchObject({ code: "invalid_body" });
    const { data: dictionary } = await client(lib.token).POST("/orgs/{orgId}/presets", { params: { path: { orgId: firm } }, body: { kind: "dictionary", name: "Firm names", start: { mode: "empty" } } });
    expect((await client(lib.token).POST("/presets/{presetId}/publish", { params: { path: { presetId: dictionary!.id } }, body: { changeNote: "First" } })).response.status).toBe(200);
    const intoDictionary = await client(lib.token).POST("/decision-proposals/{proposalId}/accept", { params: { path: { proposalId: nameProposal.id } }, body: { dictionaryPresetId: dictionary!.id } });
    expect(intoDictionary.response.status, JSON.stringify(intoDictionary.error)).toBe(200);
    expect(intoDictionary.data!.presetVersionId).toBeTruthy();
    expect((await decisionsOf(two, houseB)).find((d) => d.questionId === frame)!.promotedToPresetVersionId).toBe(intoDictionary.data!.presetVersionId);
    // Both are in the org audit, with what was proposed.
    const audit = (await api.GET("/orgs/{orgId}/audit", { params: { path: { orgId: firm }, query: { action: "decision.proposed" } } })).data!.items;
    expect(audit.map((e) => (e.data as { answer?: unknown }).answer).sort()).toEqual(["geometry", "timber"]);
  }, 120_000);
});
