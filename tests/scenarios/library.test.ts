import { beforeAll, describe, expect, it } from "vitest";
import { API_URL, authentication, client } from "../support/env";
import { invitationToken } from "../support/mail";
import { allowProjects, allowSeats } from "../support/plans";
import { STUDIO_SLUG, signUp, uniqueEmail, user, type TestUser } from "../support/users";

/**
 * F10 Library shell (FE-021): presets per kind and layer, create (empty / copy / patch), details,
 * star, archive, versions, the draft (ETag, check, discard) and where a preset is used.
 */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let olivia: TestUser;
let ivana: TestUser;
let marko: TestUser;
let studioId: string;

const list = async (u: TestUser, query: Record<string, unknown> = {}) =>
  (await client(u.token).GET("/orgs/{orgId}/presets", { params: { path: { orgId: studioId }, query } })).data!;

const systemVersionId = async (kind: "rule_set" | "classification" | "dictionary", slugName: string) => {
  const preset = (await list(olivia, { kind, layer: "system" })).find((p) => p.slug === slugName)!;
  return preset.latestPublishedVersion!.id;
};

const create = (u: TestUser, body: Record<string, unknown>, orgId = studioId) =>
  client(u.token).POST("/orgs/{orgId}/presets", { params: { path: { orgId } }, body: body as never });

beforeAll(async () => {
  [olivia, ivana, marko] = await Promise.all([user("olivia"), user("ivana"), user("marko")]);
  const me = (await client(olivia.token).GET("/me")).data!;
  studioId = me.memberships.find((m) => m.org.slug === STUDIO_SLUG)!.org.id;
});

