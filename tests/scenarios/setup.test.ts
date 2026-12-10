import { describe, expect, it } from "vitest";
import { client } from "../support/env";
import { invitationToken } from "../support/mail";
import { allowSeats, setPlan } from "../support/plans";
import { signUp, uniqueEmail } from "../support/users";

/** F16 setup progress (FE-028): `GET/PUT /orgs/{orgId}/setup`; the presets themselves are Library presets. */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

describe("F16 setup progress", () => {
  it("a new org has none (204); the owner saves steps and drafts; done sets completedAt; members read but can't write", async () => {
    const owner = await signUp("Setup Owner", uniqueEmail("setup"));
    const api = client(owner.token);
    const org = (await api.POST("/orgs", { body: { name: "Setup Firm", slug: slug("setup") } })).data!;
    await allowSeats(org.id);
    const none = await api.GET("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } } });
    expect(none.response.status).toBe(204);

    const rules = (await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind: "rule_set", name: "Setup rules", start: { mode: "empty" } } })).data!;
    const started = await api.PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { status: "in_progress", step: "measure", ruleSetPresetId: rules.id } });
    expect(started.data).toMatchObject({ status: "in_progress", step: "measure", ruleSetPresetId: rules.id, startedBy: { id: owner.id } });
    expect(started.data!.completedAt).toBeUndefined();
    // Leaving and coming back: the step and the drafts are kept.
    await api.PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { step: "items" } });
    expect((await api.GET("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } } })).data).toMatchObject({ step: "items", ruleSetPresetId: rules.id });

    const email = uniqueEmail("setup-member");
    await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email, role: "member" } });
    const member = await signUp("Setup Member", email);
    await client(member.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
    expect((await client(member.token).GET("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } } })).data).toMatchObject({ status: "in_progress" });
    expect((await client(member.token).PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { status: "done" } })).response.status).toBe(403);

    const done = (await api.PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { status: "done", step: "review" } })).data!;
    expect(done.status).toBe("done");
    expect(done.completedAt).toBeTruthy();
    const me = (await api.GET("/me")).data!;
    expect(me.memberships.find((m) => m.org.id === org.id)!.org.setup).toMatchObject({ status: "done" });
  });

  it("review C-36: a second admin opens the same drafts as they are, or starts separately and becomes the starter", async () => {
    const owner = await signUp("Setup First", uniqueEmail("setup-first"));
    const api = client(owner.token);
    const org = (await api.POST("/orgs", { body: { name: "Two Admins", slug: slug("two-admins") } })).data!;
    await allowSeats(org.id);
    await setPlan(owner, org.id, "professional");      // a copy is a second company rule set (Free allows one)
    const rules = (await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind: "rule_set", name: "First rules", start: { mode: "empty" } } })).data!;
    await api.PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { status: "in_progress", step: "measure", ruleSetPresetId: rules.id } });
    const email = uniqueEmail("setup-second");
    await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email, role: "admin" } });
    const second = await signUp("Setup Second", email);
    const other = client(second.token);
    await other.POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
    // Working in the same drafts (a step saved) keeps the first person as the starter.
    const joined = await other.PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { step: "items", ruleSetPresetId: rules.id } });
    expect(joined.data).toMatchObject({ step: "items", startedBy: { id: owner.id } });
    // "Start separately": a copy of the draft becomes the setup, and its starter is the second admin.
    const copy = (await other.POST("/orgs/{orgId}/presets", { params: { path: { orgId: org.id } }, body: { kind: "rule_set", name: "First rules (Setup Second)", start: { mode: "copy", fromVersionId: rules.draft!.id } } })).data!;
    const separate = await other.PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { status: "in_progress", step: "measure", ruleSetPresetId: copy.id } });
    expect(separate.data).toMatchObject({ ruleSetPresetId: copy.id, startedBy: { id: second.id, name: "Setup Second" } });
  });
});

describe("start from your last BoQ (review D-39)", () => {
  it("a second-project wizard copies the first BoQ's setup as drafts: its presets and its project's name answers", async () => {
    const owner = await signUp("Setup Again", uniqueEmail("setup-boq"));
    const api = client(owner.token);
    const org = (await api.POST("/orgs", { body: { name: "Repeat Firm", slug: slug("repeat") } })).data!;
    const project = (await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "First house" } })).data!;
    const codes = (await api.GET("/orgs/{orgId}/presets", { params: { path: { orgId: org.id }, query: { kind: "classification" } } })).data!
      .find((p) => p.slug === "acme-cost-codes")!.latestPublishedVersion!.id;
    const boq = (await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId: project.id } }, body: { name: "House BoQ", inputs: { classificationVersionIds: [codes] } } })).data!;
    const answered = await api.POST("/projects/{projectId}/decisions", {
      params: { path: { projectId: project.id } },
      body: { decisions: [{ questionId: "name:material:Beton C25", kind: "unknown_name", answer: "concrete" }], addToProjectDictionary: false },
    });
    expect(answered.response.status).toBeLessThan(300);

    const started = await api.POST("/orgs/{orgId}/setup/from-boq", { params: { path: { orgId: org.id } }, body: { boqId: boq.id, names: { ruleSet: "Our rules" } } });
    expect(started.response.status).toBe(200);
    expect(started.data!.created).toEqual(["rule_set", "classification", "dictionary"]);
    expect(started.data!.answers).toBe(1);
    const preset = async (id: string) => (await api.GET("/presets/{presetId}", { params: { path: { presetId: id } } })).data!;
    const draftDoc = async (id: string) => {
      const p = await preset(id);
      expect(p.draft).toBeTruthy();
      expect(p.latestPublishedVersion ?? null).toBeNull();          // nothing published
      return (await api.GET("/preset-versions/{presetVersionId}", { params: { path: { presetVersionId: p.draft!.id } } })).data!.doc as Record<string, unknown>;
    };
    const rules = await preset(started.data!.ruleSetPresetId);
    expect(rules.name).toBe("Our rules");
    const items = await draftDoc(started.data!.classificationPresetId) as { codeList: { codes: { code: string }[] } };
    expect(items.codeList.codes.map((c) => c.code)).toContain("A.01");
    const names = await draftDoc(started.data!.dictionaryPresetId) as { entries: { id: string; term: string }[] };
    expect(names.entries).toContainEqual(expect.objectContaining({ id: "answer:material:Beton C25", term: "concrete" }));

    // The wizard then continues these drafts (PUT setup), as after "Make it ours".
    const saved = await api.PUT("/orgs/{orgId}/setup", { params: { path: { orgId: org.id } }, body: { status: "in_progress", step: "measure", ruleSetPresetId: started.data!.ruleSetPresetId, classificationPresetId: started.data!.classificationPresetId, dictionaryPresetId: started.data!.dictionaryPresetId } });
    expect(saved.response.status).toBe(200);
    // Run again: the org's own presets are continued, not copied twice.
    const again = await api.POST("/orgs/{orgId}/setup/from-boq", { params: { path: { orgId: org.id } }, body: { boqId: boq.id } });
    expect(again.data).toMatchObject({ created: [], ruleSetPresetId: started.data!.ruleSetPresetId, answers: 1 });

    const stranger = await signUp("Other Firm", uniqueEmail("setup-boq-other"));
    const theirs = (await client(stranger.token).POST("/orgs", { body: { name: "Other Firm", slug: slug("other") } })).data!;
    const foreign = await client(stranger.token).POST("/orgs/{orgId}/setup/from-boq", { params: { path: { orgId: theirs.id } }, body: { boqId: boq.id } });
    expect(foreign.response.status).toBe(404);
  }, 120_000);
});
