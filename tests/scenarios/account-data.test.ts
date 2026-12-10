import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { client } from "../support/env";
import { invitationToken } from "../support/mail";
import { duplexBytes, uploadVersion } from "../support/models";
import { allowSeats } from "../support/plans";
import { signUp, uniqueEmail, user, type TestUser } from "../support/users";

/**
 * Review D-48 (FM-75): an organisation's data export (a background job, a zip through a signed URL) and a
 * person deleting their own account (anonymised: "Deleted user" wherever they are named).
 */

const ENGINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "engine");
const python = process.env.IFC_BOQ_PYTHON ?? (existsSync(path.join(ENGINE, ".venv", "Scripts", "python.exe")) ? path.join(ENGINE, ".venv", "Scripts", "python.exe") : path.join(ENGINE, ".venv", "bin", "python"));
const slug = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

async function newOwnerWithOrg(prefix: string) {
  const owner = await signUp("Owner Person", uniqueEmail(prefix));
  const { data: org, response } = await client(owner.token).POST("/orgs", { body: { name: "Export Firm", slug: slug(prefix) } });
  expect(response.status).toBe(201);
  await allowSeats(org!.id, 25);
  return { owner, org: org! };
}

async function inviteAndJoin(owner: TestUser, orgId: string, name: string, role: "admin" | "member" | "owner") {
  const email = uniqueEmail("person");
  expect((await client(owner.token).POST("/orgs/{orgId}/invitations", { params: { path: { orgId } }, body: { email, role } })).response.status).toBe(201);
  const person = await signUp(name, email);
  const token = await invitationToken(email);
  expect((await client(person.token).POST("/invitations/{token}/accept", { params: { path: { token } } })).response.status).toBe(200);
  return person;
}

/** The zip's entry names and its manifest, read with Python's zipfile (no zip reader in the suites' dependencies). */
function readZip(bytes: Buffer): { names: string[]; manifest: Record<string, unknown> } {
  const code = [
    "import io, json, sys, zipfile",
    "z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))",
    "print(json.dumps({'names': z.namelist(), 'manifest': json.loads(z.read('manifest.json'))}))",
  ].join("\n");
  const res = spawnSync(python, ["-c", code], { encoding: "utf8", input: bytes, env: { ...process.env, PYTHONUTF8: "1" }, maxBuffer: 64 << 20 });
  if (res.status !== 0) throw new Error(`reading the zip: ${res.stderr}`);
  return JSON.parse(res.stdout) as { names: string[]; manifest: Record<string, unknown> };
}