describe("F10 Library shell", () => {
  it("lists system presets read-only and Studio Demo's own presets editable for library editors", async () => {
    const presets = await list(ivana);
    const system = presets.filter((p) => p.layer === "system");
    expect(system.length).toBeGreaterThan(0);
    expect(system.every((p) => p.permissions?.edit === false)).toBe(true);
    const own = presets.filter((p) => p.layer === "org");
    expect(own.map((p) => p.name)).toEqual(expect.arrayContaining(["Studio rules", "Studio trades", "Studio names"]));
    const rules = own.find((p) => p.name === "Studio rules")!;
    expect(rules).toMatchObject({ kind: "rule_set", latestPublishedVersion: { number: 1, status: "published" }, draft: { status: "draft" }, permissions: { edit: true } });
    expect(rules.updatedBy?.name).toBeTruthy();
    // Filters by kind and layer.
    expect((await list(ivana, { kind: "dictionary", layer: "org" })).every((p) => p.kind === "dictionary" && p.layer === "org")).toBe(true);
  });

  it("C-42: the shipped demonstration presets are examples; the core defaults and the firm's own are not", async () => {
    const presets = await list(ivana);
    const examples = presets.filter((p) => p.example).map((p) => p.slug).sort();
    expect(examples).toEqual(["acme-company", "acme-cost-codes", "acme-house-rules", "demo-custom", "demo-trades", "demo-tweaked", "project-duplex", "standard-style-example"]);
    expect(presets.filter((p) => p.example).every((p) => p.layer === "system")).toBe(true);
    // What a fresh firm's pickers offer: As modelled, Uniclass 2015, the global seed, the language seeds (review D-06)
    // and the defaults for federated models.
    const core = presets.filter((p) => p.layer === "system" && !p.example).map((p) => `${p.kind}:${p.slug}`).sort();
    expect(core).toEqual(["classification:uniclass2015-ef", "dictionary:global-seed", "dictionary:seed-de", "dictionary:seed-fr",
      "dictionary:seed-nl", "dictionary:seed-sr", "federation:federation-default", "resolution:resolution-default", "rule_set:as-modelled"]);
    expect(presets.filter((p) => p.layer === "org").some((p) => p.example)).toBe(false);
  });

  it("creates a patch on As modelled: a draft that extends it, checked, flattened", async () => {
    const asModelled = await systemVersionId("rule_set", "as-modelled");
    const { data: preset, response } = await create(ivana, { kind: "rule_set", name: `Office rules ${slug("r")}`, basedOn: "Our rulebook", start: { mode: "patch", fromVersionId: asModelled } });
    expect(response.status).toBe(201);
    expect(preset).toMatchObject({ layer: "org", kind: "rule_set", basedOn: "Our rulebook", draft: { status: "draft", number: null, problemCount: 0 }, permissions: { edit: true } });
    expect(preset!.latestPublishedVersion).toBeUndefined();
    const draft = (await client(ivana.token).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: preset!.draft!.id } } })).data!;
    expect(draft).toMatchObject({ status: "draft", extendsVersionId: asModelled, problems: [] });
    expect((draft.doc as { extends: string; id: string }).extends).toBe("as-modelled");
    expect((draft.doc as { id: string }).id).toBe(preset!.slug);
    expect((draft.flattened as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });

  it("creates empty presets and copies of any kind, with unique slugs", async () => {
    const name = `Copy ${slug("c")}`;
    const fromVersionId = await systemVersionId("classification", "demo-trades");
    const first = (await create(ivana, { kind: "classification", name, start: { mode: "copy", fromVersionId } })).data!;
    const second = (await create(ivana, { kind: "classification", name, start: { mode: "copy", fromVersionId } })).data!;
    expect(second.slug).not.toBe(first.slug);
    const doc = (await client(ivana.token).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: first.draft!.id } } })).data!.doc as {
      codeList: { id: string; name: string; codes: unknown[] };
      map: { codeList: string };
    };
    expect(doc.codeList).toMatchObject({ id: first.slug, name });
    expect(doc.codeList.codes.length).toBeGreaterThan(0);
    expect(doc.map.codeList).toBe(first.slug);

    const empty = (await create(ivana, { kind: "dictionary", name: `Names ${slug("d")}`, start: { mode: "empty" } })).data!;
    const emptyDoc = (await client(ivana.token).GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: empty.draft!.id } } })).data!.doc as { layer: string; entries: unknown[] };
    expect(emptyDoc).toMatchObject({ layer: "company", entries: [] });

    const badPatch = await create(ivana, { kind: "classification", name: "Nope", start: { mode: "patch", fromVersionId } });
    expect(badPatch.response.status).toBe(400);
    const wrongKind = await create(ivana, { kind: "rule_set", name: "Nope", start: { mode: "copy", fromVersionId } });
    expect(wrongKind.response.status).toBe(400);
  });

  it("members view and pick org presets but every edit is 403 (F10-AC6)", async () => {
    const presets = await list(marko);
    const rules = presets.find((p) => p.name === "Studio rules")!;
    expect(rules.permissions?.edit).toBe(false);
    const api = client(marko.token);
    expect((await create(marko, { kind: "dictionary", name: "Mine", start: { mode: "empty" } })).response.status).toBe(403);
    expect((await api.PATCH("/presets/{presetId}", { params: { path: { presetId: rules.id } }, body: { name: "Mine" } })).response.status).toBe(403);
    expect((await api.POST("/presets/{presetId}/archive", { params: { path: { presetId: rules.id } } })).response.status).toBe(403);
    expect((await api.PUT("/presets/{presetId}/draft", { params: { path: { presetId: rules.id } }, body: { doc: {} } })).response.status).toBe(403);
    expect((await api.DELETE("/presets/{presetId}/draft", { params: { path: { presetId: rules.id } } })).response.status).toBe(403);
    // Reading is allowed.
    expect((await api.GET("/presets/{presetId}/versions", { params: { path: { presetId: rules.id } } })).response.status).toBe(200);
    expect((await api.GET("/presets/{presetId}/usage", { params: { path: { presetId: rules.id } } })).response.status).toBe(200);
  });

  it("system presets can't be changed, only copied", async () => {
    const system = (await list(ivana, { layer: "system" }))[0]!;
    const api = client(ivana.token);
    expect((await api.PATCH("/presets/{presetId}", { params: { path: { presetId: system.id } }, body: { name: "Mine" } })).response.status).toBe(403);
    expect((await api.POST("/presets/{presetId}/archive", { params: { path: { presetId: system.id } } })).response.status).toBe(403);
  });

  it("renames, describes and stars a preset; archiving hides it from the lists and stops edits", async () => {
    const api = client(ivana.token);
    const preset = (await create(ivana, { kind: "dictionary", name: `Archive me ${slug("a")}`, start: { mode: "empty" } })).data!;
    const updated = (await api.PATCH("/presets/{presetId}", { params: { path: { presetId: preset.id } }, body: { name: `${preset.name} (renamed)`, description: "Words", starred: true } })).data!;
    expect(updated).toMatchObject({ name: `${preset.name} (renamed)`, description: "Words", starred: true });
    const archived = (await api.POST("/presets/{presetId}/archive", { params: { path: { presetId: preset.id } } })).data!;
    expect(archived).toMatchObject({ archived: true, permissions: { edit: false } });
    expect(archived.starred).toBeUndefined();
    expect((await list(ivana)).some((p) => p.id === preset.id)).toBe(false);
    expect((await list(ivana, { includeArchived: true })).some((p) => p.id === preset.id)).toBe(true);
    const edit = await api.PATCH("/presets/{presetId}", { params: { path: { presetId: preset.id } }, body: { name: "Again" } });
    expect(edit.response.status).toBe(409);
    expect((edit.error as unknown as { code: string }).code).toBe("preset_archived");
    // Archiving twice is fine; the preset and its versions stay readable.
    expect((await api.POST("/presets/{presetId}/archive", { params: { path: { presetId: preset.id } } })).response.status).toBe(200);
    expect((await api.GET("/presets/{presetId}", { params: { path: { presetId: preset.id } } })).data!.archived).toBe(true);
    // Review D-35: an editor brings it back; a member can't; its favourite mark stays cleared.
    expect((await api.GET("/presets/{presetId}", { params: { path: { presetId: preset.id } } })).data!.permissions?.unarchive).toBe(true);
    expect((await client(marko.token).POST("/presets/{presetId}/unarchive", { params: { path: { presetId: preset.id } } })).response.status).toBe(403);
    const back = (await api.POST("/presets/{presetId}/unarchive", { params: { path: { presetId: preset.id } } })).data!;
    expect(back).toMatchObject({ archived: false, permissions: { edit: true, unarchive: false } });
    expect(back.starred).toBeUndefined();
    expect((await list(ivana)).some((p) => p.id === preset.id)).toBe(true);
    expect((await api.PATCH("/presets/{presetId}", { params: { path: { presetId: preset.id } }, body: { name: `${preset.name} (back)` } })).response.status).toBe(200);
    expect((await api.POST("/presets/{presetId}/unarchive", { params: { path: { presetId: preset.id } } })).response.status).toBe(200);
  });

  it("saves a draft with the engine's problems, refuses a stale ETag, and discards it", async () => {
    const api = client(ivana.token);
    const asModelled = await systemVersionId("rule_set", "as-modelled");
    const preset = (await create(ivana, { kind: "rule_set", name: `Draft ${slug("d")}`, start: { mode: "patch", fromVersionId: asModelled } })).data!;
    const first = await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: preset.draft!.id } } });
    const etag = first.response.headers.get("ETag")!;
    expect(etag).toBe(preset.draft!.etag);
    const doc = { ...(first.data!.doc as Record<string, unknown>), params: { wall_opening_threshold: { value: 0.5 }, excavation_formula: { value: "1 +" } } };
    const saved = await api.PUT("/presets/{presetId}/draft", { params: { path: { presetId: preset.id }, header: { "If-Match": etag } }, body: { doc } });
    expect(saved.response.status).toBe(200);
    expect(saved.data!.problems.length).toBeGreaterThan(0);
    const newEtag = saved.response.headers.get("ETag")!;
    expect(newEtag).not.toBe(etag);
    const stale = await api.PUT("/presets/{presetId}/draft", { params: { path: { presetId: preset.id }, header: { "If-Match": etag } }, body: { doc } });
    expect(stale.response.status).toBe(409);
    expect((stale.error as { code: string }).code).toBe("draft_conflict");
    expect((await api.DELETE("/presets/{presetId}/draft", { params: { path: { presetId: preset.id } } })).response.status).toBe(204);
    const after = (await api.GET("/presets/{presetId}", { params: { path: { presetId: preset.id } } })).data!;
    expect(after.draft).toBeUndefined();
    expect((await api.GET("/presets/{presetId}/versions", { params: { path: { presetId: preset.id } } })).data).toEqual([]);
    // Restoring a version as a draft (F10 §5) is a save without If-Match.
    const restored = await api.PUT("/presets/{presetId}/draft", { params: { path: { presetId: preset.id } }, body: { doc: first.data!.doc } });
    expect(restored.data).toMatchObject({ status: "draft", problems: [] });
  });

  it("lists the BoQ revisions that use a preset, in projects the caller sees", async () => {
    const studioRules = (await list(olivia, { kind: "rule_set", layer: "org" })).find((p) => p.name === "Studio rules")!;
    const api = client(olivia.token);
    const project = (await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Usage ${slug("u")}` } })).data!;
    const before = studioRules.usedByCount ?? 0;
    const boq = (await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project.id } }, body: { name: "Tender", inputs: { ruleSetVersionId: studioRules.latestPublishedVersion!.id } } })).data!;
    const usage = (await api.GET("/presets/{presetId}/usage", { params: { path: { presetId: studioRules.id } } })).data!;
    expect(usage).toContainEqual(expect.objectContaining({ projectId: project.id, projectName: project.name, boqId: boq.id, boqName: "Tender", revisionLabel: "A", presetVersionNumber: 1 }));
    expect((await api.GET("/presets/{presetId}", { params: { path: { presetId: studioRules.id } } })).data!.usedByCount).toBe(before + 1);
    // Marko isn't in that project: he doesn't see the row.
    const markoUsage = (await client(marko.token).GET("/presets/{presetId}/usage", { params: { path: { presetId: studioRules.id } } })).data!;
    expect(markoUsage.some((u) => u.projectId === project.id)).toBe(false);
  });

  it("project presets belong to the project's leads and estimators", async () => {
    const api = client(olivia.token);
    const project = (await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: studioId } }, body: { name: `Project lib ${slug("p")}` } })).data!;
    const created = await create(olivia, { kind: "dictionary", name: "Project names", projectId: project.id, start: { mode: "empty" } });
    expect(created.response.status).toBe(201);
    expect(created.data).toMatchObject({ layer: "project", projectId: project.id });
    // Listed with the project, not without it.
    expect((await list(olivia, { projectId: project.id, layer: "project" })).some((p) => p.id === created.data!.id)).toBe(true);
    expect((await list(olivia)).some((p) => p.id === created.data!.id)).toBe(false);
    // Ivana edits the org's Library but isn't on this project.
    expect((await create(ivana, { kind: "dictionary", name: "Not mine", projectId: project.id, start: { mode: "empty" } })).response.status).toBe(404);
  });
});

/**
 * Review A-45 (LEAD-008, DEC-45): new projects take the presets a library editor chose as "Default for new
 * projects" (one rule set), never "the most recently edited starred one": saving a draft changes nothing.
 */
describe("A-45 one explicit default per preset kind", () => {
  it("the s16 repro: a draft save of another starred rule set doesn't change new projects' defaults", async () => {
    const { setPlan } = await import("../support/plans");
    const owner = await signUp("Default Owner", uniqueEmail("defaults"));
    const own = client(owner.token);
    const org = (await own.POST("/orgs", { body: { name: "Defaults Firm", slug: `defaults-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}` } })).data!;
    const billing = (await own.GET("/orgs/{orgId}/billing", { params: { path: { orgId: org.id } } })).data!;
    await setPlan(owner, org.id, billing.plans!.find((p) => (p.entitlements.libraryOrgPresets ?? 99) >= 4)!.id);
    const system = (await own.GET("/orgs/{orgId}/presets", { params: { path: { orgId: org.id }, query: { kind: "rule_set", layer: "system" } } })).data!;
    const asModelled = system.find((p) => p.slug === "as-modelled")!.latestPublishedVersion!.id;
    const ruleSet = async (name: string) => {
      const p = (await own.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind: "rule_set", name, start: { mode: "copy", fromVersionId: asModelled } } })).data!;
      const v = (await own.POST("/presets/{presetId}/publish", { params: { path: { presetId: p.id } }, body: { changeNote: "v1" } })).data!;
      return { id: p.id, version: v.id };
    };
    const patch = (presetId: string, body: Record<string, unknown>) => own.PATCH("/presets/{presetId}", { params: { path: { presetId } }, body: body as never });
    const newProject = async (name: string) => (await own.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name } })).data!;

    const first = await ruleSet("Measuring rules");
    const second = await ruleSet("Second rules");
    // Starring alone chooses nothing any more.
    await patch(first.id, { starred: true });
    await patch(second.id, { starred: true });
    expect((await newProject("P0")).defaults.ruleSetVersionId).toBe(asModelled);

    const chosen = await patch(second.id, { defaultForNewProjects: true });
    expect(chosen.data).toMatchObject({ defaultForNewProjects: true, starred: true });
    expect((await newProject("P1")).defaults.ruleSetVersionId).toBe(second.version);
    // A draft save of the other starred rule set: nothing changes (before A-45 it became the default).
    const doc = (await own.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: first.version } } })).data!.doc as Record<string, unknown>;
    expect((await own.PUT("/presets/{presetId}/draft", { params: { path: { presetId: first.id } }, body: { doc: { ...doc, name: "Measuring rules (draft)" } } })).response.status).toBe(200);
    expect((await newProject("P2")).defaults.ruleSetVersionId).toBe(second.version);

    // One rule set per org: choosing the first clears the second; the audit says so.
    expect((await patch(first.id, { defaultForNewProjects: true })).data!.defaultForNewProjects).toBe(true);
    expect((await own.GET("/presets/{presetId}", { params: { path: { presetId: second.id } } })).data!.defaultForNewProjects).toBe(false);
    expect((await newProject("P3")).defaults.ruleSetVersionId).toBe(first.version);
    const audit = (await own.GET("/orgs/{orgId}/audit", { params: { path: { orgId: org.id }, query: { entityType: "preset" } } })).data!;
    expect(audit.items.map((a) => a.action)).toEqual(expect.arrayContaining(["preset.default_set", "preset.default_cleared"]));

    // A classification may be one of several; an unpublished preset can't be a default; archiving clears it.
    const empty = (await own.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind: "classification", name: "Codes", start: { mode: "empty" } } })).data!;
    expect((await patch(empty.id, { defaultForNewProjects: true })).response.status).toBe(400);
    expect((await own.POST("/presets/{presetId}/archive", { params: { path: { presetId: first.id } } })).data!.defaultForNewProjects).toBe(false);
    expect((await newProject("P4")).defaults.ruleSetVersionId).toBe(asModelled);
  });
});

describe("B-13 the Library editors go through the engine", () => {
  it("fills a page of item texts with the engine's format, without a preview run", async () => {
    const res = await client(marko.token).POST("/presets/item-texts/sample", {
      body: {
        items: [
          { template: "Wall {thickness*1000} mm {material}" },
          { template: "Wall {thickness*1000} mm, {quantity} {unit}", line: { keys: { thickness: 0.2 }, unit: "m2", quantity: 12.34567 } },
        ],
      },
    });
    expect(res.response.status).toBe(200);
    const [words, filled] = res.data!.results;
    expect(words!.pieces).toEqual([{ text: "Wall " }, { blank: "{thickness*1000}" }, { text: " mm " }, { blank: "{material}", name: "material" }]);
    expect(filled!.text).toBe("Wall 200 mm, 12.346 m2");
  });

  it("renames a slot in expressions and blanks but never inside a string literal", async () => {
    const doc = { params: { a: { type: "number", value: 1 } }, rules: [{ id: "r", quantity: 'IF(name = "a", p.a, 0)', description: "Wall {p.a} {\"p.a\"}" }] };
    const res = await client(ivana.token).POST("/presets/rename-param", { body: { doc, from: "a", to: "depth" } });
    expect(res.response.status).toBe(200);
    const out = res.data!.doc as typeof doc & { params: Record<string, unknown> };
    expect(out.rules[0]!.quantity).toBe('IF(name = "a", p.depth, 0)');
    expect(out.rules[0]!.description).toBe('Wall {p.depth} {"p.a"}');
    expect(Object.keys(out.params)).toEqual(["depth"]);
    expect(res.data!.changes).toBe(3);
  });
});

describe("a library editor sees where presets are used, promotes, reads the library audit (review D-26, LEAD-005, LEAD-018)", () => {
  it("not on any project: usage 2 by name, promotes a project's name answer, reads only the Library's audit with names", async () => {
    // LEAD-005's repro (s12-libvis): the owner's two BoQs use the company dictionary; Lena, library editor, is on no project.
    const owner = await signUp("Libvis Owner", uniqueEmail("lead005"));
    const api = client(owner.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "Libvis Firm", slug: slug("lead005") } });
    const firm = org!.id;
    await allowSeats(firm);
    await allowProjects(firm);
    const join = async (name: string, role: "member" | "library_editor") => {
      const email = uniqueEmail("lead005-member");
      await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: firm } }, body: { email, role } });
      const person = await signUp(name, email);
      await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
      return person;
    };
    const lena = await join("Lena Library", "library_editor");
    const max = await join("Max Member", "member");
    const lib = client(lena.token);
    const { data: dictionary } = await lib.POST("/orgs/{orgId}/presets", { params: { path: { orgId: firm } }, body: { kind: "dictionary", name: "Firm names", start: { mode: "empty" } } });
    const v1 = await lib.POST("/presets/{presetId}/publish", { params: { path: { presetId: dictionary!.id } }, body: { changeNote: "First names" } });
    expect(v1.response.status, JSON.stringify(v1.error)).toBe(200);
    const projects: string[] = [];
    for (const name of ["House A", "House B"]) {
      const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: firm } }, body: { name } });
      projects.push(project!.id);
      const boq = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project!.id } }, body: { name: `${name} tender`, inputs: { dictionaryVersionIds: [v1.data!.id] } } });
      expect(boq.response.status, JSON.stringify(boq.error)).toBe(201);
    }

    // Where used: both BoQs, by name, marked as projects she can't open; the owner's count is the same.
    const usage = (await lib.GET("/presets/{presetId}/usage", { params: { path: { presetId: dictionary!.id } } })).data!;
    expect(usage.map((u) => [u.projectName, u.member])).toEqual([["House A", false], ["House B", false]]);
    expect((await lib.GET("/presets/{presetId}", { params: { path: { presetId: dictionary!.id } } })).data!.usedByCount).toBe(2);
    expect((await api.GET("/presets/{presetId}/usage", { params: { path: { presetId: dictionary!.id } } })).data!.every((u) => u.member)).toBe(true);
    // A member sees no project's use.
    expect((await client(max.token).GET("/presets/{presetId}/usage", { params: { path: { presetId: dictionary!.id } } })).data).toEqual([]);

    // The owner answers a name in House A; Lena finds it in the answers across projects and promotes it, not being on the project.
    const frame = "name:material:Window Frame";
    await api.POST("/projects/{projectId}/decisions", { params: { path: { projectId: projects[0]! } }, body: { decisions: [{ questionId: frame, kind: "unknown_name", answer: "timber" }], addToProjectDictionary: false } });
    const answers = (await lib.GET("/orgs/{orgId}/answers", { params: { path: { orgId: firm } } })).data!;
    const decision = answers.items.find((g) => g.questionId === frame)!.answers[0]!.decisions[0]!;
    expect(decision.projectName).toBe("House A");
    expect((await lib.GET("/projects/{projectId}/decisions", { params: { path: { projectId: projects[0]! } } })).response.status).toBe(404);
    expect((await client(max.token).POST("/decisions/{decisionId}/promote", { params: { path: { decisionId: decision.decisionId } }, body: { dictionaryPresetId: dictionary!.id } })).response.status).toBe(404);
    const promoted = await lib.POST("/decisions/{decisionId}/promote", { params: { path: { decisionId: decision.decisionId } }, body: { dictionaryPresetId: dictionary!.id } });
    expect(promoted.response.status, JSON.stringify(promoted.error)).toBe(200);
    expect(promoted.data!.number).toBe(2);

    // The Library's part of the org audit: presets and the promotion, nothing else; the CSV names the preset.
    const audit = (await lib.GET("/orgs/{orgId}/audit", { params: { path: { orgId: firm } } })).data!.items;
    expect(audit.map((e) => e.action)).toEqual(expect.arrayContaining(["preset.created", "preset.published", "decision.promoted"]));
    expect(audit.every((e) => e.entityType === "preset" || e.action.startsWith("decision.pro"))).toBe(true);
    expect((await api.GET("/orgs/{orgId}/audit", { params: { path: { orgId: firm } } })).data!.items.some((e) => e.action === "project.created")).toBe(true);
    const res = await fetch(`${API_URL}/orgs/${firm}/audit.csv?action=preset.published`, { headers: await authentication(lena.token) });
    expect(res.status).toBe(200);
    const lines = (await res.text()).replace(/^﻿/, "").trim().split(/\r?\n/);
    expect(lines[0]).toBe("at,actor,action,entityType,entityId,project,data,entityName");
    expect(lines.slice(1).every((l) => l.endsWith(",Firm names"))).toBe(true);
    expect((await client(max.token).GET("/orgs/{orgId}/audit", { params: { path: { orgId: firm } } })).response.status).toBe(403);
  }, 120_000);
});
