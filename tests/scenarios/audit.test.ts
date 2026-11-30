import { beforeAll, describe, expect, it } from "vitest";
import { API_URL, client, authentication } from "../support/env";
import { invitationToken } from "../support/mail";
import { allowSeats } from "../support/plans";
import { signUp, uniqueEmail, type TestUser } from "../support/users";

/** F09 "Audit log" (FE-033): S18 project activity and S25 org audit, with filters and CSV. */

const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

let owner: TestUser;
let member: TestUser;
let orgId: string;
let projectId: string;

beforeAll(async () => {
  owner = await signUp("Audit Owner", uniqueEmail("audit"));
  const { data: org } = await client(owner.token).POST("/orgs", { body: { name: "Audit Firm", slug: slug("audit") } });
  await allowSeats(org!.id);
  orgId = org!.id;
  const email = uniqueEmail("audit-member");
  await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId } }, body: { email, role: "member" } });
  member = await signUp("Audit Member", email);
  await client(member.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
  const { data: project } = await client(owner.token).POST("/orgs/{orgId}/projects", { params: { path: { orgId } }, body: { name: "Audited", code: "AUD-1" } });
  projectId = project!.id;
  await client(owner.token).PATCH("/projects/{projectId}", { params: { path: { projectId } }, body: { name: "Audited project" } });
  await client(owner.token).POST("/projects/{projectId}/members", { params: { path: { projectId } }, body: { userId: member.id, role: "viewer" } });
}, 60_000);

describe("project activity (S18)", () => {
  it("filters by actor, action, entity and date", async () => {
    const api = client(owner.token);
    const all = (await api.GET("/projects/{projectId}/audit", { params: { path: { projectId } } })).data!.items;
    expect(all.map((e) => e.action)).toEqual(expect.arrayContaining(["project.created", "project.updated", "project.member_added"]));
    const byAction = (await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { action: "project.updated" } } })).data!.items;
    expect(byAction.map((e) => e.action)).toEqual(["project.updated"]);
    const byEntity = (await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { entityType: "user" } } })).data!.items;
    expect(byEntity.every((e) => e.entityType === "user")).toBe(true);
    expect((await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { actorId: member.id } } })).data!.items).toEqual([]);
    const future = new Date(Date.now() + 86_400_000).toISOString();
    expect((await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { from: future } } })).data!.items).toEqual([]);
    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect((await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { to: past } } })).data!.items).toEqual([]);
  });

  it("pages with a cursor", async () => {
    const api = client(owner.token);
    const first = (await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { limit: 1 } } })).data!;
    expect(first.items).toHaveLength(1);
    const second = (await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { limit: 1, cursor: first.nextCursor! } } })).data!;
    expect(second.items[0]!.id).not.toBe(first.items[0]!.id);
  });

  it("is for leads and approvers: a viewer gets 403", async () => {
    expect((await client(member.token).GET("/projects/{projectId}/audit", { params: { path: { projectId } } })).response.status).toBe(403);
    expect((await fetch(`${API_URL}/projects/${projectId}/audit.csv`, { headers: await authentication(member.token) })).status).toBe(403);
  });
});

