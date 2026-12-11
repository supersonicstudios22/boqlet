import { describe, expect, it } from "vitest";
import { authentication, client, ROOT_URL } from "../support/env";
import { invitationToken } from "../support/mail";
import { allowProjects, allowSeats } from "../support/plans";
import { STUDIO_SLUG, signUp, uniqueEmail, user, type TestUser } from "../support/users";

/** F02 projects: acceptance criteria and behaviour, through the API only. */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const PERMISSION_KEYS = [
  "view", "edit", "archive", "manageMembers", "editModels", "editBoqs", "answerQuestions", "editLines",
  "editPresets", "saveVersion", "approve", "confirm", "reopen", "share", "revokeShares", "seeAudit",
].sort();

async function freeOrg() {
  const owner = await signUp("Project Owner", uniqueEmail("proj"));
  const { data: org } = await client(owner.token).POST("/orgs", { body: { name: "Projects Firm", slug: slug("proj") } });
  return { owner, org: org! };
}
const createProject = (u: TestUser, orgId: string, name: string, extra: Record<string, unknown> = {}) =>
  client(u.token).POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name, ...extra } });

async function studioDemo() {
  const olivia = await user("olivia");
  const { data } = await client(olivia.token).GET("/me");
  return data!.memberships.find((m) => m.org.slug === STUDIO_SLUG)!.org;
}