async function waitForExport(u: TestUser, orgId: string, exportId: string, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { data } = await client(u.token).GET("/orgs/{orgId}/data-exports/{exportId}", { params: { path: { orgId, exportId } } });
    if (data && data.status !== "queued" && data.status !== "running") return data;
    if (Date.now() > deadline) throw new Error(`export ${exportId} still ${data?.status}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

describe("D-48 organisation data export", () => {
  it("export downloads: an owner starts it, it is written in the background and the zip comes through a signed URL", async () => {
    const { owner, org } = await newOwnerWithOrg("export");
    const api = client(owner.token);
    const { data: project } = await api.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "Exported" } });
    const { data: model } = await api.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name: "Architecture", discipline: "detect" } });
    const version = await uploadVersion(owner, model!.id, await duplexBytes(), "Duplex.ifc");

    const started = await api.POST("/orgs/{orgId}/data-exports", { params: { path: { orgId: org.id } } });
    expect(started.response.status).toBe(202);
    expect(["queued", "running", "succeeded"]).toContain(started.data!.status);
    expect(started.data!.createdBy).toMatchObject({ id: owner.id, name: "Owner Person" });

    const done = await waitForExport(owner, org.id, started.data!.id);
    expect(done).toMatchObject({ status: "succeeded", orgId: org.id });
    expect(done.fileName).toMatch(/\.zip$/);
    expect(done.sizeBytes).toBeGreaterThan(0);
    expect(done.expiresAt).toBeTruthy();
    const listed = await api.GET("/orgs/{orgId}/data-exports", { params: { path: { orgId: org.id } } });
    expect(listed.data!.map((e) => e.id)).toContain(done.id);

    const link = await api.GET("/orgs/{orgId}/data-exports/{exportId}/download", { params: { path: { orgId: org.id, exportId: done.id } } });
    expect(link.response.status).toBe(200);
    const file = await fetch(link.data!.url);
    expect(file.status).toBe(200);
    const bytes = Buffer.from(await file.arrayBuffer());
    expect(bytes.length).toBe(done.sizeBytes);
    expect(bytes.subarray(0, 2).toString("latin1")).toBe("PK");

    const { names, manifest } = readZip(bytes);
    for (const table of ["organisation.jsonl", "members.jsonl", "presets.jsonl", "preset_versions.jsonl", "projects.jsonl", "models.jsonl",
      "model_versions.jsonl", "boqs.jsonl", "boq_revisions.jsonl", "line_edits.jsonl", "manual_lines.jsonl", "decisions.jsonl",
      "audit_events.jsonl", "manifest.json"]) {
      expect(names).toContain(table);
    }
    expect(names).toContain(`models/${model!.id}/v${version.number}/Duplex.ifc`);
    expect(manifest).toMatchObject({ format: "boqlet.org-export", formatVersion: 1, org: { id: org.id } });
    expect((manifest.tables as Record<string, number>)["projects.jsonl"]).toBeGreaterThanOrEqual(1);
    expect((manifest.tables as Record<string, number>)["audit_events.jsonl"]).toBeGreaterThanOrEqual(1);

    const audit = await api.GET("/orgs/{orgId}/audit", { params: { path: { orgId: org.id }, query: { action: "org.data_export_started" } } });
    expect(audit.data!.items).toEqual([expect.objectContaining({ action: "org.data_export_started", actor: expect.objectContaining({ id: owner.id }) })]);
  });

  it("owners and admins may export; a member gets 403 and someone outside the org 404", async () => {
    const { owner, org } = await newOwnerWithOrg("export-roles");
    const admin = await inviteAndJoin(owner, org.id, "Admin Person", "admin");
    const member = await inviteAndJoin(owner, org.id, "Member Person", "member");
    const outsider = await user("victor");
    const start = (u: TestUser) => client(u.token).POST("/orgs/{orgId}/data-exports", { params: { path: { orgId: org.id } } });
    expect((await start(member)).response.status).toBe(403);
    expect((await client(member.token).GET("/orgs/{orgId}/data-exports", { params: { path: { orgId: org.id } } })).response.status).toBe(403);
    expect((await start(outsider)).response.status).toBe(404);
    const byAdmin = await start(admin);
    expect(byAdmin.response.status).toBe(202);
    const done = await waitForExport(admin, org.id, byAdmin.data!.id);
    expect(done.status).toBe("succeeded");
    // Someone outside the org can't reach an export by its id either.
    const foreign = await client(outsider.token).GET("/orgs/{orgId}/data-exports/{exportId}", { params: { path: { orgId: org.id, exportId: done.id } } });
    expect(foreign.response.status).toBe(404);
  });
});

describe("D-48 account deletion", () => {
  it("a deleted user shows as 'deleted user' everywhere", async () => {
    const { owner, org } = await newOwnerWithOrg("leaver");
    const leaver = await inviteAndJoin(owner, org.id, "Leaving Person", "admin");
    const colleague = await inviteAndJoin(owner, org.id, "Staying Person", "member");
    const asLeaver = client(leaver.token);
    // Traces the leaver leaves: a project with a model version they uploaded, a colleague they added to it,
    // an invitation they sent, and their audit events.
    const { data: project } = await asLeaver.POST("/orgs/{orgId}/projects", { params: { path: { orgId: org.id } }, body: { name: "Leaver's project" } });
    const { data: model } = await asLeaver.POST("/projects/{projectId}/models", { params: { path: { projectId: project!.id } }, body: { name: "Architecture", discipline: "detect" } });
    const version = await uploadVersion(leaver, model!.id, await duplexBytes(), "Duplex.ifc");
    expect((await asLeaver.POST("/projects/{projectId}/members", { params: { path: { projectId: project!.id } }, body: { userId: colleague.id, role: "viewer" } })).response.status).toBe(201);
    const invited = uniqueEmail("invited-by-leaver");
    expect((await asLeaver.POST("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } }, body: { email: invited, role: "member" } })).response.status).toBe(201);

    // The address must be typed to confirm.
    const wrong = await asLeaver.DELETE("/me", { body: { confirmEmail: "someone-else@example.com" } });
    expect(wrong.response.status).toBe(400);
    expect(wrong.error).toMatchObject({ code: "confirm_email_mismatch" });
    const gone = await asLeaver.DELETE("/me", { body: { confirmEmail: leaver.email.toUpperCase() } });
    expect(gone.response.status).toBe(204);
    // Signed out for good: the session is gone (401; the Java harness's test tokens, whose subject no account has
    // any more, are asked for an invitation instead, 403).
    expect([401, 403]).toContain((await asLeaver.GET("/me")).response.status);

    const api = client(owner.token);
    const deleted = { id: leaver.id, name: "Deleted user" };
    // Not a member any more.
    const members = await api.GET("/orgs/{orgId}/members", { params: { path: { orgId: org.id } } });
    expect(members.data!.map((m) => m.user.id)).not.toContain(leaver.id);
    // Named "Deleted user", without an email, wherever they appear.
    const uploaded = await api.GET("/model-versions/{versionId}", { params: { path: { versionId: version.id } } });
    expect(uploaded.data!.uploadedBy).toEqual(deleted);
    const projectMembers = await api.GET("/projects/{projectId}/members", { params: { path: { projectId: project!.id } } });
    expect(projectMembers.data!.map((m) => m.user.id)).not.toContain(leaver.id);
    expect(projectMembers.data!.find((m) => m.user.id === colleague.id)!.addedBy).toEqual(deleted);
    const invitations = await api.GET("/orgs/{orgId}/invitations", { params: { path: { orgId: org.id } } });
    expect(invitations.data!.find((i) => i.email === invited)!.invitedBy).toEqual(deleted);
    const audit = await api.GET("/orgs/{orgId}/audit", { params: { path: { orgId: org.id }, query: { actorId: leaver.id } } });
    expect(audit.data!.items.length).toBeGreaterThan(0);
    for (const event of audit.data!.items) expect(event.actor).toEqual(deleted);
    expect(audit.data!.items.map((e) => e.action)).toContain("user.deleted");
    expect(JSON.stringify(audit.data!.items.map((e) => e.actor))).not.toContain("Leaving Person");
  });

  it("the only owner of an organisation is refused with the organisations to hand over", async () => {
    const { owner, org } = await newOwnerWithOrg("sole");
    const refused = await client(owner.token).DELETE("/me", { body: { confirmEmail: owner.email } });
    expect(refused.response.status).toBe(409);
    expect(refused.error).toMatchObject({ code: "last_owner", details: { orgs: [expect.objectContaining({ id: org.id, slug: org.slug })] } });
    // With a second owner, the first may go.
    const second = await inviteAndJoin(owner, org.id, "Second Owner", "owner");
    expect((await client(owner.token).DELETE("/me", { body: { confirmEmail: owner.email } })).response.status).toBe(204);
    const members = await client(second.token).GET("/orgs/{orgId}/members", { params: { path: { orgId: org.id } } });
    expect(members.data!.map((m) => m.user.id)).toEqual([second.id]);
  });

  it("a deleted account's address is free to sign up again, as a new person", async () => {
    const email = uniqueEmail("again");
    const first = await signUp("First Life", email);
    expect((await client(first.token).GET("/me")).response.status).toBe(200);
    expect((await client(first.token).DELETE("/me", { body: { confirmEmail: email } })).response.status).toBe(204);
    const again = await signUp("Second Life", email);
    expect(again.id).not.toBe(first.id);
  });
});