describe("org audit (S25)", () => {
  it("lists the org's events with filters; the CSV has the same rows", async () => {
    const api = client(owner.token);
    const joined = (await api.GET("/orgs/{orgId}/audit", { params: { path: { orgId }, query: { action: "member.joined" } } })).data!.items;
    expect(joined).toHaveLength(1);
    expect(joined[0]!.actor?.id).toBe(member.id);
    const res = await fetch(`${API_URL}/orgs/${orgId}/audit.csv?action=member.joined`, { headers: await authentication(owner.token) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/csv/);
    const lines = (await res.text()).replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe("at,actor,action,entityType,entityId,project,data,entityName");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("Audit Member");
  });

  it("is for owners and admins: a member gets 403", async () => {
    expect((await client(member.token).GET("/orgs/{orgId}/audit", { params: { path: { orgId } } })).response.status).toBe(403);
    expect((await fetch(`${API_URL}/orgs/${orgId}/audit.csv`, { headers: await authentication(member.token) })).status).toBe(403);
  });
});

describe("an audit that says what changed (review D-25, LEAD-006)", () => {
  it("an overwritten, promoted answer stays in the question's history and the CSV; audit rows carry before and after", async () => {
    // LEAD-006's repro: Estimator 1 answers, the owner promotes it, Estimator 2 overwrites it.
    const lead = await signUp("History Owner", uniqueEmail("lead006"));
    const api = client(lead.token);
    const { data: org } = await api.POST("/orgs", { body: { name: "History Firm", slug: slug("lead006") } });
    const firm = org!.id;
    await allowSeats(firm);
    const join = async (name: string) => {
      const email = uniqueEmail("lead006-est");
      await api.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: firm } }, body: { email, role: "member" } });
      const person = await signUp(name, email);
      await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token: await invitationToken(email) } } });
      return person;
    };
    const one = await join("History One");
    const two = await join("History Two");
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: firm } }, body: { name: "House" } });
    const projectId = project!.id;
    for (const person of [one, two]) await api.POST("/projects/{projectId}/members", { params: { path: { projectId } }, body: { userId: person.id, role: "estimator" } });
    const frame = "name:material:Window Frame";
    const answer = (u: TestUser, value: string) =>
      client(u.token).POST("/projects/{projectId}/decisions", { params: { path: { projectId } }, body: { decisions: [{ questionId: frame, kind: "unknown_name", answer: value, note: `by ${u.name}` }], addToProjectDictionary: false } });
    expect((await answer(one, "metal.aluminium")).response.status).toBe(200);
    const first = (await api.GET("/projects/{projectId}/decisions", { params: { path: { projectId } } })).data!.find((d) => d.questionId === frame)!;
    const { data: dictionary } = await api.POST("/orgs/{orgId}/presets", { params: { path: { orgId: firm } }, body: { kind: "dictionary", name: "Firm names", start: { mode: "empty" } } });
    expect((await api.POST("/presets/{presetId}/publish", { params: { path: { presetId: dictionary!.id } }, body: { changeNote: "Our names" } })).response.status).toBe(200);
    const promoted = await api.POST("/decisions/{decisionId}/promote", { params: { path: { decisionId: first.id } }, body: { dictionaryPresetId: dictionary!.id } });
    expect(promoted.response.status, JSON.stringify(promoted.error)).toBe(200);
    expect((await answer(two, "timber")).response.status).toBe(200);

    // The question's history: both answers, who gave them, who replaced the first, and its promotion.
    const history = (await client(one.token).GET("/projects/{projectId}/decisions/history", { params: { path: { projectId }, query: { questionId: frame } } })).data!;
    expect(history.map((d) => [d.answer, d.decidedBy?.name, d.supersededBy?.name ?? null, !!d.promotedToPresetVersionId])).toEqual([
      ["timber", "History Two", null, false],
      ["metal.aluminium", "History One", "History Two", true],
    ]);
    expect(history[1]!.cleared).toBe(false);
    expect(history[0]!.supersededAt).toBeUndefined();

    // The CSV has the current answer, then the replaced one with who replaced it.
    const res = await fetch(`${API_URL}/projects/${projectId}/decisions.csv`, { headers: await authentication(one.token) });
    const lines = (await res.text()).replace(/^﻿/, "").trim().split(/\r?\n/);
    expect(lines[0]).toBe("kind,question,question_id,answer,answer_text,note,decided_by,decided_at,used_by_latest_runs,promoted,status,replaced_at,replaced_by");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/,timber,.*,History Two,.*,no,current,,$/);
    expect(lines[2]).toMatch(/,metal\.aluminium,.*,History One,.*,yes,replaced,[^,]+,History Two$/);

    // The audit rows say from what to what.
    const events = async (action: string) => (await api.GET("/projects/{projectId}/audit", { params: { path: { projectId }, query: { action } } })).data!.items;
    const set = (await events("decision.set")).map((e) => e.data as Record<string, unknown>);
    expect(set).toContainEqual(expect.objectContaining({ questionId: frame, before: "metal.aluminium", beforeBy: "History One", after: "timber", note: "by History Two" }));
    expect(set).toContainEqual(expect.objectContaining({ questionId: frame, after: "metal.aluminium" }));
    expect(set.find((d) => d.after === "metal.aluminium")).not.toHaveProperty("before");
    const now = (await api.GET("/projects/{projectId}/decisions", { params: { path: { projectId } } })).data!.find((d) => d.questionId === frame)!;
    expect((await client(two.token).DELETE("/decisions/{decisionId}", { params: { path: { decisionId: now.id } } })).response.status).toBe(204);
    expect((await events("decision.cleared"))[0]!.data).toMatchObject({ questionId: frame, before: "timber", beforeBy: "History Two" });
    const cleared = (await client(one.token).GET("/projects/{projectId}/decisions/history", { params: { path: { projectId }, query: { questionId: frame } } })).data!;
    expect(cleared[0]).toMatchObject({ answer: "timber", cleared: true, supersededBy: { name: "History Two" } });

    // A company dictionary's version says which version and why (and a promotion, which version it made).
    const published = (await api.GET("/orgs/{orgId}/audit", { params: { path: { orgId: firm }, query: { action: "preset.published" } } })).data!.items.map((e) => e.data);
    expect(published).toContainEqual(expect.objectContaining({ kind: "dictionary", version: 1, note: "Our names" }));
    expect(published).toContainEqual(expect.objectContaining({ kind: "dictionary", version: 2, note: "Promoted project decision", entries: 1 }));
    expect((await events("decision.promoted"))[0]!.data).toMatchObject({ answer: "metal.aluminium", version: 2 });

    // A line edit and a manual line: before and after.
    const { data: boq } = await api.POST("/projects/{projectId}/boqs", { params: { path: { projectId } }, body: { name: "Audit BoQ" } });
    const edit = (quantity: number) => client(one.token).POST("/boqs/{boqId}/overrides", { params: { path: { boqId: boq!.id } }, body: { lineKey: "walls|wall-a", quantity, reason: "Checked on site" } });
    expect((await edit(12)).response.status).toBe(200);
    expect((await edit(15)).response.status).toBe(200);
    const edited = (await events("line.edited")).map((e) => (e.data as { changes: unknown[] }).changes[0]);
    expect(edited[0]).toMatchObject({ lineKey: "walls|wall-a", before: { quantity: 12 }, after: { quantity: 15, reason: "Checked on site" } });
    expect(edited[1]).toMatchObject({ lineKey: "walls|wall-a", after: { quantity: 12 } });
    expect(edited[1]).not.toHaveProperty("before");
    const { data: manual } = await client(one.token).POST("/boqs/{boqId}/manual-items", { params: { path: { boqId: boq!.id } }, body: { item: { id: "prelim-1", kind: "preliminary", description: "Site hoarding", unit: "m", quantity: 40 } } });
    await client(one.token).PATCH("/manual-items/{itemId}", { params: { path: { itemId: manual!.id } }, body: { item: { id: "prelim-1", kind: "preliminary", description: "Site hoarding", unit: "m", quantity: 55 } } });
    expect((await events("manual_line.updated"))[0]!.data).toMatchObject({ before: { quantity: 40 }, after: { quantity: 55 } });
  }, 120_000);
});