describe("F02 projects", () => {
  it("the creator is the lead; the project gets its own dictionary and the org's defaults", async () => {
    const { owner, org } = await freeOrg();
    const { data: project, response } = await createProject(owner, org.id, "Tower A", { code: "TA-1", client: "City" });
    expect(response.status).toBe(201);
    expect(project).toMatchObject({ name: "Tower A", code: "TA-1", status: "active", myRole: "lead", currency: "EUR", unitSystem: "metric" });
    expect(project!.projectDictionaryId).toBeTruthy();
    expect(project!.defaults.ruleSetVersionId).toBeTruthy();
    expect(Object.keys(project!.permissions).sort()).toEqual(PERMISSION_KEYS);
  });

  it("E-36: the creation form's prefill is what a project gets without choosing; a Dutch locale adds the Dutch seed; a choice is kept", async () => {
    const { owner, org } = await freeOrg();
    const api = client(owner.token);
    const suggested = (await api.GET("/orgs/{orgId}/project-defaults", { params: { path: { orgId: org.id } } })).data!;
    expect(suggested.ruleSetVersionId).toBeTruthy();
    const plain = (await createProject(owner, org.id, "Plain")).data!;
    expect(plain.defaults).toMatchObject({ ruleSetVersionId: suggested.ruleSetVersionId, classificationVersionIds: suggested.classificationVersionIds, dictionaryVersionIds: suggested.dictionaryVersionIds });
    const dutch = (await api.GET("/orgs/{orgId}/project-defaults", { params: { path: { orgId: org.id }, query: { locale: "nl-NL" } } })).data!;
    expect(dutch.dictionaryVersionIds!.length).toBe(suggested.dictionaryVersionIds!.length + 1);
    // The form sends what the person chose (here the Dutch seed with an English project): the project keeps it.
    // Free allows one active project: "Plain" is archived first, or the create answers 402.
    await api.POST("/projects/{projectId}/archive", { params: { path: { projectId: plain.id } } });
    const chosen = (await createProject(owner, org.id, "Chosen", { defaults: dutch })).data!;
    expect(chosen.defaults.dictionaryVersionIds).toEqual(dutch.dictionaryVersionIds);
    // Another org's member doesn't see this org's defaults.
    const stranger = await signUp("Stranger", uniqueEmail("str"));
    expect((await client(stranger.token).GET("/orgs/{orgId}/project-defaults", { params: { path: { orgId: org.id } } })).response.status).toBe(404);
  });

  it("F02-AC1 creating beyond activeProjects answers 402; archiving one frees the slot; the sample doesn't count", async () => {
    const { owner, org } = await freeOrg(); // Free plan: one active project
    const { data: first } = await createProject(owner, org.id, "First");
    const over = await createProject(owner, org.id, "Second");
    expect(over.response.status).toBe(402);
    expect(over.error).toMatchObject({ code: "limit_reached", details: { limit: "activeProjects", current: 1, max: 1 } });
    const sample = await createProject(owner, org.id, "Duplex sample", { sample: "duplex" });
    expect(sample.response.status).toBe(201);
    expect(sample.data!.sample).toBe(true);
    await client(owner.token).POST("/projects/{projectId}/archive", { params: { path: { projectId: first!.id } } });
    expect((await createProject(owner, org.id, "Second")).response.status).toBe(201);
    // Restoring the first would exceed the limit again.
    const restore = await client(owner.token).POST("/projects/{projectId}/unarchive", { params: { path: { projectId: first!.id } } });
    expect(restore.response.status).toBe(402);
  });

  it("P70: a new org starts empty; the samples are listed with their credit and licence; one of each per person", async () => {
    const { owner, org } = await freeOrg();
    const api = client(owner.token);
    expect((await api.GET("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } } })).data).toEqual([]);
    const catalogue = (await api.GET("/sample-projects")).data!;
    expect(catalogue.map((e) => e.id)).toEqual(["fzk_haus", "kit_office", "smiley_west", "gymzaal", "clinic", "esplanades"]);
    for (const e of catalogue) {
      expect(e.credit).toBeTruthy();
      expect(e.licence).toBeTruthy();
      expect(e.sourceUrl).toMatch(/^https:\/\//);
    }
    expect(catalogue.find((e) => e.id === "clinic")!.disciplines).toEqual(["architecture", "structure"]);
    const first = await createProject(owner, org.id, "Duplex (sample)", { sample: "duplex" });
    expect(first.response.status).toBe(201);
    const again = await createProject(owner, org.id, "Duplex again", { sample: "duplex" });
    expect(again.response.status).toBe(409);
    expect(again.error).toMatchObject({ code: "sample_exists", details: { projectId: first.data!.id } });
  });

  it("C-34: the Duplex sample, imported, is outside the limit; its example answer is the sample's and the party wall's volume stays open", async () => {
    const { owner, org } = await freeOrg();
    const api = client(owner.token);
    const imported = (await createProject(owner, org.id, "Duplex (sample)", { sample: "duplex" })).data!;
    const projects = (await api.GET("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } } })).data!;
    expect(projects.map((p) => ({ name: p.name, sample: p.sample, myRole: p.myRole }))).toEqual([{ name: "Duplex (sample)", sample: true, myRole: "lead" }]);
    const sample = projects[0]!;
    expect(sample.id).toBe(imported.id);
    // Not counted: the firm's one Free project still fits.
    expect((await createProject(owner, org.id, "Our first")).response.status).toBe(201);
    // "Duplex project answers" goes with the sample (C-42); the example presets are its inputs.
    const project = (await api.GET("/projects/{projectId}", { params: { path: { projectId: sample.id } } })).data!;
    expect(project.defaults.dictionaryVersionIds).toHaveLength(2);

    // The parse and the sample BoQ run in the background.
    const deadline = Date.now() + 240_000;
    let boq;
    for (;;) {
      boq = (await api.GET("/projects/{projectId}/boqs", { params: { path: { projectId: sample.id } } })).data?.[0];
      if (boq?.currentRevision.currentRun?.status && !["queued", "running"].includes(boq.currentRevision.currentRun.status)) break;
      if (Date.now() > deadline) throw new Error(`sample BoQ not generated: ${JSON.stringify(boq?.currentRevision.currentRun ?? null)}`);
      await new Promise((r) => setTimeout(r, 1000));
    }
    expect(boq.name).toBe("Duplex quantities");
    expect(boq.description).toMatch(/left open on purpose/);
    const decisions = (await api.GET("/projects/{projectId}/decisions", { params: { path: { projectId: sample.id } } })).data!;
    expect(decisions.map((d) => ({ q: d.questionId, by: d.decidedBy?.name }))).toEqual([
      { q: "contradiction:thickness:IfcWall:Party Wall - CMU Residential Unit Dimising Wall", by: "boqlet sample" },
    ]);
    expect(decisions[0]!.decidedBy?.id).not.toBe(owner.id);
    expect(decisions[0]!.note).toMatch(/not from a person/);
    // Gap G-010: the example answer reads like the question it answers (C-18), not its id and "reported".
    expect(decisions[0]).toMatchObject({
      questionCode: "question.contradiction",
      questionParams: { quantity: "thickness", typeName: "Party Wall - CMU Residential Unit Dimising Wall" },
      answerType: { kind: "choice" },
    });
    expect(decisions[0]!.summary).not.toBe(decisions[0]!.questionId);
    const csv = await fetch(`${ROOT_URL}/api/v1/projects/${sample.id}/decisions.csv`, { headers: await authentication(owner.token) });
    const example = (await csv.text()).split(/\r?\n/).find((l) => l.includes("contradiction:thickness"))!;
    expect(example).toContain(",reported,Use the thickness stated in the file,");
    const questions = (await api.GET("/runs/{runId}/questions", { params: { path: { runId: boq.currentRevision.currentRun!.id } } })).data!;
    // the answered question is listed with its answer, as one answered in the app is
    expect(questions.find((q) => q.id === decisions[0]!.questionId)?.decision?.answer).toBe("reported");
    const volume = questions.find((q) => q.id === "contradiction:volume:IfcWall:Party Wall - CMU Residential Unit Dimising Wall");
    expect(volume).toBeTruthy();
    expect(volume!.decision ?? null).toBeNull();
    // Review C-50: the card counts the questions the Questions tab lists as open, and the blocking ones among them.
    const open = questions.filter((q) => !q.decision);
    const listed = (await api.GET("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } } })).data!.find((p) => p.id === sample.id)!;
    expect(listed.counts).toMatchObject({ boqs: 1, openQuestions: open.length, blockingQuestions: open.filter((q) => q.blocking).length });
    expect(listed.counts!.openQuestions).toBeGreaterThanOrEqual(1);
  });

  it("F02-AC2 a member without a project role doesn't see the project and gets 404", async () => {
    const org = await studioDemo();
    const ivana = await user("ivana"); // library editor, not on the Duplex project
    const { data: list } = await client(ivana.token).GET("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } } });
    expect(list!.map((p) => p.name)).not.toContain("Duplex");
    const olivia = await user("olivia");
    const { data: all } = await client(olivia.token).GET("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } } });
    const duplex = all!.find((p) => p.name === "Duplex")!;
    const direct = await client(ivana.token).GET("/projects/{projectId}", { params: { path: { projectId: duplex.id } } });
    expect(direct.response.status).toBe(404);
    const victor = await user("victor");
    const asViewer = await client(victor.token).GET("/projects/{projectId}", { params: { path: { projectId: duplex.id } } });
    expect(asViewer.data!.myRole).toBe("viewer");
    expect(asViewer.data!.permissions).toMatchObject({ view: true, edit: false, editBoqs: false });
  });

  it("F02-AC3 project members are org members only", async () => {
    const { owner, org } = await freeOrg();
    const { data: project } = await createProject(owner, org.id, "Members");
    const outsider = await signUp("Outsider", uniqueEmail("out"));
    const refused = await client(owner.token).POST("/projects/{projectId}/members", { params: { path: { projectId: project!.id } }, body: { userId: outsider.id, role: "viewer" } });
    expect(refused.response.status).toBe(409);
    expect(refused.error).toMatchObject({ code: "not_org_member" });
  });

  it("an org member added to a project sees it with that role", async () => {
    const org = await studioDemo();
    const olivia = await user("olivia");
    const ivana = await user("ivana");
    const { data: project } = await createProject(olivia, org.id, `Team ${Date.now()}`);
    const added = await client(olivia.token).POST("/projects/{projectId}/members", { params: { path: { projectId: project!.id } }, body: { userId: ivana.id, role: "estimator" } });
    expect(added.response.status).toBe(201);
    const { data } = await client(ivana.token).GET("/projects/{projectId}", { params: { path: { projectId: project!.id } } });
    expect(data!.myRole).toBe("estimator");
    // Only leads manage members.
    const marko = await user("marko");
    const denied = await client(ivana.token).POST("/projects/{projectId}/members", { params: { path: { projectId: project!.id } }, body: { userId: marko.id, role: "viewer" } });
    expect(denied.response.status).toBe(403);
  });

  it("F02-AC4 an archived project rejects writes with 409 project_archived and can be restored", async () => {
    const { owner, org } = await freeOrg();
    const { data: project } = await createProject(owner, org.id, "Archive me");
    const path = { projectId: project!.id };
    const { data: archived } = await client(owner.token).POST("/projects/{projectId}/archive", { params: { path } });
    expect(archived!.status).toBe("archived");
    expect(archived!.permissions).toMatchObject({ view: true, edit: false, editBoqs: false, archive: true });
    const write = await client(owner.token).PATCH("/projects/{projectId}", { params: { path }, body: { name: "Changed" } });
    expect(write.response.status).toBe(409);
    expect(write.error).toMatchObject({ code: "project_archived" });
    const { data: restored } = await client(owner.token).POST("/projects/{projectId}/unarchive", { params: { path } });
    expect(restored!.status).toBe("active");
  });

  it("project actions are audited and listed for leads", async () => {
    const { owner, org } = await freeOrg();
    const { data: project } = await createProject(owner, org.id, "Audited");
    await client(owner.token).PATCH("/projects/{projectId}", { params: { path: { projectId: project!.id } }, body: { client: "New client" } });
    const { data } = await client(owner.token).GET("/projects/{projectId}/audit", { params: { path: { projectId: project!.id } } });
    expect(data!.items.map((e) => e.action)).toEqual(expect.arrayContaining(["project.created", "project.updated"]));
  });
});

/**
 * Review A-44 (LEAD-002, DEC-44): project defaults are versions, not "latest": a v2 of the firm's rule set shows as
 * available on the project and its BoQs, and moves them only by an explicit action; an archived default is flagged.
 */
describe("C-32 who may create projects", () => {
  it("with projectCreation leads_and_admins a member gets 403, a project lead and an admin may, and a sample stays open", async () => {
    const { owner, org } = await freeOrg();
    await allowSeats(org.id, 10);
    await allowProjects(org.id, 10);
    const join = async (name: string, role: "member" | "admin") => {
      const email = uniqueEmail(name.toLowerCase());
      await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email, role } });
      const person = await signUp(name, email);
      const token = await invitationToken(email);
      expect((await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token } } })).response.status).toBe(200);
      return person;
    };
    const member = await join("Mira", "member");
    const lead = await join("Luka", "member"); // stays without a project of his own
    const admin = await join("Ada", "admin");
    // The default (not set) is every member, as before.
    expect((await createProject(member, org.id, "Before")).response.status).toBe(201);

    const patched = await client(owner.token).PATCH("/orgs/{orgId}", { params: { path: { orgId: org.id } }, body: { settings: { projectCreation: "leads_and_admins" } } });
    expect(patched.data!.settings.projectCreation).toBe("leads_and_admins");
    // Luka leads no project: refused, but a sample (training) stays open to him.
    const refused = await createProject(lead, org.id, "Stray");
    expect(refused.response.status).toBe(403);
    expect(refused.error).toMatchObject({ code: "forbidden", details: { setting: "projectCreation" } });
    expect((await createProject(lead, org.id, "Training", { sample: "duplex" })).response.status).toBe(201);
    // Leading that sample doesn't make him a lead who may create (QA BUG-006).
    expect((await createProject(lead, org.id, "After the sample")).error).toMatchObject({ code: "forbidden", details: { setting: "projectCreation" } });
    // Mira leads "Before": a lead of a project of the org may create.
    expect((await createProject(member, org.id, "Led by Mira")).response.status).toBe(201);
    expect((await createProject(admin, org.id, "By the admin")).response.status).toBe(201);
    expect((await createProject(owner, org.id, "By the owner")).response.status).toBe(201);
  });
});

describe("A-44 project defaults and newer preset versions", () => {
  it("House A shows v2 available; moving its defaults gives v2 to new BoQs; existing BoQs move only by 'move to latest'", async () => {
    const [olivia, ivana] = await Promise.all([user("olivia"), user("ivana")]);
    const studio = await studioDemo();
    const lib = client(ivana.token);
    const own = client(olivia.token);
    const system = (await own.GET("/orgs/{orgId}/presets", { params: { path: { orgId: studio.id }, query: { kind: "rule_set", layer: "system" } } })).data!;
    const asModelled = system.find((p) => p.slug === "as-modelled")!.latestPublishedVersion!.id;
    const preset = (await lib.POST("/orgs/{orgId}/presets", { params: { path: { orgId: studio.id } }, body: { kind: "rule_set", name: `Firm rules ${slug("r")}`, start: { mode: "copy", fromVersionId: asModelled } } })).data!;
    const v1 = (await lib.POST("/presets/{presetId}/publish", { params: { path: { presetId: preset.id } }, body: { changeNote: "v1" } })).data!;
    const houseA = (await createProject(olivia, studio.id, `House A ${slug("a")}`, { defaults: { ruleSetVersionId: v1.id } })).data!;
    expect(houseA.defaultPresets).toEqual([expect.objectContaining({ versionId: v1.id, presetId: preset.id, kind: "rule_set", number: 1, archived: false })]);
    expect(houseA.defaultPresets![0]!.newerVersionAvailable ?? null).toBeNull();
    const old = (await own.POST("/projects/{projectId}/boqs", { params: { path: { projectId: houseA.id } }, body: { name: "Before v2" } })).data!;
    expect(old.currentRevision.inputs.ruleSetVersionId).toBe(v1.id);

    const doc = (await lib.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: v1.id } } })).data!.doc as Record<string, unknown>;
    await lib.PUT("/presets/{presetId}/draft", { params: { path: { presetId: preset.id } }, body: { doc: { ...doc, name: "Firm rules (v2)" } } });
    const v2 = (await lib.POST("/presets/{presetId}/publish", { params: { path: { presetId: preset.id } }, body: { changeNote: "v2" } })).data!;

    const seen = (await own.GET("/projects/{projectId}", { params: { path: { projectId: houseA.id } } })).data!;
    expect(seen.defaultPresets![0]).toMatchObject({ versionId: v1.id, newerVersionAvailable: 2, latestVersionId: v2.id });
    const boq = (await own.GET("/boqs/{boqId}", { params: { path: { boqId: old.id } } })).data!;
    expect(boq.newPresetVersionsAvailable).toBe(true);
    expect(boq.currentRevision.presetInputs!.find((p) => p.presetId === preset.id)).toMatchObject({ versionId: v1.id, newerVersionAvailable: 2 });
    // A new BoQ still starts from the project's default, v1, until the project moves.
    const stillV1 = (await own.POST("/projects/{projectId}/boqs", { params: { path: { projectId: houseA.id } }, body: { name: "Still v1" } })).data!;
    expect(stillV1.currentRevision.inputs.ruleSetVersionId).toBe(v1.id);
    expect((await own.PATCH("/projects/{projectId}", { params: { path: { projectId: houseA.id } }, body: { defaults: { ...seen.defaults, ruleSetVersionId: v2.id } } })).response.status).toBe(200);
    const fresh = (await own.POST("/projects/{projectId}/boqs", { params: { path: { projectId: houseA.id } }, body: { name: "After the move" } })).data!;
    expect(fresh.currentRevision.inputs.ruleSetVersionId).toBe(v2.id);
    expect(fresh.newPresetVersionsAvailable).toBe(false);
    expect((await own.GET("/boqs/{boqId}", { params: { path: { boqId: old.id } } })).data!.currentRevision.inputs.ruleSetVersionId).toBe(v1.id);

    // The bulk move from Where used: both v1 BoQs move (pending, not regenerated); another project's defaults too.
    const houseB = (await createProject(olivia, studio.id, `House B ${slug("b")}`, { defaults: { ruleSetVersionId: v1.id } })).data!;
    const moved = await own.POST("/presets/{presetId}/move-to-latest", { params: { path: { presetId: preset.id } }, body: { projectDefaults: true } });
    expect(moved.error).toBeUndefined();
    expect(moved.data!.latestVersionId).toBe(v2.id);
    expect(moved.data!.moved.map((m) => m.boqId).sort()).toEqual([old.id, stillV1.id].sort());
    expect(moved.data!.projects.map((p) => p.projectId)).toEqual([houseB.id]);
    const after = (await own.GET("/boqs/{boqId}", { params: { path: { boqId: old.id } } })).data!;
    expect(after.currentRevision.inputs.ruleSetVersionId).toBe(v2.id);
    expect((await own.GET("/projects/{projectId}", { params: { path: { projectId: houseB.id } } })).data!.defaults.ruleSetVersionId).toBe(v2.id);
    // Nothing left to move.
    const again = (await own.POST("/presets/{presetId}/move-to-latest", { params: { path: { presetId: preset.id } }, body: {} })).data!;
    expect(again.moved).toEqual([]);

    // An archived default is flagged on the project.
    expect((await lib.POST("/presets/{presetId}/archive", { params: { path: { presetId: preset.id } } })).response.status).toBe(200);
    expect((await own.GET("/projects/{projectId}", { params: { path: { projectId: houseA.id } } })).data!.defaultPresets![0]).toMatchObject({ presetId: preset.id, archived: true });
  });
});

/**
 * Review D-31 (LEAD-014, FM-101): teams with a default project role; a project staffed by people, teams or another
 * project's members in one step (the project role wins over a team's default); several people removed at once, the
 * project keeping a lead; an invitation that names the projects the person joins.
 */
describe("D-31 teams and bulk staffing", () => {
  it("adding a team adds all its members with the team's role; copy from a project; bulk remove keeps a lead", async () => {
    const { owner, org } = await freeOrg();
    await allowSeats(org.id, 10);
    await allowProjects(org.id, 10);
    const api = client(owner.token);
    const join = async (name: string) => {
      const email = uniqueEmail(name.toLowerCase());
      await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email, role: "member" } });
      const person = await signUp(name, email);
      const token = await invitationToken(email);
      expect((await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token } } })).response.status).toBe(200);
      return person;
    };
    const [mira, luka, ana] = [await join("Mira"), await join("Luka"), await join("Ana")];
    const outsider = await signUp("Outsider", uniqueEmail("outsider"));

    // Owners and admins manage teams; every member reads them.
    const stranger = await api.POST("/orgs/{orgId}/teams", { params: { path: { orgId: org.id } }, body: { name: "Estimating", defaultRole: "estimator", memberIds: [outsider.id] } });
    expect(stranger.response.status).toBe(400);
    expect(stranger.error).toMatchObject({ code: "not_org_member" });
    const { data: team, response } = await api.POST("/orgs/{orgId}/teams", { params: { path: { orgId: org.id } }, body: { name: "Estimating", defaultRole: "estimator", memberIds: [mira.id, luka.id] } });
    expect(response.status).toBe(201);
    expect(team!.members.map((m) => m.id).sort()).toEqual([mira.id, luka.id].sort());
    expect((await api.POST("/orgs/{orgId}/teams", { params: { path: { orgId: org.id } }, body: { name: "estimating", defaultRole: "viewer" } })).error).toMatchObject({ code: "team_name_taken" });
    expect((await client(mira.token).GET("/orgs/{orgId}/teams", { params: { path: { orgId: org.id } } })).data!.map((t) => t.name)).toEqual(["Estimating"]);
    expect((await client(mira.token).POST("/orgs/{orgId}/teams", { params: { path: { orgId: org.id } }, body: { name: "Mine", defaultRole: "viewer" } })).response.status).toBe(403);

    // A team on a project: its members with the team's role; Luka, already a viewer, keeps his role.
    const { data: first } = await createProject(owner, org.id, "Tower A");
    await api.POST("/projects/{projectId}/members", { params: { path: { projectId: first!.id } }, body: { userId: luka.id, role: "viewer" } });
    const staffed = await api.POST("/projects/{projectId}/members/bulk", { params: { path: { projectId: first!.id } }, body: { teamIds: [team!.id] } });
    expect(staffed.response.status).toBe(200);
    expect(staffed.data!.added.map((m) => [m.user.id, m.role])).toEqual([[mira.id, "estimator"]]);
    expect(staffed.data!.skipped).toEqual([{ userId: luka.id, reason: "already_member" }]);
    const roles = async (projectId: string) =>
      Object.fromEntries((await api.GET("/projects/{projectId}/members", { params: { path: { projectId } } })).data!.map((m) => [m.user.id, m.role]));
    expect(await roles(first!.id)).toEqual({ [owner.id]: "lead", [mira.id]: "estimator", [luka.id]: "viewer" });
    expect((await client(mira.token).GET("/projects/{projectId}", { params: { path: { projectId: first!.id } } })).data!.myRole).toBe("estimator");
    // Review E-38: the members list says who came with the team; Luka, added by hand before, did not.
    const via = async (projectId: string) =>
      Object.fromEntries((await api.GET("/projects/{projectId}/members", { params: { path: { projectId } } })).data!.map((m) => [m.user.id, m.viaTeam ?? null]));
    expect(await via(first!.id)).toEqual({ [owner.id]: null, [mira.id]: { id: team!.id, name: "Estimating" }, [luka.id]: null });

    // People need a role; another project's members come with theirs; an outsider is skipped.
    const { data: second } = await createProject(owner, org.id, "Tower B");
    expect((await api.POST("/projects/{projectId}/members/bulk", { params: { path: { projectId: second!.id } }, body: { userIds: [ana.id] } })).response.status).toBe(400);
    const copied = await api.POST("/projects/{projectId}/members/bulk", { params: { path: { projectId: second!.id } }, body: { fromProjectId: first!.id } });
    expect(copied.data!.skipped).toEqual([{ userId: owner.id, reason: "already_member" }]);
    const people = await api.POST("/projects/{projectId}/members/bulk", { params: { path: { projectId: second!.id } }, body: { userIds: [ana.id, outsider.id], role: "approver" } });
    expect(people.data!.skipped).toEqual([{ userId: outsider.id, reason: "not_org_member" }]);
    expect(await roles(second!.id)).toEqual({ [owner.id]: "lead", [ana.id]: "approver", [mira.id]: "estimator", [luka.id]: "viewer" });
    // Only those who manage members.
    expect((await client(mira.token).POST("/projects/{projectId}/members/bulk", { params: { path: { projectId: second!.id } }, body: { teamIds: [team!.id] } })).response.status).toBe(403);

    // Bulk remove: never the last lead (nothing removed), then the others in one call.
    const lastLead = await api.POST("/projects/{projectId}/members/remove", { params: { path: { projectId: second!.id } }, body: { userIds: [owner.id, mira.id] } });
    expect(lastLead.error).toMatchObject({ code: "last_lead" });
    expect(Object.keys(await roles(second!.id))).toHaveLength(4);
    const removed = await api.POST("/projects/{projectId}/members/remove", { params: { path: { projectId: second!.id } }, body: { userIds: [mira.id, luka.id, outsider.id] } });
    expect(removed.data!.removed.sort()).toEqual([mira.id, luka.id].sort());
    expect(await roles(second!.id)).toEqual({ [owner.id]: "lead", [ana.id]: "approver" });

    // Editing and deleting a team doesn't touch the projects it staffed.
    const renamed = await client(owner.token).PATCH("/teams/{teamId}", { params: { path: { teamId: team!.id } }, body: { name: "Cost team", defaultRole: "viewer", memberIds: [mira.id] } });
    expect(renamed.data).toMatchObject({ name: "Cost team", defaultRole: "viewer", members: [{ id: mira.id }] });
    expect((await via(first!.id))[mira.id]).toEqual({ id: team!.id, name: "Cost team" });
    expect((await api.DELETE("/teams/{teamId}", { params: { path: { teamId: team!.id } } })).response.status).toBe(204);
    expect((await roles(first!.id))[mira.id]).toBe("estimator");
    // E-38: a deleted team is still named, with its last name.
    expect((await via(first!.id))[mira.id]).toEqual({ id: null, name: "Cost team" });
  });

  it("E-38: an invitation to two projects with two roles joins each with its own", async () => {
    const { owner, org } = await freeOrg();
    await allowSeats(org.id, 10);
    await allowProjects(org.id, 10);
    const { data: north } = await createProject(owner, org.id, "North wing");
    const { data: south } = await createProject(owner, org.id, "South wing");
    const email = uniqueEmail("tworoles");
    const invited = await client(owner.token).POST("/orgs/{orgId}/invitations", {
      params: { path: { orgId: org.id } },
      body: { email, role: "member", projects: [{ projectId: north!.id, role: "estimator" }, { projectId: south!.id, role: "approver" }] },
    });
    expect(invited.response.status).toBe(201);
    const person = await signUp("Nina", email);
    const token = await invitationToken(email);
    expect((await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token } } })).response.status).toBe(200);
    const roleIn = async (projectId: string) => (await client(person.token).GET("/projects/{projectId}", { params: { path: { projectId } } })).data!.myRole;
    expect(await roleIn(north!.id)).toBe("estimator");
    expect(await roleIn(south!.id)).toBe("approver");
  });

  it("an invitation names projects; accepting joins them with their roles", async () => {
    const { owner, org } = await freeOrg();
    await allowSeats(org.id, 10);
    await allowProjects(org.id, 10);
    const { data: project } = await createProject(owner, org.id, "Station");
    const email = uniqueEmail("staffed");
    const invited = await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email, role: "member", projects: [{ projectId: project!.id, role: "estimator" }] } });
    expect(invited.response.status).toBe(201);
    expect(invited.data!.projects).toEqual([{ projectId: project!.id, role: "estimator", projectName: "Station" }]);
    const person = await signUp("Petra", email);
    const token = await invitationToken(email);
    expect((await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token } } })).response.status).toBe(200);
    expect((await client(person.token).GET("/projects/{projectId}", { params: { path: { projectId: project!.id } } })).data!.myRole).toBe("estimator");
    const elsewhere = await freeOrg();
    const { data: foreign } = await createProject(elsewhere.owner, elsewhere.org.id, "Not yours");
    const refused = await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email: uniqueEmail("nope"), role: "member", projects: [{ projectId: foreign!.id, role: "viewer" }] } });
    expect(refused.response.status).toBe(400);
  });
});
